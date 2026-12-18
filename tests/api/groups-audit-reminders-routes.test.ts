import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupMember,
  type User,
} from "@/types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_USER_ID = "33333333-3333-4333-8333-333333333333";
const NOW_ISO = "2026-12-08T00:00:00.000Z";

const mockMembership: GroupMember = {
  group_id: GROUP_ID,
  user_id: USER_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: NOW_ISO,
};

const mockUser: User = {
  id: USER_ID,
  full_name: "Jordan Doe",
  email: "jordan@example.com",
  phone_number: "+14155550100",
  phone_verified: true,
  timezone: "America/Los_Angeles",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: 150000,
  is_guest: false,
  guest_created_by: null,
  created_at: NOW_ISO,
  updated_at: NOW_ISO,
};

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
      let isSingle = false;
      const builder: Record<string, unknown> = Object.fromEntries(
        BUILDER_METHODS.map((m) => [
          m,
          vi.fn(() => {
            if (m === "single" || m === "maybeSingle") {
              isSingle = true;
            }
            return builder;
          }),
        ]),
      );
      builder.then = (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (r: unknown) => unknown,
      ) => {
        const rows = tableRows[table] ?? [];
        const result = isSingle
          ? rows.length > 0
            ? { data: rows[0], error: null }
            : { data: null, error: { code: "PGRST116", message: "No rows" } }
          : { data: rows, error: null, count: rows.length };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      };
      return builder;
    }),
    rpc: vi.fn(
      (
        fnName: string,
        args?: {
          p_group_id?: string;
          p_creditor_id?: string;
          p_debtor_id?: string;
          p_channel?: string;
        },
      ) => {
        if (fnName === "create_reminder_atomic") {
          const debts = (tableRows.group_debts ?? []) as Array<{
            group_id: string;
            payer_id: string;
            recipient_id: string;
            amount_cents: number;
          }>;
          const hasDebt = debts.some(
            (d) =>
              d.amount_cents > 0 &&
              d.group_id === args?.p_group_id &&
              d.recipient_id === args?.p_creditor_id &&
              d.payer_id === args?.p_debtor_id,
          );
          if (!hasDebt) {
            return Promise.resolve({
              data: null,
              error: { code: "P0001", message: "NO_POSITIVE_DEBT" },
            });
          }
          return Promise.resolve({
            data: {
              rate_limited: false,
              reminder: {
                id: "99999999-9999-4999-8999-999999999999",
                creditor_id: args?.p_creditor_id ?? USER_ID,
                debtor_id: args?.p_debtor_id ?? OTHER_USER_ID,
                group_id: args?.p_group_id ?? GROUP_ID,
                channel: args?.p_channel ?? "PUSH",
                sent_at: NOW_ISO,
              },
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      },
    ),
  });
}

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: vi.fn(async () => USER_ID),
    getOptionalUserId: vi.fn(async () => USER_ID),
    getProfile: vi.fn(async () => mockUser),
    getMemberships: vi.fn(async () => [mockMembership]),
    resolveRateLimitActorKey: vi.fn(async () => USER_ID),
    getClient: getClientMock,
    getAdminClient: getClientMock,
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByUser: vi.fn(async () => [mockMembership]),
    listByGroup: vi.fn(async () => ({
      members: [mockMembership],
      totalCount: 1,
    })),
    getByGroupAndUser: vi.fn(async () => mockMembership),
  },
}));

vi.mock("@/services/audit-logs.service", () => ({
  auditLogsService: {
    list: vi.fn(async () => ({
      groupId: GROUP_ID,
      totalCount: 1,
      entries: [
        {
          id: "77777777-7777-4777-8777-777777777777",
          group_id: GROUP_ID,
          actor_id: USER_ID,
          event_type: "GROUP_CREATED" as const,
          summary: "Created group Apartment 4B",
          metadata: {},
          created_at: NOW_ISO,
        },
      ],
    })),
    create: vi.fn(async () => ({})),
  },
}));

vi.mock("@/services/reminders.service", () => ({
  remindersService: {
    list: vi.fn(async () => ({ logs: [], totalCount: 0 })),
    listRecentForCooldown: vi.fn(async () => []),
    create: vi.fn(async () => ({
      id: "99999999-9999-4999-8999-999999999999",
      creditor_id: USER_ID,
      debtor_id: OTHER_USER_ID,
      group_id: GROUP_ID,
      channel: "PUSH" as const,
      sent_at: NOW_ISO,
    })),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Audit Logs & Reminders Hono Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [mockUser],
        group_debts: [
          {
            id: "88888888-8888-4888-8888-888888888888",
            group_id: GROUP_ID,
            payer_id: OTHER_USER_ID,
            recipient_id: USER_ID,
            amount_cents: 5000,
            currency: "USD",
            updated_at: NOW_ISO,
          },
        ],
      }),
    );
  });

  it("handles flattened audit-logs and reminders routes", async () => {
    const auditRes = await app.request(`/api/audit-logs?groupId=${GROUP_ID}`);
    expect(auditRes.status).toBe(200);

    const remListRes = await app.request(`/api/reminders?groupId=${GROUP_ID}`);
    expect(remListRes.status).toBe(200);

    const remPostRes = await app.request("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GROUP_ID,
        debtorId: OTHER_USER_ID,
      }),
    });
    expect(remPostRes.status).toBe(201);
  });
});
