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
  const createdGuestIds = [];
  let groupId = null;
  let expenseId = null;
  let handleId = null;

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

    const expSeed = await apiFetch("/rest/v1/expenses", {
      method: "POST",
      key: SERVICE_KEY,
      headers: { Prefer: "return=representation" },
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
    if (!expSeed.ok) throw new Error(`Failed to seed expense: ${JSON.stringify(expSeed.data)}`);
    expenseId = expSeed.data[0].id;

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
      "RLS: Non-admin debtor blocked from unilaterally recording CONFIRMED settlement (migration 20261130000002)",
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

    // 6. Guest members RLS: non-member cannot read, insert, or delete guest members
    const guestCreate = await apiFetch("/rest/v1/rpc/create_group_guest_member", {
      method: "POST",
      key: ANON_KEY,
      jwt: admin.jwt,
      body: { p_group_id: groupId, p_name: `RLS Guest ${stamp}` },
    });
    const guestId = Array.isArray(guestCreate.data) ? guestCreate.data[0]?.user_id : guestCreate.data?.user_id;
    if (guestId) createdGuestIds.push(guestId);

    const outsiderGuestRead = guestId
      ? await apiFetch(`/rest/v1/users?id=eq.${guestId}`, {
          key: ANON_KEY,
          jwt: outsider.jwt,
        })
      : { ok: false, data: [] };
    record(
      "RLS (guest_members): Non-member cannot read guest user row",
      Boolean(guestId) && outsiderGuestRead.ok && Array.isArray(outsiderGuestRead.data) && outsiderGuestRead.data.length === 0,
      `guestCreated=${Boolean(guestId)} rows=${Array.isArray(outsiderGuestRead.data) ? outsiderGuestRead.data.length : outsiderGuestRead.status}`,
    );

    const outsiderGuestInsert = await apiFetch("/rest/v1/rpc/create_group_guest_member", {
      method: "POST",
      key: ANON_KEY,
      jwt: outsider.jwt,
      body: { p_group_id: groupId, p_name: "Unauthorized Guest" },
    });
    record(
      "RLS (guest_members): Non-member blocked from creating guest member via RPC",
      !outsiderGuestInsert.ok,
      `status=${outsiderGuestInsert.status}`,
    );

    const outsiderGuestDelete = guestId
      ? await apiFetch(`/rest/v1/group_members?group_id=eq.${groupId}&user_id=eq.${guestId}`, {
          method: "DELETE",
          key: ANON_KEY,
          jwt: outsider.jwt,
          headers: { Prefer: "return=representation" },
        })
      : { ok: false, data: [] };
    record(
      "RLS (guest_members): Non-member cannot delete guest membership",
      Boolean(guestId) && (!outsiderGuestDelete.ok || (Array.isArray(outsiderGuestDelete.data) && outsiderGuestDelete.data.length === 0)),
      `status=${outsiderGuestDelete.status} deleted=${Array.isArray(outsiderGuestDelete.data) ? outsiderGuestDelete.data.length : "err"}`,
    );

    // 7. Expense revisions RLS: non-member cannot read or insert
    await apiFetch("/rest/v1/expense_revisions", {
      method: "POST",
      key: SERVICE_KEY,
      body: {
        expense_id: expenseId,
        updated_by: admin.id,
        old_snapshot: { amount_cents: 9000 },
        new_snapshot: { amount_cents: 10000 },
      },
    });

    const outsiderRevRead = await apiFetch(`/rest/v1/expense_revisions?expense_id=eq.${expenseId}`, {
      key: ANON_KEY,
      jwt: outsider.jwt,
    });
    record(
      "RLS (expense_revisions): Non-member cannot read expense revisions",
      outsiderRevRead.ok && Array.isArray(outsiderRevRead.data) && outsiderRevRead.data.length === 0,
      `rows=${Array.isArray(outsiderRevRead.data) ? outsiderRevRead.data.length : outsiderRevRead.status}`,
    );

    const outsiderRevInsert = await apiFetch("/rest/v1/expense_revisions", {
      method: "POST",
      key: ANON_KEY,
      jwt: outsider.jwt,
      body: {
        expense_id: expenseId,
        updated_by: outsider.id,
        old_snapshot: {},
        new_snapshot: { tampered: true },
      },
    });
    record(
      "RLS (expense_revisions): Non-member blocked from inserting expense revision",
      !outsiderRevInsert.ok && (outsiderRevInsert.data?.code === "42501" || outsiderRevInsert.status === 401 || outsiderRevInsert.status === 403),
      `status=${outsiderRevInsert.status} code=${outsiderRevInsert.data?.code ?? "none"}`,
    );

    // 8. Settlement handles RLS: cross-user isolation & non-owner cannot mutate
    const handleSeed = await apiFetch("/rest/v1/settlement_handles", {
      method: "POST",
      key: SERVICE_KEY,
      headers: { Prefer: "return=representation" },
      body: {
        user_id: admin.id,
        provider: "VENMO",
        handle: `@rls-admin-${stamp}`,
        is_default: true,
      },
    });
    if (!handleSeed.ok) throw new Error(`Failed to seed settlement handle: ${JSON.stringify(handleSeed.data)}`);
    handleId = handleSeed.data[0].id;

    const outsiderHandleRead = await apiFetch(`/rest/v1/settlement_handles?id=eq.${handleId}`, {
      key: ANON_KEY,
      jwt: outsider.jwt,
    });
    record(
      "RLS (settlement_handles): Outsider without shared group cannot read handle",
      outsiderHandleRead.ok && Array.isArray(outsiderHandleRead.data) && outsiderHandleRead.data.length === 0,
      `rows=${Array.isArray(outsiderHandleRead.data) ? outsiderHandleRead.data.length : outsiderHandleRead.status}`,
    );

    const peerHandleUpdate = await apiFetch(`/rest/v1/settlement_handles?id=eq.${handleId}`, {
      method: "PATCH",
      key: ANON_KEY,
      jwt: member.jwt,
      headers: { Prefer: "return=representation" },
      body: { handle: "@hijacked-handle" },
    });
    record(
      "RLS (settlement_handles): Non-owner group peer cannot update another user's handle",
      !peerHandleUpdate.ok || (Array.isArray(peerHandleUpdate.data) && peerHandleUpdate.data.length === 0),
      `status=${peerHandleUpdate.status} updated=${Array.isArray(peerHandleUpdate.data) ? peerHandleUpdate.data.length : "err"}`,
    );

    const peerHandleDelete = await apiFetch(`/rest/v1/settlement_handles?id=eq.${handleId}`, {
      method: "DELETE",
      key: ANON_KEY,
      jwt: member.jwt,
      headers: { Prefer: "return=representation" },
    });
    record(
      "RLS (settlement_handles): Non-owner cannot delete another user's handle",
      !peerHandleDelete.ok || (Array.isArray(peerHandleDelete.data) && peerHandleDelete.data.length === 0),
      `status=${peerHandleDelete.status} deleted=${Array.isArray(peerHandleDelete.data) ? peerHandleDelete.data.length : "err"}`,
    );

    // 9. PENDING_CONFIRMATION settlements RLS (requires migration 20261130000006)
    const pendingCreate = await apiFetch("/rest/v1/settlements", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      headers: { Prefer: "return=representation" },
      body: {
        group_id: groupId,
        payment_rail: "VENMO",
        payer_id: member.id,
        recipient_id: admin.id,
        amount_cents: 1500,
        currency: "USD",
        status: "PENDING_CONFIRMATION",
      },
    });
    const pendingId = pendingCreate.ok ? pendingCreate.data?.[0]?.id : null;
    record(
      "RLS (PENDING_CONFIRMATION): Debtor can log PENDING_CONFIRMATION settlement",
      pendingCreate.ok && pendingCreate.status === 201 && Boolean(pendingId),
      `status=${pendingCreate.status} code=${pendingCreate.data?.code ?? "none"}`,
    );

    const outsiderPendingRead = pendingId
      ? await apiFetch(`/rest/v1/settlements?id=eq.${pendingId}`, {
          key: ANON_KEY,
          jwt: outsider.jwt,
        })
      : { ok: false, data: [] };
    record(
      "RLS (PENDING_CONFIRMATION): Outsider cannot read pending settlement",
      Boolean(pendingId) && outsiderPendingRead.ok && Array.isArray(outsiderPendingRead.data) && outsiderPendingRead.data.length === 0,
      `rows=${Array.isArray(outsiderPendingRead.data) ? outsiderPendingRead.data.length : outsiderPendingRead.status}`,
    );

    const debtorConfirm = pendingId
      ? await apiFetch(`/rest/v1/settlements?id=eq.${pendingId}`, {
          method: "PATCH",
          key: ANON_KEY,
          jwt: member.jwt,
          headers: { Prefer: "return=representation" },
          body: { status: "CONFIRMED", confirmed_by: member.id },
        })
      : { ok: false, data: [] };
    record(
      "RLS (PENDING_CONFIRMATION): Debtor blocked from confirming own pending settlement",
      Boolean(pendingId) && (!debtorConfirm.ok || (Array.isArray(debtorConfirm.data) && debtorConfirm.data.length === 0)),
      `status=${debtorConfirm.status} updated=${Array.isArray(debtorConfirm.data) ? debtorConfirm.data.length : "err"}`,
    );

    const creditorConfirm = pendingId
      ? await apiFetch(`/rest/v1/settlements?id=eq.${pendingId}`, {
          method: "PATCH",
          key: ANON_KEY,
          jwt: admin.jwt,
          headers: { Prefer: "return=representation" },
          body: { status: "CONFIRMED", confirmed_by: admin.id },
        })
      : { ok: false, data: [] };
    record(
      "RLS (PENDING_CONFIRMATION): Creditor/Admin can confirm pending settlement",
      Boolean(pendingId) && creditorConfirm.ok && Array.isArray(creditorConfirm.data) && creditorConfirm.data[0]?.status === "CONFIRMED",
      `status=${creditorConfirm.status} newStatus=${Array.isArray(creditorConfirm.data) ? creditorConfirm.data[0]?.status : "err"}`,
    );

    const pendingDismissSeed = await apiFetch("/rest/v1/settlements", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      headers: { Prefer: "return=representation" },
      body: {
        group_id: groupId,
        payment_rail: "VENMO",
        payer_id: member.id,
        recipient_id: admin.id,
        amount_cents: 500,
        currency: "USD",
        status: "PENDING_CONFIRMATION",
      },
    });
    const pendingDismissId = pendingDismissSeed.ok ? pendingDismissSeed.data?.[0]?.id : null;

    const outsiderPendingReject = pendingDismissId
      ? await apiFetch(`/rest/v1/settlements?id=eq.${pendingDismissId}`, {
          method: "DELETE",
          key: ANON_KEY,
          jwt: outsider.jwt,
          headers: { Prefer: "return=representation" },
        })
      : { ok: false, data: [] };
    record(
      "RLS (PENDING_CONFIRMATION): Outsider cannot delete/reject pending settlement",
      Boolean(pendingDismissId) && (!outsiderPendingReject.ok || (Array.isArray(outsiderPendingReject.data) && outsiderPendingReject.data.length === 0)),
      `status=${outsiderPendingReject.status} deleted=${Array.isArray(outsiderPendingReject.data) ? outsiderPendingReject.data.length : "err"}`,
    );

    const debtorPendingCancel = pendingDismissId
      ? await apiFetch(`/rest/v1/settlements?id=eq.${pendingDismissId}`, {
          method: "DELETE",
          key: ANON_KEY,
          jwt: member.jwt,
          headers: { Prefer: "return=representation" },
        })
      : { ok: false, data: [] };
    record(
      "RLS (PENDING_CONFIRMATION): Debtor can cancel own PENDING_CONFIRMATION settlement",
      Boolean(pendingDismissId) && debtorPendingCancel.ok && Array.isArray(debtorPendingCancel.data) && debtorPendingCancel.data.length === 1,
      `status=${debtorPendingCancel.status} deleted=${Array.isArray(debtorPendingCancel.data) ? debtorPendingCancel.data.length : "err"}`,
    );

    const failed = results.filter((r) => !r.pass);
    console.log(`\nRLS Integration Summary: ${results.length - failed.length}/${results.length} passed`);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (handleId) {
      await apiFetch(`/rest/v1/settlement_handles?id=eq.${handleId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    if (expenseId) {
      await apiFetch(`/rest/v1/expense_revisions?expense_id=eq.${expenseId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    if (groupId) {
      await apiFetch(`/rest/v1/notifications?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/settlements?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/expenses?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/group_members?group_id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/groups?id=eq.${groupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    for (const gid of createdGuestIds) {
      await apiFetch(`/rest/v1/users?id=eq.${gid}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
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
