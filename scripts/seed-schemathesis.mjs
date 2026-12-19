#!/usr/bin/env node
/**
 * Deterministic Tenant A/B fixture seeder for live Schemathesis v4 OpenAPI fuzzing.
 *
 * Provisions isolated Tenant A (authenticated user + JWT + fixture data) and
 * Tenant B (foreign group + expense IDs for IDOR checks) directly against the
 * ephemeral Supabase Auth/Admin and PostgREST APIs with zero repository secrets.
 */
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const SUPABASE_URL =
  process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error(
    "Missing SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL, SUPABASE_ANON_KEY/NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.",
  );
  process.exit(1);
}

const FIXTURES = {
  tenantA: {
    userId: "00000000-0000-4000-8000-0000000000a0",
    email: "schemathesis-tenant-a@ledgersplit.test",
    password: "SchemathesisTenantA!2026",
    fullName: "Schemathesis Tenant A",
    peerId: "00000000-0000-4000-8000-0000000000a9",
    peerEmail: "schemathesis-tenant-a-peer@ledgersplit.test",
    peerPassword: "SchemathesisTenantAPeer!2026",
    peerName: "Schemathesis Tenant A Peer",
    groupId: "00000000-0000-4000-8000-0000000000a1",
    groupSlug: "schemathesis-tenant-a-group",
    cycleId: "00000000-0000-4000-8000-0000000000a2",
    expenseId: "00000000-0000-4000-8000-0000000000e1",
    handleId: "00000000-0000-4000-8000-0000000000a3",
    settlementId: "00000000-0000-4000-8000-0000000000a4",
    notificationId: "00000000-0000-4000-8000-0000000000a5",
    reminderId: "00000000-0000-4000-8000-0000000000a6",
    inviteId: "00000000-0000-4000-8000-0000000000a7",
    templateId: "00000000-0000-4000-8000-0000000000a8",
  },
  tenantB: {
    userId: "00000000-0000-4000-8000-0000000000b0",
    email: "schemathesis-tenant-b@ledgersplit.test",
    password: "SchemathesisTenantB!2026",
    fullName: "Schemathesis Tenant B",
    groupId: "00000000-0000-4000-8000-0000000000b2",
    groupSlug: "schemathesis-tenant-b-group",
    expenseId: "00000000-0000-4000-8000-0000000000e2",
  },
};

async function apiFetch(
  urlPath,
  { method = "GET", key, jwt, body, headers = {} } = {},
) {
  const res = await fetch(`${SUPABASE_URL}${urlPath}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${jwt ?? key}`,
      "Content-Type": "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, data: json };
}

async function assertRestUpsert(table, body, onConflict) {
  const query = onConflict
    ? `?on_conflict=${encodeURIComponent(onConflict)}`
    : "";
  const res = await apiFetch(`/rest/v1/${table}${query}`, {
    method: "POST",
    key: SERVICE_KEY,
    headers: {
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body,
  });
  if (!res.ok) {
    throw new Error(
      `Failed to upsert into ${table} (HTTP ${res.status}): ${JSON.stringify(res.data)}`,
    );
  }
  return res.data;
}

async function ensureAuthUser({ id, email, password, fullName }) {
  const created = await apiFetch("/auth/v1/admin/users", {
    method: "POST",
    key: SERVICE_KEY,
    body: {
      id,
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    },
  });

  if (!created.ok) {
    const updated = await apiFetch(`/auth/v1/admin/users/${id}`, {
      method: "PUT",
      key: SERVICE_KEY,
      body: {
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      },
    });
    if (!updated.ok) {
      throw new Error(
        `Failed to create/update auth user ${email}: create=${JSON.stringify(created.data)} update=${JSON.stringify(updated.data)}`,
      );
    }
  }

  await assertRestUpsert(
    "users",
    {
      id,
      email,
      full_name: fullName,
      base_currency: "USD",
      display_currency: "USD",
    },
    "id",
  );

  await assertRestUpsert(
    "user_settings",
    {
      user_id: id,
      auto_include_in_expenses: true,
      notification_prefs: {
        new_expense_added: true,
        settlement_recorded: true,
        cycle_close_reminder: true,
        monthly_summary_digest: true,
      },
    },
    "user_id",
  );
}

async function signInUser(email, password) {
  const res = await apiFetch("/auth/v1/token?grant_type=password", {
    method: "POST",
    key: ANON_KEY,
    body: { email, password },
  });
  if (!res.ok || !res.data?.access_token) {
    throw new Error(
      `Failed to sign in ${email} (HTTP ${res.status}): ${JSON.stringify(res.data)}`,
    );
  }
  return res.data.access_token;
}

async function main() {
  const { tenantA, tenantB } = FIXTURES;

  await ensureAuthUser({
    id: tenantA.userId,
    email: tenantA.email,
    password: tenantA.password,
    fullName: tenantA.fullName,
  });
  await ensureAuthUser({
    id: tenantA.peerId,
    email: tenantA.peerEmail,
    password: tenantA.peerPassword,
    fullName: tenantA.peerName,
  });
  await ensureAuthUser({
    id: tenantB.userId,
    email: tenantB.email,
    password: tenantB.password,
    fullName: tenantB.fullName,
  });

  await assertRestUpsert(
    "groups",
    [
      {
        id: tenantA.groupId,
        name: "Schemathesis Tenant A Group",
        slug: tenantA.groupSlug,
        group_type: "RESIDENTIAL",
        category: "HOME",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 250000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        created_by: tenantA.userId,
      },
      {
        id: tenantB.groupId,
        name: "Schemathesis Tenant B Group",
        slug: tenantB.groupSlug,
        group_type: "RESIDENTIAL",
        category: "HOME",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 250000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        created_by: tenantB.userId,
      },
    ],
    "id",
  );

  await assertRestUpsert(
    "group_settings",
    [
      {
        group_id: tenantA.groupId,
        auto_settle_on_reset: false,
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
        send_cycle_close_reminders: true,
      },
      {
        group_id: tenantB.groupId,
        auto_settle_on_reset: false,
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
        send_cycle_close_reminders: true,
      },
    ],
    "group_id",
  );

  await assertRestUpsert(
    "group_members",
    [
      {
        group_id: tenantA.groupId,
        user_id: tenantA.userId,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 50,
        share_units: 1,
      },
      {
        group_id: tenantA.groupId,
        user_id: tenantA.peerId,
        role: "MEMBER",
        status: "ACTIVE",
        share_percentage: 50,
        share_units: 1,
      },
      {
        group_id: tenantB.groupId,
        user_id: tenantB.userId,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 100,
        share_units: 1,
      },
    ],
    "group_id,user_id",
  );

  const now = new Date();
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  )
    .toISOString()
    .slice(0, 10);
  const periodEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  )
    .toISOString()
    .slice(0, 10);
  const todayIso = now.toISOString().slice(0, 10);
  const currentCycleSlug = todayIso.slice(0, 7);

  await assertRestUpsert(
    "billing_cycles",
    {
      id: tenantA.cycleId,
      group_id: tenantA.groupId,
      period_start: periodStart,
      period_end: periodEnd,
      status: "OPEN",
    },
    "id",
  );

  await assertRestUpsert(
    "expenses",
    [
      {
        id: tenantA.expenseId,
        group_id: tenantA.groupId,
        created_by: tenantA.userId,
        paid_by: tenantA.userId,
        description: "Schemathesis Tenant A Expense",
        category: "Housing & Utilities",
        expense_date: todayIso,
        amount_cents: 10000,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: tenantA.userId, share_cents: 5000 },
          { user_id: tenantA.peerId, share_cents: 5000 },
        ],
        is_locked: false,
      },
      {
        id: tenantB.expenseId,
        group_id: tenantB.groupId,
        created_by: tenantB.userId,
        paid_by: tenantB.userId,
        description: "Schemathesis Tenant B Secret Expense",
        category: "Housing & Utilities",
        expense_date: todayIso,
        amount_cents: 25000,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [{ user_id: tenantB.userId, share_cents: 25000 }],
        is_locked: false,
      },
    ],
    "id",
  );

  await assertRestUpsert(
    "expense_reports",
    [
      {
        expense_id: tenantA.expenseId,
        group_id: tenantA.groupId,
        cycle_slug: currentCycleSlug,
        expense_date: todayIso,
        description: "Schemathesis Tenant A Expense",
        category: "Housing & Utilities",
        paid_by: tenantA.userId,
        amount_cents: 10000,
        currency: "USD",
        split_method: "EQUAL",
        is_locked: false,
      },
      {
        expense_id: tenantB.expenseId,
        group_id: tenantB.groupId,
        cycle_slug: currentCycleSlug,
        expense_date: todayIso,
        description: "Schemathesis Tenant B Secret Expense",
        category: "Housing & Utilities",
        paid_by: tenantB.userId,
        amount_cents: 25000,
        currency: "USD",
        split_method: "EQUAL",
        is_locked: false,
      },
    ],
    "expense_id",
  );

  await assertRestUpsert(
    "settlement_handles",
    {
      id: tenantA.handleId,
      user_id: tenantA.userId,
      provider: "VENMO",
      handle: "@schemathesis-a",
      display_note: "Schemathesis Venmo",
      is_default: true,
    },
    "id",
  );

  await assertRestUpsert(
    "settlements",
    {
      id: tenantA.settlementId,
      group_id: tenantA.groupId,
      payer_id: tenantA.peerId,
      recipient_id: tenantA.userId,
      amount_cents: 2500,
      currency: "USD",
      payment_rail: "VENMO",
      settlement_handle_id: tenantA.handleId,
      settled_at: now.toISOString(),
    },
    "id",
  );

  await assertRestUpsert(
    "notifications",
    {
      id: tenantA.notificationId,
      user_id: tenantA.userId,
      group_id: tenantA.groupId,
      actor_id: tenantA.peerId,
      expense_id: tenantA.expenseId,
      type: "NEW_EXPENSE",
      title: "New expense logged",
      description: "Schemathesis Tenant A Expense",
      delta_cents: 5000,
      currency: "USD",
    },
    "id",
  );

  await assertRestUpsert(
    "reminder_logs",
    {
      id: tenantA.reminderId,
      creditor_id: tenantA.userId,
      debtor_id: tenantA.peerId,
      group_id: tenantA.groupId,
      channel: "EMAIL",
      sent_at: now.toISOString(),
    },
    "id",
  );

  await assertRestUpsert(
    "group_invites",
    {
      id: tenantA.inviteId,
      group_id: tenantA.groupId,
      invited_email: "schemathesis-invitee@ledgersplit.test",
      invited_by: tenantA.userId,
      token: "schemathesis-deterministic-invite-token",
      status: "PENDING",
      expires_at: new Date(
        now.getTime() + 14 * 24 * 60 * 60 * 1000,
      ).toISOString(),
    },
    "id",
  );

  await assertRestUpsert(
    "report_templates",
    {
      id: tenantA.templateId,
      user_id: tenantA.userId,
      name: "Schemathesis Monthly Spend",
      description: "Deterministic template for Schemathesis",
      dataset: "EXPENSE_REPORTS",
      schema_version: 1,
      spec_json: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "SINGLE_CYCLE",
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT", "COUNT"],
        filters: {},
        sort: {
          field: "SUM_AMOUNT",
          direction: "DESC",
        },
        kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
      },
      is_pinned: false,
    },
    "id",
  );

  for (const groupId of [tenantA.groupId, tenantB.groupId]) {
    const recomputeRes = await apiFetch(
      "/rest/v1/rpc/recompute_group_read_models",
      {
        method: "POST",
        key: SERVICE_KEY,
        body: { p_group_id: groupId },
      },
    );
    if (!recomputeRes.ok) {
      throw new Error(
        `Failed to recompute read models for ${groupId} (HTTP ${recomputeRes.status}): ${JSON.stringify(recomputeRes.data)}`,
      );
    }
  }

  const tenantAJwt = await signInUser(tenantA.email, tenantA.password);
  const jwtPattern = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!jwtPattern.test(tenantAJwt)) {
    throw new Error("Received malformed JWT from Supabase Auth sign-in.");
  }
  if (
    !uuidPattern.test(tenantB.groupId) ||
    !uuidPattern.test(tenantB.expenseId)
  ) {
    throw new Error("Tenant B fixture identifiers failed UUID validation.");
  }

  if (process.env.GITHUB_ENV) {
    console.log(`::add-mask::${tenantAJwt}`);
    fs.appendFileSync(
      process.env.GITHUB_ENV,
      [
        `API_TOKEN_TENANT_A=${tenantAJwt}`,
        `TENANT_B_GROUP_ID=${tenantB.groupId}`,
        `TENANT_B_EXPENSE_ID=${tenantB.expenseId}`,
        "",
      ].join("\n"),
    );
  }

  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      [
        `api-token-tenant-a=${tenantAJwt}`,
        `tenant-b-group-id=${tenantB.groupId}`,
        `tenant-b-expense-id=${tenantB.expenseId}`,
        "",
      ].join("\n"),
    );
  }

  if (process.argv.includes("--json")) {
    // Intentional CLI contract: --json emits the ephemeral test-tenant token to stdout for local/CI callers.
    const jsonOutput = JSON.stringify(
      {
        API_TOKEN_TENANT_A: tenantAJwt,
        TENANT_B_GROUP_ID: tenantB.groupId,
        TENANT_B_EXPENSE_ID: tenantB.expenseId,
        TENANT_A_USER_ID: tenantA.userId,
        TENANT_A_GROUP_ID: tenantA.groupId,
        TENANT_A_EXPENSE_ID: tenantA.expenseId,
      },
      null,
      2,
    );
    process.stdout.write(`${jsonOutput}\n`);
    return;
  }

  console.log(
    `Seeded Schemathesis fixtures: Tenant A (${tenantA.userId}, group ${tenantA.groupId}), Tenant B (group ${tenantB.groupId}, expense ${tenantB.expenseId}).`,
  );
}

main().catch((err) => {
  console.error("[seed-schemathesis] Fatal error:", err);
  process.exit(1);
});
