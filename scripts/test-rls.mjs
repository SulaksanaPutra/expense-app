#!/usr/bin/env node
/**
 * Real-Supabase Postgres RLS & Constraint Integration Tests (`npm run test:rls`).
 *
 * Creates 3 isolated temporary users (admin, member, outsider) + 1 test group,
 * executes real PostgREST queries as each authenticated user against Postgres RLS,
 * and cleans up every temporary record in `finally`.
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
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY in .env.local",
  );
  process.exit(1);
}

async function apiFetch(urlPath, { method = "GET", key, jwt, body, headers = {} } = {}) {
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

async function createTempUser(label, stamp) {
  const email = `rls-test-${label}-${stamp}@ledgersplit.test`;
  const password = `RlsTest!${stamp}`;
  const created = await apiFetch("/auth/v1/admin/users", {
    method: "POST",
    key: SERVICE_KEY,
    body: {
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: `RLS ${label}` },
    },
  });
  if (!created.ok) {
    throw new Error(`Failed to create ${label} user: ${JSON.stringify(created.data)}`);
  }
  const userId = created.data.id;

  await apiFetch("/rest/v1/users", {
    method: "POST",
    key: SERVICE_KEY,
    headers: { Prefer: "resolution=merge-duplicates" },
    body: { id: userId, email, full_name: `RLS ${label}` },
  });

  const tok = await apiFetch("/auth/v1/token?grant_type=password", {
    method: "POST",
    key: ANON_KEY,
    body: { email, password },
  });
  if (!tok.ok || !tok.data?.access_token) {
    throw new Error(`Failed to sign in ${label}: ${JSON.stringify(tok.data)}`);
  }

  return { id: userId, email, jwt: tok.data.access_token };
}

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  const icon = pass ? "PASS" : "FAIL";
  console.log(`[${icon}] ${name}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  const stamp = Date.now();
  const createdUsers = [];
  let groupId = null;

  try {
    const admin = await createTempUser("admin", stamp);
    createdUsers.push(admin.id);
    const member = await createTempUser("member", stamp);
    createdUsers.push(member.id);
    const outsider = await createTempUser("outsider", stamp);
    createdUsers.push(outsider.id);

    // Seed group + memberships via service role
    const grpRes = await apiFetch("/rest/v1/groups", {
      method: "POST",
      key: SERVICE_KEY,
      headers: { Prefer: "return=representation" },
      body: {
        name: `[RLS-TEST] Isolation Group ${stamp}`,
        slug: `rls-test-${stamp}`,
        group_type: "RESIDENTIAL",
        base_currency: "USD",
        created_by: admin.id,
      },
    });
    if (!grpRes.ok) throw new Error(`Failed to create test group: ${JSON.stringify(grpRes.data)}`);
    groupId = grpRes.data[0].id;

    await apiFetch("/rest/v1/group_members", {
      method: "POST",
      key: SERVICE_KEY,
      body: [
        { group_id: groupId, user_id: admin.id, role: "ADMIN", status: "ACTIVE" },
        { group_id: groupId, user_id: member.id, role: "MEMBER", status: "ACTIVE" },
      ],
    });

    await apiFetch("/rest/v1/expenses", {
      method: "POST",
      key: SERVICE_KEY,
      body: {
        group_id: groupId,
        paid_by: admin.id,
        created_by: admin.id,
        description: "RLS Seed Utility Bill",
        category: "Utilities",
        amount_cents: 10000,
        currency: "USD",
        expense_date: new Date().toISOString().slice(0, 10),
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: admin.id, share_cents: 5000 },
          { user_id: member.id, share_cents: 5000 },
        ],
      },
    });

    // 1. Cross-group tenant isolation: outsider cannot read group or expenses
    const outsiderGroupRead = await apiFetch(`/rest/v1/groups?id=eq.${groupId}`, {
      key: ANON_KEY,
      jwt: outsider.jwt,
    });
    record(
      "RLS: Outsider cannot read another user's group",
      outsiderGroupRead.ok && Array.isArray(outsiderGroupRead.data) && outsiderGroupRead.data.length === 0,
      `rows=${Array.isArray(outsiderGroupRead.data) ? outsiderGroupRead.data.length : outsiderGroupRead.status}`,
    );

    const outsiderExpInsert = await apiFetch("/rest/v1/expenses", {
      method: "POST",
      key: ANON_KEY,
      jwt: outsider.jwt,
      body: {
        group_id: groupId,
        paid_by: outsider.id,
        created_by: outsider.id,
        description: "Unauthorized Expense",
        category: "Dining",
        amount_cents: 1000,
        currency: "USD",
        expense_date: new Date().toISOString().slice(0, 10),
        split_method: "EQUAL",
        split_breakdown: [{ user_id: outsider.id, share_cents: 1000 }],
      },
    });
    record(
      "RLS: Outsider blocked from inserting expense into foreign group",
      !outsiderExpInsert.ok && (outsiderExpInsert.data?.code === "42501" || outsiderExpInsert.data?.code === "P0001" || outsiderExpInsert.status === 401 || outsiderExpInsert.status === 403),
      `status=${outsiderExpInsert.status} code=${outsiderExpInsert.data?.code ?? "none"}`,
    );

    // 2. Active member CAN read group & expenses
    const memberExpRead = await apiFetch(`/rest/v1/expenses?group_id=eq.${groupId}`, {
      key: ANON_KEY,
      jwt: member.jwt,
    });
    record(
      "RLS: Active group member can read group expenses",
      memberExpRead.ok && Array.isArray(memberExpRead.data) && memberExpRead.data.length === 1,
      `rows=${Array.isArray(memberExpRead.data) ? memberExpRead.data.length : memberExpRead.status}`,
    );

    // 3. Unilateral debt settlement guard (requires migration 20261130000002 pushed)
    const debtorSettlement = await apiFetch("/rest/v1/settlements", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        group_id: groupId,
        payment_rail: "VENMO",
        payer_id: member.id,
        recipient_id: admin.id,
        amount_cents: 5000,
        currency: "USD",
      },
    });
    record(
      "RLS: Non-admin debtor blocked from unilaterally recording settlement (migration 20261130000002)",
      !debtorSettlement.ok && (debtorSettlement.data?.code === "42501" || debtorSettlement.status === 401 || debtorSettlement.status === 403),
      debtorSettlement.ok
        ? "ALLOWED (run `npm run db:push` to apply 20261130000002_restrict_settlement_insert_creditor_or_admin.sql)"
        : `status=${debtorSettlement.status} code=${debtorSettlement.data?.code ?? "none"}`,
    );

    const creditorSettlement = await apiFetch("/rest/v1/settlements", {
      method: "POST",
      key: ANON_KEY,
      jwt: admin.jwt,
      body: {
        group_id: groupId,
        payment_rail: "VENMO",
        payer_id: member.id,
        recipient_id: admin.id,
        amount_cents: 2500,
        currency: "USD",
      },
    });
    record(
      "RLS: Creditor / Admin allowed to record settlement",
      creditorSettlement.ok && creditorSettlement.status === 201,
      `status=${creditorSettlement.status} code=${creditorSettlement.data?.code ?? "none"}`,
    );

    // 4. Notification href CHECK constraint (requires migration 20261130000001 pushed)
    const badNotif = await apiFetch("/rest/v1/notifications", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        user_id: admin.id,
        group_id: groupId,
        type: "EXPENSE_ADDED",
        title: "RLS Href Check",
        description: "Testing external URL rejection",
        href: "https://evil.example/phish",
      },
    });
    record(
      "DB CHECK: Off-origin notification href rejected (migration 20261130000001)",
      !badNotif.ok && (badNotif.data?.code === "23514" || badNotif.data?.code === "42501"),
      badNotif.ok
        ? "ALLOWED (run `npm run db:push` to apply 20261130000001_security_hardening_notifications_rls.sql)"
        : `status=${badNotif.status} code=${badNotif.data?.code ?? "none"}`,
    );

    // 5. Distributed rate limit table isolation (requires migration 20261130000003 pushed)
    const rlDirectRead = await apiFetch("/rest/v1/api_rate_limits", {
      key: ANON_KEY,
      jwt: member.jwt,
    });
    record(
      "RLS: Authenticated user cannot read or tamper with api_rate_limits (migration 20261130000003)",
      rlDirectRead.status === 404 ||
        (rlDirectRead.ok && Array.isArray(rlDirectRead.data) && rlDirectRead.data.length === 0) ||
        rlDirectRead.status === 401 ||
        rlDirectRead.status === 403,
      `status=${rlDirectRead.status}`,
    );

    const failed = results.filter((r) => !r.pass);
    console.log(`\nRLS Integration Summary: ${results.length - failed.length}/${results.length} passed`);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (groupId) {
      await apiFetch(`/rest/v1/notifications?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/settlements?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/expenses?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/group_members?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/groups?id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    for (const uid of createdUsers) {
      await apiFetch(`/auth/v1/admin/users/${uid}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error("RLS TEST ERROR:", err);
  process.exit(1);
});
