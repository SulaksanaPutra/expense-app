import { describe, expect, it } from "vitest";
import {
  REMINDER_COOLDOWN_MS,
  buildAuditLogExportPayload,
  buildInviteJoinPath,
  buildInviteJoinUrl,
  buildOptimisticGroupViewModel,
  computeEqualSharePercentages,
  filterAuditLogEntries,
  formatCooldownLabel,
  getReminderCooldownKey,
  resolveGroupCategory as resolveSplitGroupCategory,
  toShellGroupSummary as toSplitShellGroupSummary,
  validateCustomRatios,
  validateShareUnits,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";
import {
  BuilderApiError,
  MAX_CHAT_HISTORY_TURNS,
  buildSamplePreviewExecution,
  createDefaultReportSpec,
  isAbortError,
  readBuilderErrorMessage,
  toPreviewExecution,
  toReportSpecRequest,
} from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import {
  CURRENCY_OPTIONS,
  EMAIL_REGEX,
  SPLIT_METHOD_OPTIONS,
  generateIdempotencyKey,
  normalizeSplitMethod,
  resolveGroupCategory as resolveCreateGroupCategory,
  toShellGroupSummary as toCreateShellGroupSummary,
} from "@/components/shared/utils/create-group-helpers";
import type { AiBuilderChatResponse } from "@/dto/ai-reports";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ReportSpecResource } from "@/dto/report-templates";
import { SUPPORTED_CURRENCIES } from "@/utils/money";

function makeGroupResource(
  overrides: Partial<GroupResource> = {},
): GroupResource {
  return {
    id: "grp-1",
    name: "Bali Villa",
    slug: "bali-villa",
    groupType: "TRIP",
    category: "TRIP",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: null,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    tripAutoArchiveEnabled: false,
    tripAutoArchiveDays: 30,
    residentialLeasePromptEnabled: false,
    zeroBalanceSince: null,
    leasePromptSnoozedUntil: null,
    archivedAt: null,
    archivedBy: null,
    inviteToken: "tok-123",
    inviteTokenVersion: 1,
    createdBy: "u1",
    currentUserRole: "ADMIN",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeGroupMember(
  overrides: Partial<GroupMemberResource> = {},
): GroupMemberResource {
  return {
    groupId: "grp-1",
    userId: "u1",
    user: {
      id: "u1",
      fullName: "Alice Tan",
      email: "alice@example.com",
      avatarUrl: null,
    },
    role: "ADMIN",
    status: "ACTIVE",
    sharePercentage: 50,
    shareUnits: 1,
    joinedAt: "2026-12-01T00:00:00.000Z",
    isCurrentUser: true,
    isGuest: false,
    ...overrides,
  };
}

function makeAuditEntry(
  overrides: Partial<GroupAuditLogResource> = {},
): GroupAuditLogResource {
  return {
    id: "log-1",
    groupId: "grp-1",
    category: "LEDGER",
    eventType: "EXPENSE_ADDED",
    actorId: "u1",
    actor: {
      id: "u1",
      fullName: "Alice Tan",
      email: "alice@example.com",
      avatarUrl: null,
    },
    summary: "Added dinner receipt",
    details: ["$45.00 split equally"],
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("group-ui-helpers edge cases", () => {
  describe("URL, slug, and cooldown key formatting", () => {
    it("encodes reserved, whitespace, and unicode characters in invite paths", () => {
      expect(buildInviteJoinPath("bali trip/2026?", "tok&a=1#frag%20")).toBe(
        "/join/bali%20trip%2F2026%3F?token=tok%26a%3D1%23frag%2520",
      );
      expect(buildInviteJoinPath("café-group", "")).toBe(
        "/join/caf%C3%A9-group?token=",
      );
    });

    it("strips one or more trailing slashes from origin and handles empty origin", () => {
      expect(
        buildInviteJoinUrl("villa-1", "abc", "https://app.example.com///"),
      ).toBe("https://app.example.com/join/villa-1?token=abc");
      expect(buildInviteJoinUrl("villa-1", "abc", "")).toBe(
        "/join/villa-1?token=abc",
      );
    });

    it("builds deterministic reminder cooldown keys and 24h cooldown constant", () => {
      expect(REMINDER_COOLDOWN_MS).toBe(86_400_000);
      expect(getReminderCooldownKey("grp-1", "user-2")).toBe("grp-1::user-2");
    });

    it("formats cooldown labels with ceiling, minimum 1h, and non-finite fallback", () => {
      expect(formatCooldownLabel(0.01)).toBe("Reminded · 1h");
      expect(formatCooldownLabel(0)).toBe("Reminded · 1h");
      expect(formatCooldownLabel(-4.5)).toBe("Reminded · 1h");
      expect(formatCooldownLabel(2.1)).toBe("Reminded · 3h");
      expect(formatCooldownLabel(24)).toBe("Reminded · 24h");
      expect(formatCooldownLabel(Number.NaN)).toBe("Reminded · 1h");
      expect(formatCooldownLabel(Number.POSITIVE_INFINITY)).toBe(
        "Reminded · 1h",
      );
      expect(formatCooldownLabel(Number.NEGATIVE_INFINITY)).toBe(
        "Reminded · 1h",
      );
    });
  });

  describe("category resolution and view-model mapping", () => {
    it("prefers explicit category and falls back by groupType when missing", () => {
      expect(
        resolveSplitGroupCategory({ category: "DINING", groupType: "TRIP" }),
      ).toBe("DINING");
      expect(
        resolveSplitGroupCategory({
          category: "" as unknown as GroupResource["category"],
          groupType: "TRIP",
        }),
      ).toBe("TRIP");
      expect(
        resolveSplitGroupCategory({
          category: undefined as unknown as GroupResource["category"],
          groupType: "RESIDENTIAL",
        }),
      ).toBe("HOME");
      expect(
        resolveSplitGroupCategory({
          category: undefined as unknown as GroupResource["category"],
          groupType: "RECURRING",
        }),
      ).toBe("OTHER");
    });

    it("builds optimistic view model with safe defaults for missing shellGroup and member fields", () => {
      const group = makeGroupResource();
      const withoutShell = buildOptimisticGroupViewModel(group);
      expect(withoutShell.members).toEqual([]);
      expect(withoutShell.debts).toEqual([]);
      expect(withoutShell.allowAnyMemberAddExpense).toBe(true);
      expect(withoutShell.requireReceiptOver100).toBe(false);
      expect(withoutShell.isFullySettled).toBe(true);

      const withShell = buildOptimisticGroupViewModel(
        group,
        {
          id: group.id,
          name: group.name,
          status: group.status,
          groupType: group.groupType,
          baseCurrency: group.baseCurrency,
          activeSplitCount: 2,
          allowAnyMemberAddExpense: false,
          requireReceiptOver100: true,
          members: [
            { id: "u1", fullName: "Owner" },
            {
              id: "u2",
              fullName: "Second",
              sharePercentage: 40,
              shareUnits: 2,
            },
            { id: "u3", fullName: "Third" },
          ],
        },
        "u2",
      );

      expect(withShell.allowAnyMemberAddExpense).toBe(false);
      expect(withShell.requireReceiptOver100).toBe(true);
      expect(withShell.members[0]).toMatchObject({
        userId: "u1",
        role: "ADMIN",
        isCurrentUser: false,
        sharePercentage: 100,
        shareUnits: 1,
        user: { email: "", avatarUrl: null },
      });
      expect(withShell.members[1]).toMatchObject({
        userId: "u2",
        role: "ADMIN",
        isCurrentUser: true,
        sharePercentage: 40,
        shareUnits: 2,
      });
      expect(withShell.members[2]).toMatchObject({
        userId: "u3",
        role: "MEMBER",
        isCurrentUser: false,
      });
    });

    it("maps split group view model to shell summary with null currentUserStatus when absent", () => {
      const vm = buildOptimisticGroupViewModel(
        makeGroupResource(),
        {
          id: "grp-1",
          name: "Bali Villa",
          status: "ACTIVE",
          groupType: "TRIP",
          baseCurrency: "USD",
          activeSplitCount: 2,
          members: [
            { id: "u1", fullName: "Alice" },
            { id: "u2", fullName: "Bob" },
          ],
        },
        null,
      );
      vm.members[1].status = "FORMER_MEMBER";

      const summary = toSplitShellGroupSummary(vm);
      expect(summary.currentUserStatus).toBeNull();
      expect(summary.activeSplitCount).toBe(1);
      expect(summary.members).toHaveLength(2);
    });
  });

  describe("equal shares, custom ratio, and share unit validation", () => {
    it("computes equal share percentages summing to 100.00% and deduplicates duplicate userIds", () => {
      expect(computeEqualSharePercentages([]).size).toBe(0);
      expect(computeEqualSharePercentages(["u1"]).get("u1")).toBe(100);

      const threeWay = computeEqualSharePercentages(["u1", "u2", "u3"]);
      expect(Array.from(threeWay.values())).toEqual([33.34, 33.33, 33.33]);

      const sevenWay = computeEqualSharePercentages([
        "u1",
        "u2",
        "u3",
        "u4",
        "u5",
        "u6",
        "u7",
      ]);
      const sevenSum = Math.round(
        Array.from(sevenWay.values()).reduce((acc, v) => acc + v * 100, 0),
      );
      expect(sevenSum).toBe(10_000);

      const deduped = computeEqualSharePercentages(["u1", "u1", "u2"]);
      expect(deduped.size).toBe(2);
      expect(deduped.get("u1")).toBe(50);
      expect(deduped.get("u2")).toBe(50);
    });

    it("validates custom ratios and rejects malformed, duplicate, missing, or non-100% totals", () => {
      const valid = validateCustomRatios(
        [
          { userId: "u1", sharePercentage: 33.334 },
          { userId: "u2", sharePercentage: 66.666 },
        ],
        ["u1", "u2"],
      );
      expect(valid).toEqual({
        ok: true,
        normalized: new Map([
          ["u1", 33.33],
          ["u2", 66.67],
        ]),
      });

      const zeroAllowed = validateCustomRatios(
        [
          { userId: "u1", sharePercentage: 100 },
          { userId: "u2", sharePercentage: 0 },
        ],
        ["u1", "u2"],
      );
      expect(zeroAllowed.ok).toBe(true);

      expect(
        validateCustomRatios(
          [{ userId: "outsider", sharePercentage: 100 }],
          ["u1"],
        ),
      ).toEqual({
        ok: false,
        message: "Ratios can only be assigned to active group members.",
      });

      expect(
        validateCustomRatios(
          [
            { userId: "u1", sharePercentage: 50 },
            { userId: "u1", sharePercentage: 50 },
          ],
          ["u1", "u2"],
        ),
      ).toEqual({
        ok: false,
        message: "Duplicate member allocation in split ratios.",
      });

      for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(
          validateCustomRatios(
            [{ userId: "u1", sharePercentage: bad }],
            ["u1"],
          ),
        ).toEqual({
          ok: false,
          message: "Share percentages must be non-negative numbers.",
        });
      }

      expect(
        validateCustomRatios(
          [{ userId: "u1", sharePercentage: 100 }],
          ["u1", "u2"],
        ),
      ).toEqual({
        ok: false,
        message: "Every active member must have an assigned split percentage.",
      });

      expect(validateCustomRatios([], [])).toEqual({
        ok: false,
        message: "Split percentages must sum to 100.00% (currently 0.00%).",
      });

      expect(
        validateCustomRatios(
          [
            { userId: "u1", sharePercentage: 60 },
            { userId: "u2", sharePercentage: 39.5 },
          ],
          ["u1", "u2"],
        ),
      ).toEqual({
        ok: false,
        message: "Split percentages must sum to 100.00% (currently 99.50%).",
      });
    });

    it("validates share units, rejects invalid counts, and handles duplicate activeMemberIds safely", () => {
      const valid = validateShareUnits(
        [
          { userId: "u1", shareUnits: 1 },
          { userId: "u2", shareUnits: 2 },
          { userId: "u3", shareUnits: 1 },
        ],
        ["u1", "u2", "u3"],
      );
      expect(valid.ok).toBe(true);
      if (valid.ok) {
        expect(valid.percentagesByUser).toEqual(
          new Map([
            ["u1", 25],
            ["u2", 50],
            ["u3", 25],
          ]),
        );
      }

      const withDupActive = validateShareUnits(
        [
          { userId: "u1", shareUnits: 1 },
          { userId: "u2", shareUnits: 1 },
        ],
        ["u1", "u1", "u2"],
      );
      expect(withDupActive.ok).toBe(true);
      if (withDupActive.ok) {
        expect(withDupActive.percentagesByUser.get("u1")).toBe(50);
        expect(withDupActive.percentagesByUser.get("u2")).toBe(50);
      }

      expect(
        validateShareUnits([{ userId: "outsider", shareUnits: 1 }], ["u1"]),
      ).toEqual({
        ok: false,
        message: "Shares can only be assigned to active group members.",
      });

      expect(
        validateShareUnits(
          [
            { userId: "u1", shareUnits: 1 },
            { userId: "u1", shareUnits: 2 },
          ],
          ["u1", "u2"],
        ),
      ).toEqual({
        ok: false,
        message: "Duplicate member allocation in share units.",
      });

      for (const bad of [0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(
          validateShareUnits([{ userId: "u1", shareUnits: bad }], ["u1"]),
        ).toEqual({
          ok: false,
          message: "Each active member must have at least 1 share unit.",
        });
      }

      expect(validateShareUnits([], [])).toEqual({
        ok: false,
        message: "Every active member must have an assigned share unit count.",
      });
    });
  });

  describe("audit log filtering and export serialization", () => {
    it("filters by category bucket and trimmed case-insensitive search across null actors and details", () => {
      const entries: GroupAuditLogResource[] = [
        makeAuditEntry({
          id: "e1",
          eventType: "EXPENSE_ADDED",
          summary: "Added Grocery Run",
          details: ["Organic produce"],
        }),
        makeAuditEntry({
          id: "e2",
          eventType: "SETTLEMENT_RECORDED",
          actor: null,
          actorId: null,
          summary: "Recorded bank transfer",
          details: ["Wire #992"],
        }),
        makeAuditEntry({
          id: "e3",
          eventType: "RATIOS_UPDATED",
          summary: "Updated split ratios",
          details: [],
        }),
        makeAuditEntry({
          id: "e4",
          eventType: "BILLING_CYCLE_CLOSED",
          summary: "Closed November cycle",
          details: [],
        }),
      ];

      expect(filterAuditLogEntries(entries, "ALL", "   ")).toHaveLength(4);
      expect(
        filterAuditLogEntries(entries, "EXPENSES", "").map((e) => e.id),
      ).toEqual(["e1"]);
      expect(
        filterAuditLogEntries(entries, "SETTLEMENTS", "").map((e) => e.id),
      ).toEqual(["e2", "e4"]);
      expect(
        filterAuditLogEntries(entries, "RULES", "").map((e) => e.id),
      ).toEqual(["e3"]);
      expect(
        filterAuditLogEntries(entries, "ALL", "  wire #992 ").map((e) => e.id),
      ).toEqual(["e2"]);
      expect(
        filterAuditLogEntries(entries, "ALL", "ratios_updated").map(
          (e) => e.id,
        ),
      ).toEqual(["e3"]);
      expect(filterAuditLogEntries([], "ALL", "anything")).toEqual([]);
    });

    it("serializes audit log export payload for both string name and group metadata object", () => {
      const fromName = JSON.parse(
        buildAuditLogExportPayload("Weekend Trip", []),
      ) as {
        exportedAt: string;
        group: { name: string; id?: string; baseCurrency?: string };
        entryCount: number;
        entries: unknown[];
      };
      expect(Number.isNaN(Date.parse(fromName.exportedAt))).toBe(false);
      expect(fromName.group).toEqual({ name: "Weekend Trip" });
      expect(fromName.entryCount).toBe(0);
      expect(fromName.entries).toEqual([]);

      const entry = makeAuditEntry();
      const fromObj = JSON.parse(
        buildAuditLogExportPayload(
          { id: "grp-1", name: "Bali Villa", baseCurrency: "IDR" },
          [entry],
        ),
      ) as {
        group: { id: string; name: string; baseCurrency: string };
        entryCount: number;
        entries: GroupAuditLogResource[];
      };
      expect(fromObj.group).toEqual({
        id: "grp-1",
        name: "Bali Villa",
        baseCurrency: "IDR",
      });
      expect(fromObj.entryCount).toBe(1);
      expect(fromObj.entries[0]?.id).toBe("log-1");
    });
  });
});

describe("ai-report-builder-helpers edge cases", () => {
  describe("error detection and extraction", () => {
    it("identifies DOMException and Error AbortError instances and rejects non-AbortError values", () => {
      expect(isAbortError(new DOMException("Cancelled", "AbortError"))).toBe(
        true,
      );
      expect(isAbortError(new DOMException("Timed out", "TimeoutError"))).toBe(
        false,
      );
      const plainErr = new Error("Aborted");
      plainErr.name = "AbortError";
      expect(isAbortError(plainErr)).toBe(true);
      expect(isAbortError(null)).toBe(false);
      expect(isAbortError(undefined)).toBe(false);
      expect(isAbortError({ name: "AbortError" })).toBe(false);
    });

    it("constructs BuilderApiError with status code and Error prototype", () => {
      const err = new BuilderApiError("Rate limited", 429);
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(BuilderApiError);
      expect(err.name).toBe("BuilderApiError");
      expect(err.message).toBe("Rate limited");
      expect(err.status).toBe(429);
      expect(MAX_CHAT_HISTORY_TURNS).toBe(10);
    });

    it("extracts API error message from JSON responses and falls back on empty or malformed bodies", async () => {
      const fallback = "Fallback error";

      expect(
        await readBuilderErrorMessage(
          new Response(JSON.stringify({ error: "Quota exceeded" }), {
            status: 429,
          }),
          fallback,
        ),
      ).toBe("Quota exceeded");

      expect(
        await readBuilderErrorMessage(
          new Response("", { status: 500 }),
          fallback,
        ),
      ).toBe(fallback);

      expect(
        await readBuilderErrorMessage(
          new Response(JSON.stringify({ error: "   " }), { status: 400 }),
          fallback,
        ),
      ).toBe(fallback);

      expect(
        await readBuilderErrorMessage(
          new Response("<html>502 Bad Gateway</html>", { status: 502 }),
          fallback,
        ),
      ).toBe(fallback);

      expect(
        await readBuilderErrorMessage(
          new Response("null", { status: 500 }),
          fallback,
        ),
      ).toBe(fallback);

      expect(
        await readBuilderErrorMessage(
          new Response(JSON.stringify({ error: 500 }), { status: 500 }),
          fallback,
        ),
      ).toBe(fallback);

      expect(
        await readBuilderErrorMessage(
          new Response(JSON.stringify({ message: "Wrong key" }), {
            status: 400,
          }),
          fallback,
        ),
      ).toBe(fallback);
    });
  });

  describe("report spec and preview normalization", () => {
    it("returns fresh default report spec objects without shared array references", () => {
      const first = createDefaultReportSpec();
      const second = createDefaultReportSpec();

      expect(first).toEqual(second);
      first.groupBy.push("cycle_slug");
      expect(second.groupBy).toEqual([]);
    });

    it("normalizes empty filter arrays and null search to undefined while cloning arrays", () => {
      const resource: ReportSpecResource = {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "TRAILING_3_CYCLES",
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT"],
        columns: [],
        filterDate: null,
        filterDateFrom: null,
        filterDateTo: null,
        filterCategories: [],
        filterPaidByIds: [],
        filterSplitMethods: [],
        filterIsLocked: null,
        filterSearch: null,
        filterControlTypes: {},
        filterSearchFields: [],
        sortField: "SUM_AMOUNT",
        sortDirection: "DESC",
      };

      const normalizedEmpty = toReportSpecRequest(resource);
      expect(normalizedEmpty.filters).toEqual({
        date: undefined,
        dateFrom: undefined,
        dateTo: undefined,
        categories: undefined,
        paidByIds: undefined,
        splitMethods: undefined,
        isLocked: null,
        search: undefined,
      });

      const populated: ReportSpecResource = {
        ...resource,
        filterCategories: ["GROCERIES"],
        filterPaidByIds: ["u1"],
        filterSplitMethods: ["EQUAL"],
        filterIsLocked: true,
        filterSearch: "ramen",
      };
      const normalizedPopulated = toReportSpecRequest(populated);
      expect(normalizedPopulated.filters).toEqual({
        date: undefined,
        dateFrom: undefined,
        dateTo: undefined,
        categories: ["GROCERIES"],
        paidByIds: ["u1"],
        splitMethods: ["EQUAL"],
        isLocked: true,
        search: "ramen",
      });

      populated.filterCategories.push("DINING_SOCIAL");
      expect(normalizedPopulated.filters.categories).toEqual(["GROCERIES"]);
    });

    it("builds sample preview execution metadata accurately including empty filtered results", () => {
      const spec = createDefaultReportSpec();
      const normalPreview = buildSamplePreviewExecution(spec, "2026-12");
      expect(normalPreview.meta).toEqual({
        isMock: true,
        truncated: false,
        totalCount: normalPreview.data.rows.length,
        limit: 25,
        cycleSlug: "2026-12",
        lastSyncedAt: null,
      });
      expect(normalPreview.data.rows.length).toBeGreaterThan(0);

      const emptyPreview = buildSamplePreviewExecution(
        {
          ...spec,
          filters: { search: "definitely-no-matching-expense-xyz" },
        },
        "2026-12",
      );
      expect(emptyPreview.data.rows).toEqual([]);
      expect(emptyPreview.meta?.totalCount).toBe(0);
    });

    it("normalizes AI builder chat payload to preview execution with meta fallbacks and falsy preservation", () => {
      const baseData: AiBuilderChatResponse["data"] = {
        status: "READY",
        assistantMessage: "Done",
        suggestedName: "Monthly Spend",
        suggestedDescription: null,
        spec: null,
        resolvedEntities: [],
        clarificationCandidates: [],
        previewColumns: [],
        previewRows: [{ rowKey: "r1", sumAmountCents: 1200 }],
        previewFilters: [],
        previewEntities: [],
      };

      const withExplicitMeta = toPreviewExecution(
        {
          data: baseData,
          meta: {
            isMock: false,
            truncated: true,
            totalCount: 0,
            limit: 50,
            lastSyncedAt: "2026-12-15T01:00:00.000Z",
          },
        },
        "2026-12",
      );
      expect(withExplicitMeta.meta).toEqual({
        isMock: false,
        truncated: true,
        totalCount: 0,
        limit: 50,
        cycleSlug: "2026-12",
        lastSyncedAt: "2026-12-15T01:00:00.000Z",
      });

      const withMissingMeta = toPreviewExecution(
        {
          data: baseData,
          meta: undefined as unknown as AiBuilderChatResponse["meta"],
        },
        "2026-11",
      );
      expect(withMissingMeta.meta).toEqual({
        isMock: true,
        truncated: false,
        totalCount: 1,
        limit: 25,
        cycleSlug: "2026-11",
        lastSyncedAt: null,
      });
    });
  });
});

describe("create-group-helpers edge cases", () => {
  describe("form option constants, email regex, and idempotency keys", () => {
    it("exposes complete split method and currency options matching SUPPORTED_CURRENCIES", () => {
      expect(SPLIT_METHOD_OPTIONS.map((o) => o.value)).toEqual([
        "EQUAL",
        "PERCENTAGE",
        "SHARES",
        "CUSTOM",
      ]);
      expect(CURRENCY_OPTIONS).toHaveLength(SUPPORTED_CURRENCIES.length);
      expect(CURRENCY_OPTIONS.map((o) => o.value)).toEqual(
        SUPPORTED_CURRENCIES.map((c) => c.code),
      );
    });

    it("validates well-formed emails and rejects empty, spaced, or malformed addresses", () => {
      expect(EMAIL_REGEX.test("alice@example.com")).toBe(true);
      expect(EMAIL_REGEX.test("a.b+tag@sub.domain.co.id")).toBe(true);

      for (const invalid of [
        "",
        "alice",
        "alice@",
        "@example.com",
        "alice@localhost",
        "alice @example.com",
        "alice@ex ample.com",
        "a@b@c.com",
        "alice@example.",
      ]) {
        expect(EMAIL_REGEX.test(invalid)).toBe(false);
      }
    });

    it("generates non-empty unique idempotency keys", () => {
      const k1 = generateIdempotencyKey();
      const k2 = generateIdempotencyKey();
      expect(k1.length).toBeGreaterThan(0);
      expect(k2.length).toBeGreaterThan(0);
      expect(k1).not.toBe(k2);
    });
  });

  describe("category, split method, and shell group summary normalization", () => {
    it("resolves group category from explicit value or groupType fallback", () => {
      expect(
        resolveCreateGroupCategory({
          category: "UTILITIES",
          groupType: "RESIDENTIAL",
        }),
      ).toBe("UTILITIES");
      expect(
        resolveCreateGroupCategory({
          category: "" as unknown as GroupResource["category"],
          groupType: "TRIP",
        }),
      ).toBe("TRIP");
      expect(
        resolveCreateGroupCategory({
          category: "" as unknown as GroupResource["category"],
          groupType: "RESIDENTIAL",
        }),
      ).toBe("HOME");
      expect(
        resolveCreateGroupCategory({
          category: "" as unknown as GroupResource["category"],
          groupType: "RECURRING",
        }),
      ).toBe("OTHER");
    });

    it("normalizes split methods and defaults undefined or unknown values to EQUAL", () => {
      expect(normalizeSplitMethod("PERCENTAGE")).toBe("PERCENTAGE");
      expect(normalizeSplitMethod("SHARES")).toBe("SHARES");
      expect(normalizeSplitMethod("CUSTOM")).toBe("CUSTOM");
      expect(normalizeSplitMethod("EQUAL")).toBe("EQUAL");
      expect(normalizeSplitMethod(undefined)).toBe("EQUAL");
      expect(
        normalizeSplitMethod(
          "WEIGHTED" as unknown as GroupResource["splitMode"],
        ),
      ).toBe("EQUAL");
    });

    it("maps group summary with omitted members, empty members, and former-member filtering", () => {
      const group = makeGroupResource();

      const withoutMembers = toCreateShellGroupSummary(group);
      expect("members" in withoutMembers).toBe(false);
      expect(withoutMembers.activeSplitCount).toBe(0);
      expect(withoutMembers.currentUserStatus).toBe("ACTIVE");

      const withEmptyMembers = toCreateShellGroupSummary(group, []);
      expect(withEmptyMembers.members).toEqual([]);
      expect(withEmptyMembers.activeSplitCount).toBe(0);
      expect(withEmptyMembers.currentUserStatus).toBe("ACTIVE");

      const mixedMembers: GroupMemberResource[] = [
        makeGroupMember({
          userId: "u1",
          status: "FORMER_MEMBER",
          isCurrentUser: true,
        }),
        makeGroupMember({
          userId: "u2",
          status: "ACTIVE",
          isCurrentUser: false,
          user: {
            id: "u2",
            fullName: "Bob Lee",
            email: "bob@example.com",
            avatarUrl: "https://example.com/bob.png",
          },
          sharePercentage: 100,
          shareUnits: 3,
        }),
      ];

      const withMixed = toCreateShellGroupSummary(group, mixedMembers);
      expect(withMixed.activeSplitCount).toBe(1);
      expect(withMixed.currentUserStatus).toBe("FORMER_MEMBER");
      expect(withMixed.members).toEqual([
        {
          id: "u2",
          fullName: "Bob Lee",
          email: "bob@example.com",
          avatarUrl: "https://example.com/bob.png",
          sharePercentage: 100,
          shareUnits: 3,
        },
      ]);
    });
  });
});
