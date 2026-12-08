import { beforeEach, describe, expect, it, vi } from "vitest";
import { listGroupAuditLogsController } from "@/controllers/audit-logs.controller";
import { simplifyBipartiteGroupDebts } from "@/services/engines/debt-simplification";
import type { GroupAuditLog } from "@/types";
import { serializeJson } from "@/utils/export";

const GRP_1 = "11111111-1111-4111-8111-111111111101";

const getRequestSupabaseClientMock = vi.fn();
const getAuthenticatedUserIdMock = vi.fn();
const getAuthenticatedMembershipsMock = vi.fn();

vi.mock("@/services/session.service", () => ({
  getRequestSupabaseClient: () => getRequestSupabaseClientMock(),
  getAuthenticatedUserId: () => getAuthenticatedUserIdMock(),
  getAuthenticatedMemberships: () => getAuthenticatedMembershipsMock(),
}));

const SAMPLE_ROWS: GroupAuditLog[] = [
  {
    id: "exp-1",
    group_id: GRP_1,
    actor_id: "u1",
    event_type: "EXPENSE_ADDED" as GroupAuditLog["event_type"],
    summary: 'Jordan Doe added expense "Whole Foods Market"',
    metadata: { details: ["$368.40 · 3-Way Equal"] },
    created_at: "2026-11-26T14:14:00.000Z",
  },
  {
    id: "settle-1",
    group_id: GRP_1,
    actor_id: "u2",
    event_type: "SETTLEMENT_RECORDED" as GroupAuditLog["event_type"],
    summary: "Marcus Kim settled $120.00 with Jordan Doe",
    metadata: { details: ["Payment rail: VENMO"] },
    created_at: "2026-11-24T11:05:00.000Z",
  },
  {
    id: "rule-1",
    group_id: GRP_1,
    actor_id: "u1",
    event_type: "RATIOS_UPDATED",
    summary: "Updated default split rule to 3-Way Equal",
    metadata: { details: ["Jordan Doe: 50% -> 33.3%"] },
    created_at: "2026-11-12T09:22:00.000Z",
  },
  {
    id: "gov-1",
    group_id: GRP_1,
    actor_id: "u3",
    event_type: "MEMBER_JOINED",
    summary: "Jordan Doe invited Alex Lee via invite link",
    metadata: { details: ["Passkey verified"] },
    created_at: "2026-11-01T08:00:00.000Z",
  },
];

function createMockAuditSupabase(rows: GroupAuditLog[]) {
  return {
    from: () => ({
      select: () => {
        const builder = {
          eq: () => builder,
          order: () => builder,
          limit: async () => ({ data: rows, error: null }),
        };
        return builder;
      },
    }),
  };
}

describe("Issue #109 — Audit Log filtering, export & always-on simplification", () => {
  beforeEach(() => {
    getRequestSupabaseClientMock.mockReset();
    getAuthenticatedUserIdMock.mockReset();
    getAuthenticatedMembershipsMock.mockReset();

    getRequestSupabaseClientMock.mockResolvedValue(
      createMockAuditSupabase(SAMPLE_ROWS),
    );
    getAuthenticatedUserIdMock.mockResolvedValue("u1");
    getAuthenticatedMembershipsMock.mockResolvedValue([
      {
        group_id: GRP_1,
        user_id: "u1",
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 33.34,
        share_units: 1,
        joined_at: "2026-10-01T00:00:00.000Z",
      },
    ]);
  });

  it("filters audit log entries by category tab (ALL, EXPENSES, RULES, SETTLEMENTS)", async () => {
    const allRes = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "ALL",
    });
    expect(allRes.data).toHaveLength(4);

    const expensesRes = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "EXPENSES",
    });
    expect(expensesRes.data.map((e) => e.id)).toEqual(["exp-1"]);

    const rulesRes = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "RULES",
    });
    expect(rulesRes.data.map((e) => e.id)).toEqual(["rule-1", "gov-1"]);

    const settlementsRes = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "SETTLEMENTS",
    });
    expect(settlementsRes.data.map((e) => e.id)).toEqual(["settle-1"]);
  });

  it("filters audit log entries by search query across summary, event type, and metadata", async () => {
    const wholeFoods = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "ALL",
      searchQuery: "whole foods",
    });
    expect(wholeFoods.data.map((e) => e.id)).toEqual(["exp-1"]);

    const venmo = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "ALL",
      searchQuery: "venmo",
    });
    expect(venmo.data.map((e) => e.id)).toEqual(["settle-1"]);

    const passkey = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "RULES",
      searchQuery: "passkey",
    });
    expect(passkey.data.map((e) => e.id)).toEqual(["gov-1"]);

    const none = await listGroupAuditLogsController({
      groupId: GRP_1,
      filter: "EXPENSES",
      searchQuery: "venmo",
    });
    expect(none.data).toHaveLength(0);
  });

  it("builds valid JSON export payload for filtered audit log entries", async () => {
    const filtered = await listGroupAuditLogsController({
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
    expect(parsed.events[0].id).toBe("exp-1");
  });

  it("simplifies multi-member balances with always-on bipartite minimization", () => {
    const netByUser = new Map<string, number>([
      ["jordan", 58000],
      ["marcus", -29000],
      ["alex", -29000],
    ]);

    const edges = simplifyBipartiteGroupDebts({
      group: {
        id: GRP_1,
        name: "Apartment 4B Shared",
        base_currency: "USD",
        members: [
          { userId: "jordan", name: "Jordan Doe" },
          { userId: "marcus", name: "Marcus Kim" },
          { userId: "alex", name: "Alex Lee" },
        ],
      },
      netByUser,
    });

    expect(edges).toHaveLength(2);
    expect(edges.map((e) => e.amountCents)).toEqual([29000, 29000]);
    expect(edges.every((e) => e.recipientId === "jordan")).toBe(true);
  });
});
