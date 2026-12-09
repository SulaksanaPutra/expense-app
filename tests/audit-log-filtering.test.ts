import { beforeEach, describe, expect, it, vi } from "vitest";
import { auditLogsController } from "@/controllers/audit-logs.controller";
import { RecordNotFoundError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { GROUP_AUDIT_EVENT_TYPE, MEMBER_ROLE, MEMBER_STATUS, type GroupAuditLog } from "@/types";
import { serializeJson } from "@/utils/export";

const GRP_1 = "11111111-1111-4111-8111-111111111101";

const getClientMock = vi.fn();
const getAdminClientMock = vi.fn();
const getUserIdMock = vi.fn();

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: () => getClientMock(),
    getAdminClient: () => getAdminClientMock(),
    getUserId: () => getUserIdMock(),
  },
}));

const SAMPLE_ROWS: GroupAuditLog[] = [
  {
    id: "gov-1",
    group_id: GRP_1,
    actor_id: "u3",
    event_type: GROUP_AUDIT_EVENT_TYPE.MEMBER_JOINED,
    summary: "Jordan Doe invited Alex Lee via invite link",
    metadata: { details: ["Passkey verified"] },
    created_at: "2026-11-26T14:14:00.000Z",
  },
  {
    id: "settle-1",
    group_id: GRP_1,
    actor_id: "u2",
    event_type: GROUP_AUDIT_EVENT_TYPE.BILLING_CYCLE_CLOSED,
    summary: "Marcus Kim closed billing cycle 2026-11",
    metadata: { details: ["Payment rail: VENMO"] },
    created_at: "2026-11-24T11:05:00.000Z",
  },
  {
    id: "rule-1",
    group_id: GRP_1,
    actor_id: "u1",
    event_type: GROUP_AUDIT_EVENT_TYPE.RATIOS_UPDATED,
    summary: "Updated default split rule to 3-Way Equal",
    metadata: { details: ["Jordan Doe: 50% -> 33.3%"] },
    created_at: "2026-11-12T09:22:00.000Z",
  },
  {
    id: "rule-2",
    group_id: GRP_1,
    actor_id: "u1",
    event_type: GROUP_AUDIT_EVENT_TYPE.SPLIT_MODE_CHANGED,
    summary: "Changed split mode to EQUAL",
    metadata: { details: ["Split mode updated"] },
    created_at: "2026-11-01T08:00:00.000Z",
  },
];

function createMockAuditSupabase(rows: GroupAuditLog[]) {
  return wrapSupabaseClient({
    from: (table: string) => {
      if (table === "group_members") {
        const builder = {
          select: () => builder,
          eq: () => builder,
          single: () =>
            Promise.resolve({
              data: {
                group_id: GRP_1,
                user_id: "u1",
                role: MEMBER_ROLE.ADMIN,
                status: MEMBER_STATUS.ACTIVE,
                share_percentage: 50,
                share_units: 1,
                joined_at: "2026-10-01T00:00:00.000Z",
              },
              error: null,
            }),
        };
        return builder;
      }
      if (table === "users") {
        return {
          select: () => {
            let ids: string[] | null = null;
            const builder = {
              in: (_col: string, val: string[]) => {
                ids = val;
                return builder;
              },
              then: (onFulfilled: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) => {
                const users = [
                  {
                    id: "u1",
                    full_name: "Jordan Doe",
                    email: "jordan@example.com",
                    phone_number: null,
                    phone_verified: false,
                    timezone: "UTC",
                    base_currency: "USD",
                    display_currency: "USD",
                    personal_share_cap_cents: null,
                    created_at: "2026-10-01T00:00:00.000Z",
                    updated_at: "2026-10-01T00:00:00.000Z",
                  },
                  {
                    id: "u2",
                    full_name: "Marcus Kim",
                    email: "marcus@example.com",
                    phone_number: null,
                    phone_verified: false,
                    timezone: "UTC",
                    base_currency: "USD",
                    display_currency: "USD",
                    personal_share_cap_cents: null,
                    created_at: "2026-10-01T00:00:00.000Z",
                    updated_at: "2026-10-01T00:00:00.000Z",
                  },
                  {
                    id: "u3",
                    full_name: "Alex Lee",
                    email: "alex@example.com",
                    phone_number: null,
                    phone_verified: false,
                    timezone: "UTC",
                    base_currency: "USD",
                    display_currency: "USD",
                    personal_share_cap_cents: null,
                    created_at: "2026-10-01T00:00:00.000Z",
                    updated_at: "2026-10-01T00:00:00.000Z",
                  },
                ].filter((u) => !ids || ids.includes(u.id));
                return Promise.resolve({ data: users, error: null }).then(onFulfilled, onRejected);
              },
            };
            return builder;
          },
        };
      }

      return {
        select: () => {
          const filters: Array<(r: GroupAuditLog) => boolean> = [];
          let rangeFrom = 0;
          let rangeTo = rows.length - 1;
          const run = () => {
            const matched = rows.filter((r) => filters.every((fn) => fn(r)));
            return {
              data: matched.slice(rangeFrom, rangeTo + 1),
              count: matched.length,
              error: null,
            };
          };
          const builder = {
            eq: (col: string, val: unknown) => {
              filters.push((r) => (r as unknown as Record<string, unknown>)[col] === val);
              return builder;
            },
            in: (col: string, vals: unknown[]) => {
              filters.push((r) => vals.includes((r as unknown as Record<string, unknown>)[col]));
              return builder;
            },
            ilike: (col: string, pattern: string) => {
              const needle = pattern.replace(/^%|%$/g, "").toLowerCase();
              filters.push((r) =>
                String((r as unknown as Record<string, unknown>)[col] ?? "")
                  .toLowerCase()
                  .includes(needle),
              );
              return builder;
            },
            order: () => builder,
            range: (from: number, to: number) => {
              rangeFrom = from;
              rangeTo = to;
              return builder;
            },
            then: (onFulfilled: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
              Promise.resolve(run()).then(onFulfilled, onRejected),
          };
          return builder;
        },
      };
    },
    rpc: vi.fn(),
  });
}

describe("Issue #109 — Audit Log filtering & export", () => {
  beforeEach(() => {
    getClientMock.mockReset();
    getAdminClientMock.mockReset();
    getUserIdMock.mockReset();

    getClientMock.mockResolvedValue(createMockAuditSupabase(SAMPLE_ROWS));
    getUserIdMock.mockResolvedValue("u1");
  });

  it("filters audit log entries by category tab (ALL, EXPENSES, RULES, SETTLEMENTS)", async () => {
    const allRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "ALL",
    });
    expect(allRes.data).toHaveLength(4);

    const governanceRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "EXPENSES",
    });
    expect(governanceRes.data.map((e) => e.id)).toEqual(["gov-1"]);

    const rulesRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "RULES",
    });
    expect(rulesRes.data.map((e) => e.id)).toEqual(["rule-1", "rule-2"]);

    const settlementsRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "SETTLEMENTS",
    });
    expect(settlementsRes.data.map((e) => e.id)).toEqual(["settle-1"]);
  });

  it("filters audit log entries by search query on summary", async () => {
    const inviteRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "ALL",
      searchQuery: "invite link",
    });
    expect(inviteRes.data.map((e) => e.id)).toEqual(["gov-1"]);

    const cycleRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "ALL",
      searchQuery: "2026-11",
    });
    expect(cycleRes.data.map((e) => e.id)).toEqual(["settle-1"]);

    const splitModeRes = await auditLogsController.list({
      groupId: GRP_1,
      filter: "RULES",
      searchQuery: "split mode",
    });
    expect(splitModeRes.data.map((e) => e.id)).toEqual(["rule-2"]);

    await expect(
      auditLogsController.list({
        groupId: GRP_1,
        filter: "EXPENSES",
        searchQuery: "2026-11",
      }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it("builds valid JSON export payload for filtered audit log entries", async () => {
    const filtered = await auditLogsController.list({
      groupId: GRP_1,
      filter: "EXPENSES",
    });

    const json = serializeJson({
      groupName: "Apartment 4B Shared",
      totalEvents: filtered.data.length,
      events: filtered.data,
    });
    const parsed = JSON.parse(json) as {
      groupName: string;
      totalEvents: number;
      events: Array<{ id: string }>;
    };
    expect(parsed.groupName).toBe("Apartment 4B Shared");
    expect(parsed.totalEvents).toBe(1);
    expect(parsed.events[0].id).toBe("gov-1");
  });
});
