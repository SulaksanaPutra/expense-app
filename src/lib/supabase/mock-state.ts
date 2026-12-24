import type { User } from "@supabase/supabase-js";
import type { RealtimeEventOutput } from "@/dto/realtime";

export const DEMO_USER_ID = "11111111-1111-4111-8111-111111111111";
const MARCUS_USER_ID = "22222222-2222-4222-8222-222222222222";
const SARAH_USER_ID = "33333333-3333-4333-8333-333333333333";
const ALEX_USER_ID = "44444444-4444-4444-8444-444444444444";

const DEMO_GROUP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DEMO_CYCLE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

export interface MockDbState {
  tables: Record<string, Record<string, unknown>[]>;
  authUsers: Map<string, User>;
}

const GLOBAL_KEY = "__ledgersplitE2EMockDb";

export function getMockDb(): MockDbState {
  const g = globalThis as Record<string, unknown>;
  if (!g[GLOBAL_KEY]) {
    const now = new Date();
    const nowIso = now.toISOString();
    const yearStr = String(now.getUTCFullYear());
    const monthStr = String(now.getUTCMonth() + 1).padStart(2, "0");
    const cycleSlug = `${yearStr}-${monthStr}`;
    const periodStart = `${yearStr}-${monthStr}-01`;
    const lastDay = new Date(
      Date.UTC(Number(yearStr), Number(monthStr), 0),
    ).getUTCDate();
    const periodEnd = `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`;

    const makeAuthUser = (
      id: string,
      email: string,
      fullName: string,
    ): User => ({
      id,
      aud: "authenticated",
      role: "authenticated",
      email,
      email_confirmed_at: nowIso,
      phone: "",
      confirmed_at: nowIso,
      last_sign_in_at: nowIso,
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { full_name: fullName, name: fullName },
      identities: [],
      created_at: nowIso,
      updated_at: nowIso,
      is_anonymous: false,
    });

    const authUsers = new Map<string, User>([
      [
        DEMO_USER_ID,
        makeAuthUser(DEMO_USER_ID, "demo@ledgersplit.test", "Jordan Doe"),
      ],
      [
        MARCUS_USER_ID,
        makeAuthUser(
          MARCUS_USER_ID,
          "demo-marcus@ledgersplit.test",
          "Marcus Kim",
        ),
      ],
      [
        SARAH_USER_ID,
        makeAuthUser(
          SARAH_USER_ID,
          "demo-sarah@ledgersplit.test",
          "Sarah Chen",
        ),
      ],
      [
        ALEX_USER_ID,
        makeAuthUser(ALEX_USER_ID, "demo-alex@ledgersplit.test", "Alex Lee"),
      ],
    ]);

    const tables: Record<string, Record<string, unknown>[]> = {
      users: [
        {
          id: DEMO_USER_ID,
          email: "demo@ledgersplit.test",
          full_name: "Jordan Doe",
          phone_number: null,
          phone_verified: false,
          timezone: "America/Los_Angeles",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          is_guest: false,
          guest_created_by: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        {
          id: MARCUS_USER_ID,
          email: "demo-marcus@ledgersplit.test",
          full_name: "Marcus Kim",
          phone_number: null,
          phone_verified: false,
          timezone: "America/Los_Angeles",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          is_guest: false,
          guest_created_by: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        {
          id: SARAH_USER_ID,
          email: "demo-sarah@ledgersplit.test",
          full_name: "Sarah Chen",
          phone_number: null,
          phone_verified: false,
          timezone: "America/New_York",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          is_guest: false,
          guest_created_by: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        {
          id: ALEX_USER_ID,
          email: "demo-alex@ledgersplit.test",
          full_name: "Alex Lee",
          phone_number: null,
          phone_verified: false,
          timezone: "America/Chicago",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          is_guest: false,
          guest_created_by: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      user_settings: [
        {
          user_id: DEMO_USER_ID,
          auto_include_in_expenses: true,
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
            cycle_close_reminder: true,
            monthly_summary_digest: false,
            sms_nudges_opt_in: false,
            auto_settlement_reminders: true,
            default_split_method: "EQUAL",
          },
          updated_at: nowIso,
        },
      ],
      settlement_handles: [
        {
          id: "f0000000-0000-4000-8000-000000001111",
          user_id: DEMO_USER_ID,
          provider: "VENMO",
          handle: "@jordan-doe",
          display_note: "Primary Venmo",
          is_default: true,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      groups: [
        {
          id: DEMO_GROUP_ID,
          name: "Apartment 4B Shared",
          slug: "demo-apt-4b",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          base_currency: "USD",
          split_mode: "EQUAL",
          operational_budget_cents: 300000,
          billing_cycle_anchor_day: 1,
          cycle_reset_day: 1,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: true,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "demo-apt-4b-invite",
          invite_token_version: 1,
          created_by: DEMO_USER_ID,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      group_settings: [
        {
          group_id: DEMO_GROUP_ID,
          auto_settle_on_reset: false,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          send_cycle_close_reminders: true,
          updated_at: nowIso,
        },
      ],
      group_members: [
        {
          group_id: DEMO_GROUP_ID,
          user_id: DEMO_USER_ID,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: nowIso,
        },
        {
          group_id: DEMO_GROUP_ID,
          user_id: MARCUS_USER_ID,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: nowIso,
        },
      ],
      group_invites: [],
      billing_cycles: [
        {
          id: DEMO_CYCLE_ID,
          group_id: DEMO_GROUP_ID,
          cycle_slug: cycleSlug,
          period_start: periodStart,
          period_end: periodEnd,
          status: "OPEN",
          closed_at: null,
          closed_by: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      expenses: [
        {
          id: "e0000000-0000-4000-8000-000000001111",
          group_id: DEMO_GROUP_ID,
          paid_by: DEMO_USER_ID,
          created_by: DEMO_USER_ID,
          description: "Trader Joe's Groceries",
          category: "Groceries",
          amount_cents: 8450,
          currency: "USD",
          expense_date: periodStart,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: DEMO_USER_ID, share_cents: 4225 },
            { user_id: MARCUS_USER_ID, share_cents: 4225 },
          ],
          receipt_url: null,
          is_locked: false,
          deleted_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      expense_revisions: [],
      expense_adjustments: [],
      settlements: [],
      reminder_logs: [],
      group_audit_logs: [],
      notifications: [],
      api_rate_limits: [],
      group_balances: [
        {
          group_id: DEMO_GROUP_ID,
          user_id: DEMO_USER_ID,
          currency: "USD",
          balance_cents: 4225,
          unsettled_expense_count: 1,
          updated_at: nowIso,
        },
        {
          group_id: DEMO_GROUP_ID,
          user_id: MARCUS_USER_ID,
          currency: "USD",
          balance_cents: -4225,
          unsettled_expense_count: 1,
          updated_at: nowIso,
        },
      ],
      group_debts: [
        {
          id: "d0000000-0000-4000-8000-000000001111",
          group_id: DEMO_GROUP_ID,
          payer_id: MARCUS_USER_ID,
          recipient_id: DEMO_USER_ID,
          amount_cents: 4225,
          currency: "USD",
          updated_at: nowIso,
        },
      ],
      group_cycle_summaries: [
        {
          id: "c0000000-0000-4000-8000-000000001111",
          group_id: DEMO_GROUP_ID,
          billing_cycle_id: DEMO_CYCLE_ID,
          cycle_slug: cycleSlug,
          currency: "USD",
          total_expenses_cents: 8450,
          total_settled_cents: 0,
          transaction_count: 1,
          category_totals: [
            { category: "Groceries", amount_cents: 8450, transaction_count: 1 },
          ],
          member_totals: [
            { user_id: DEMO_USER_ID, paid_cents: 8450, share_cents: 4225 },
            { user_id: MARCUS_USER_ID, paid_cents: 0, share_cents: 4225 },
          ],
          updated_at: nowIso,
        },
      ],
      expense_reports: [
        {
          expense_id: "e0000000-0000-4000-8000-000000001111",
          group_id: DEMO_GROUP_ID,
          cycle_slug: periodStart.slice(0, 7),
          expense_date: periodStart,
          description: "Trader Joe's Groceries",
          category: "Groceries",
          paid_by: DEMO_USER_ID,
          amount_cents: 8450,
          currency: "USD",
          split_method: "EQUAL",
          is_locked: false,
          synced_at: nowIso,
        },
      ],
      report_outbox: [],
      report_templates: [],
    };

    g[GLOBAL_KEY] = { tables, authUsers } satisfies MockDbState;
  }
  return g[GLOBAL_KEY] as MockDbState;
}

const REALTIME_LISTENERS_KEY = "__ledgersplitMockRealtimeListeners";

function getMockRealtimeListeners(): Set<(event: RealtimeEventOutput) => void> {
  const g = globalThis as Record<string, unknown>;
  if (!g[REALTIME_LISTENERS_KEY]) {
    g[REALTIME_LISTENERS_KEY] = new Set<(event: RealtimeEventOutput) => void>();
  }
  return g[REALTIME_LISTENERS_KEY] as Set<(event: RealtimeEventOutput) => void>;
}

export function subscribeMockRealtimeEvents(
  listener: (event: RealtimeEventOutput) => void,
): () => void {
  const listeners = getMockRealtimeListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitMockRealtimeEvent(event: RealtimeEventOutput): void {
  for (const listener of getMockRealtimeListeners()) {
    try {
      listener(event);
    } catch (err) {
      console.warn("[mock-realtime] Listener failed:", err);
    }
  }
}
