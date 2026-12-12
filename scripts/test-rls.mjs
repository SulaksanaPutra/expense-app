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
  let eurGroupId = null;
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

    // 10. Report templates owner-only RLS & atomic concurrent 50-template quota (migration 20261211000001)
    const sampleSpec = {
      schemaVersion: 1,
      dataset: "EXPENSE_REPORTS",
      timeWindow: "SINGLE_CYCLE",
      groupBy: ["category"],
      metrics: ["SUM_AMOUNT", "COUNT"],
      filters: {},
      sort: { field: "SUM_AMOUNT", direction: "DESC" },
      kpis: ["TOTAL_SPEND"],
    };

    const ownerTemplateCreate = await apiFetch("/rest/v1/report_templates", {
      method: "POST",
      key: ANON_KEY,
      jwt: admin.jwt,
      headers: { Prefer: "return=representation" },
      body: {
        user_id: admin.id,
        name: `RLS Owner Report ${stamp}`,
        description: "Owner isolation test template",
        dataset: "EXPENSE_REPORTS",
        schema_version: 1,
        spec_json: sampleSpec,
      },
    });
    const templateId = ownerTemplateCreate.ok ? ownerTemplateCreate.data?.[0]?.id : null;
    record(
      "RLS (report_templates): Owner can create personal report template",
      ownerTemplateCreate.ok && ownerTemplateCreate.status === 201 && Boolean(templateId),
      `status=${ownerTemplateCreate.status} code=${ownerTemplateCreate.data?.code ?? "none"}`,
    );

    const peerTemplateRead = templateId
      ? await apiFetch(`/rest/v1/report_templates?id=eq.${templateId}`, {
          key: ANON_KEY,
          jwt: member.jwt,
        })
      : { ok: false, data: [] };
    record(
      "RLS (report_templates): Non-owner group peer cannot read another user's template",
      Boolean(templateId) && peerTemplateRead.ok && Array.isArray(peerTemplateRead.data) && peerTemplateRead.data.length === 0,
      `rows=${Array.isArray(peerTemplateRead.data) ? peerTemplateRead.data.length : peerTemplateRead.status}`,
    );

    const peerTemplateInsert = await apiFetch("/rest/v1/report_templates", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        user_id: admin.id,
        name: "Forged Template",
        dataset: "EXPENSE_REPORTS",
        schema_version: 1,
        spec_json: sampleSpec,
      },
    });
    record(
      "RLS (report_templates): Non-owner blocked from inserting template for another user",
      !peerTemplateInsert.ok && (peerTemplateInsert.data?.code === "42501" || peerTemplateInsert.status === 401 || peerTemplateInsert.status === 403),
      `status=${peerTemplateInsert.status} code=${peerTemplateInsert.data?.code ?? "none"}`,
    );

    const peerTemplateUpdate = templateId
      ? await apiFetch(`/rest/v1/report_templates?id=eq.${templateId}`, {
          method: "PATCH",
          key: ANON_KEY,
          jwt: member.jwt,
          headers: { Prefer: "return=representation" },
          body: { name: "Hijacked Report" },
        })
      : { ok: false, data: [] };
    record(
      "RLS (report_templates): Non-owner cannot update another user's template",
      Boolean(templateId) && (!peerTemplateUpdate.ok || (Array.isArray(peerTemplateUpdate.data) && peerTemplateUpdate.data.length === 0)),
      `status=${peerTemplateUpdate.status} updated=${Array.isArray(peerTemplateUpdate.data) ? peerTemplateUpdate.data.length : "err"}`,
    );

    const peerTemplateDelete = templateId
      ? await apiFetch(`/rest/v1/report_templates?id=eq.${templateId}`, {
          method: "DELETE",
          key: ANON_KEY,
          jwt: member.jwt,
          headers: { Prefer: "return=representation" },
        })
      : { ok: false, data: [] };
    record(
      "RLS (report_templates): Non-owner cannot delete another user's template",
      Boolean(templateId) && (!peerTemplateDelete.ok || (Array.isArray(peerTemplateDelete.data) && peerTemplateDelete.data.length === 0)),
      `status=${peerTemplateDelete.status} deleted=${Array.isArray(peerTemplateDelete.data) ? peerTemplateDelete.data.length : "err"}`,
    );

    const ownerTemplateUpdate = templateId
      ? await apiFetch(`/rest/v1/report_templates?id=eq.${templateId}`, {
          method: "PATCH",
          key: ANON_KEY,
          jwt: admin.jwt,
          headers: { Prefer: "return=representation" },
          body: { name: `RLS Owner Report Updated ${stamp}`, is_pinned: true },
        })
      : { ok: false, data: [] };
    record(
      "RLS (report_templates): Owner can update own template",
      Boolean(templateId) && ownerTemplateUpdate.ok && Array.isArray(ownerTemplateUpdate.data) && ownerTemplateUpdate.data[0]?.is_pinned === true,
      `status=${ownerTemplateUpdate.status}`,
    );

    const ownerTemplateDelete = templateId
      ? await apiFetch(`/rest/v1/report_templates?id=eq.${templateId}`, {
          method: "DELETE",
          key: ANON_KEY,
          jwt: admin.jwt,
          headers: { Prefer: "return=representation" },
        })
      : { ok: false, data: [] };
    record(
      "RLS (report_templates): Owner can delete own template",
      Boolean(templateId) && ownerTemplateDelete.ok && Array.isArray(ownerTemplateDelete.data) && ownerTemplateDelete.data.length === 1,
      `status=${ownerTemplateDelete.status} deleted=${Array.isArray(ownerTemplateDelete.data) ? ownerTemplateDelete.data.length : "err"}`,
    );

    // Atomic 50-template quota under concurrent inserts
    const quotaSeedRows = Array.from({ length: 48 }, (_, index) => ({
      user_id: outsider.id,
      name: `Quota Seed ${index + 1} (${stamp})`,
      dataset: "EXPENSE_REPORTS",
      schema_version: 1,
      spec_json: sampleSpec,
    }));
    const quotaSeedRes = await apiFetch("/rest/v1/report_templates", {
      method: "POST",
      key: ANON_KEY,
      jwt: outsider.jwt,
      body: quotaSeedRows,
    });
    const concurrentInserts = quotaSeedRes.ok
      ? await Promise.all(
          Array.from({ length: 5 }, (_, index) =>
            apiFetch("/rest/v1/report_templates", {
              method: "POST",
              key: ANON_KEY,
              jwt: outsider.jwt,
              headers: { Prefer: "return=representation" },
              body: {
                user_id: outsider.id,
                name: `Concurrent Quota ${index + 1} (${stamp})`,
                dataset: "EXPENSE_REPORTS",
                schema_version: 1,
                spec_json: sampleSpec,
              },
            }),
          ),
        )
      : [];
    const concurrentSucceeded = concurrentInserts.filter((r) => r.ok && r.status === 201).length;
    const concurrentP0001 = concurrentInserts.filter((r) => !r.ok && r.data?.code === "P0001").length;
    const quotaFinalCountRes = await apiFetch(`/rest/v1/report_templates?user_id=eq.${outsider.id}&select=id`, {
      key: ANON_KEY,
      jwt: outsider.jwt,
    });
    const quotaFinalCount = Array.isArray(quotaFinalCountRes.data) ? quotaFinalCountRes.data.length : -1;
    record(
      "DB TRIGGER (report_templates): Atomic 50-template quota enforced under concurrent inserts (P0001)",
      quotaSeedRes.ok && concurrentSucceeded === 2 && concurrentP0001 === 3 && quotaFinalCount === 50,
      `seedOk=${quotaSeedRes.ok} succeeded=${concurrentSucceeded} p0001=${concurrentP0001} finalCount=${quotaFinalCount}`,
    );

    // 11. SECURITY INVOKER run_expense_report_query RPC: RLS isolation, 0..3 groupBy, multi-currency partitioning, 3-state lock enum, KPIs
    const eurGrpRes = await apiFetch("/rest/v1/groups", {
      method: "POST",
      key: SERVICE_KEY,
      headers: { Prefer: "return=representation" },
      body: {
        name: `[RLS-TEST] EUR Group ${stamp}`,
        slug: `rls-test-eur-${stamp}`,
        group_type: "TRIP",
        base_currency: "EUR",
        created_by: admin.id,
      },
    });
    if (!eurGrpRes.ok) throw new Error(`Failed to create EUR test group: ${JSON.stringify(eurGrpRes.data)}`);
    eurGroupId = eurGrpRes.data[0].id;

    await apiFetch("/rest/v1/group_members", {
      method: "POST",
      key: SERVICE_KEY,
      body: [
        { group_id: eurGroupId, user_id: admin.id, role: "ADMIN", status: "ACTIVE" },
        { group_id: eurGroupId, user_id: member.id, role: "MEMBER", status: "ACTIVE" },
      ],
    });

    const reportCycle = "2026-11";
    const reportSeedSpecs = [
      {
        group_id: groupId,
        paid_by: admin.id,
        description: "Trader Joe's Weekly",
        category: "Groceries",
        amount_cents: 6000,
        currency: "USD",
        expense_date: "2026-11-10T12:00:00Z",
        split_method: "EQUAL",
        is_locked: true,
      },
      {
        group_id: groupId,
        paid_by: member.id,
        description: "Whole Foods Produce",
        category: "Groceries",
        amount_cents: 4000,
        currency: "USD",
        expense_date: "2026-11-12T12:00:00Z",
        split_method: "EQUAL",
        is_locked: false,
      },
      {
        group_id: groupId,
        paid_by: admin.id,
        description: "ConEd Electric 100%",
        category: "Utilities",
        amount_cents: 5000,
        currency: "USD",
        expense_date: "2026-11-15T12:00:00Z",
        split_method: "EXACT",
        is_locked: true,
      },
      {
        group_id: eurGroupId,
        paid_by: member.id,
        description: "Carrefour Paris",
        category: "Groceries",
        amount_cents: 8000,
        currency: "EUR",
        expense_date: "2026-11-18T12:00:00Z",
        split_method: "SHARES",
        is_locked: false,
      },
    ];

    const reportSeedExpensesRes = await apiFetch("/rest/v1/expenses", {
      method: "POST",
      key: SERVICE_KEY,
      headers: { Prefer: "return=representation" },
      body: reportSeedSpecs.map((spec) => ({
        group_id: spec.group_id,
        paid_by: spec.paid_by,
        created_by: spec.paid_by,
        description: spec.description,
        category: spec.category,
        amount_cents: spec.amount_cents,
        currency: spec.currency,
        expense_date: spec.expense_date,
        split_method: spec.split_method,
        is_locked: spec.is_locked,
        split_breakdown: [
          { user_id: admin.id, share_cents: Math.floor(spec.amount_cents / 2) },
          { user_id: member.id, share_cents: spec.amount_cents - Math.floor(spec.amount_cents / 2) },
        ],
      })),
    });
    if (!reportSeedExpensesRes.ok || !Array.isArray(reportSeedExpensesRes.data) || reportSeedExpensesRes.data.length !== 4) {
      throw new Error(`Failed to seed report expenses: ${JSON.stringify(reportSeedExpensesRes.data)}`);
    }

    const reportProjectionRes = await apiFetch("/rest/v1/expense_reports", {
      method: "POST",
      key: SERVICE_KEY,
      headers: { Prefer: "resolution=merge-duplicates" },
      body: reportSeedExpensesRes.data.map((exp, idx) => ({
        expense_id: exp.id,
        group_id: reportSeedSpecs[idx].group_id,
        cycle_slug: reportCycle,
        expense_date: reportSeedSpecs[idx].expense_date,
        description: reportSeedSpecs[idx].description,
        category: reportSeedSpecs[idx].category,
        paid_by: reportSeedSpecs[idx].paid_by,
        amount_cents: reportSeedSpecs[idx].amount_cents,
        currency: reportSeedSpecs[idx].currency,
        split_method: reportSeedSpecs[idx].split_method,
        is_locked: reportSeedSpecs[idx].is_locked,
      })),
    });
    if (!reportProjectionRes.ok) {
      throw new Error(`Failed to seed expense_reports: ${JSON.stringify(reportProjectionRes.data)}`);
    }

    // 11a. Outsider JWT receives zero rows even when explicitly passing target group IDs
    const outsiderReportRes = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: outsider.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_group_by: [],
      },
    });
    record(
      "RLS (run_expense_report_query): Outsider JWT receives 0 rows and 0 KPIs for foreign groups",
      outsiderReportRes.ok &&
        outsiderReportRes.data?.total_count === 0 &&
        Array.isArray(outsiderReportRes.data?.rows) &&
        outsiderReportRes.data.rows.length === 0 &&
        Array.isArray(outsiderReportRes.data?.summary) &&
        outsiderReportRes.data.summary.length === 0,
      `status=${outsiderReportRes.status} total=${outsiderReportRes.data?.total_count}`,
    );

    // 11b. Member JWT itemized (0-dim groupBy) + KPI accuracy (TOTAL_SPEND, TOP_SPENDER, LOCK_COVERAGE)
    const memberItemizedRes = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_group_by: [],
        p_kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
      },
    });
    const itemizedSummary = Array.isArray(memberItemizedRes.data?.summary) ? memberItemizedRes.data.summary : [];
    const totalUsd = itemizedSummary.find((k) => k.kpi_key === "TOTAL_SPEND" && k.currency === "USD");
    const totalEur = itemizedSummary.find((k) => k.kpi_key === "TOTAL_SPEND" && k.currency === "EUR");
    const topUsd = itemizedSummary.find((k) => k.kpi_key === "TOP_SPENDER" && k.currency === "USD");
    const topEur = itemizedSummary.find((k) => k.kpi_key === "TOP_SPENDER" && k.currency === "EUR");
    const lockKpi = itemizedSummary.find((k) => k.kpi_key === "LOCK_COVERAGE");
    record(
      "RPC (run_expense_report_query): Itemized (0-dim) returns 4 rows and accurate multi-currency KPIs",
      memberItemizedRes.ok &&
        memberItemizedRes.data?.total_count === 4 &&
        memberItemizedRes.data?.rows?.length === 4 &&
        Boolean(memberItemizedRes.data?.last_synced_at) &&
        totalUsd?.amount_cents === 15000 &&
        totalUsd?.count === 3 &&
        totalEur?.amount_cents === 8000 &&
        totalEur?.count === 1 &&
        topUsd?.entity_id === admin.id &&
        topUsd?.amount_cents === 11000 &&
        topEur?.entity_id === member.id &&
        topEur?.amount_cents === 8000 &&
        lockKpi?.locked_count === 2 &&
        lockKpi?.total_count === 4 &&
        Number(lockKpi?.percentage) === 50,
      `status=${memberItemizedRes.status} total=${memberItemizedRes.data?.total_count} usd=${totalUsd?.amount_cents} eur=${totalEur?.amount_cents} lockPct=${lockKpi?.percentage}`,
    );

    // 11c. 1-dim groupBy (category) verifies USD/EUR currency partitioning & 3-state lock enum (ALL_LOCKED/PARTIAL/OPEN)
    const grouped1Res = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_group_by: ["category"],
        p_sort_field: "SUM_AMOUNT",
        p_sort_direction: "DESC",
      },
    });
    const g1Rows = Array.isArray(grouped1Res.data?.rows) ? grouped1Res.data.rows : [];
    const g1GrocUsd = g1Rows.find((r) => r.category === "Groceries" && r.currency === "USD");
    const g1GrocEur = g1Rows.find((r) => r.category === "Groceries" && r.currency === "EUR");
    const g1UtilUsd = g1Rows.find((r) => r.category === "Utilities" && r.currency === "USD");
    record(
      "RPC (run_expense_report_query): 1-dim groupBy partitions USD/EUR separately and computes ALL_LOCKED/PARTIAL/OPEN",
      grouped1Res.ok &&
        grouped1Res.data?.total_count === 3 &&
        g1GrocUsd?.sum_amount_cents === 10000 &&
        g1GrocUsd?.lock_state === "PARTIAL" &&
        g1GrocEur?.sum_amount_cents === 8000 &&
        g1GrocEur?.lock_state === "OPEN" &&
        g1UtilUsd?.sum_amount_cents === 5000 &&
        g1UtilUsd?.lock_state === "ALL_LOCKED",
      `status=${grouped1Res.status} buckets=${g1Rows.length} states=${g1Rows.map((r) => `${r.category}:${r.currency}:${r.lock_state}`).join(",")}`,
    );

    // 11d. 2-dim and 3-dim groupBy
    const grouped2Res = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_group_by: ["category", "paid_by"],
      },
    });
    const grouped3Res = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_group_by: ["group_id", "category", "split_method"],
      },
    });
    record(
      "RPC (run_expense_report_query): 2-dim and 3-dim groupBy return accurate multi-dimensional buckets",
      grouped2Res.ok &&
        grouped2Res.data?.total_count === 4 &&
        grouped3Res.ok &&
        grouped3Res.data?.total_count === 3 &&
        grouped3Res.data.rows.every((r) => Boolean(r.group_id) && Boolean(r.category) && Boolean(r.split_method) && Boolean(r.currency)),
      `dim2Total=${grouped2Res.data?.total_count} dim3Total=${grouped3Res.data?.total_count}`,
    );

    // 11e. Multi-value p_split_methods filtering and deterministic lock_state ordinal sort
    const splitFilterRes = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_split_methods: ["EQUAL", "EXACT"],
        p_group_by: [],
      },
    });
    const lockSortAscRes = await apiFetch("/rest/v1/rpc/run_expense_report_query", {
      method: "POST",
      key: ANON_KEY,
      jwt: member.jwt,
      body: {
        p_group_ids: [groupId, eurGroupId],
        p_cycle_slugs: [reportCycle],
        p_group_by: ["category"],
        p_sort_field: "is_locked",
        p_sort_direction: "ASC",
      },
    });
    const lockOrderAsc = Array.isArray(lockSortAscRes.data?.rows)
      ? lockSortAscRes.data.rows.map((r) => r.lock_state).join(",")
      : "";
    record(
      "RPC (run_expense_report_query): p_split_methods array filter and deterministic is_locked ordinal sort",
      splitFilterRes.ok &&
        splitFilterRes.data?.total_count === 3 &&
        lockSortAscRes.ok &&
        lockOrderAsc === "OPEN,PARTIAL,ALL_LOCKED",
      `splitTotal=${splitFilterRes.data?.total_count} lockOrderAsc=${lockOrderAsc}`,
    );

    const failed = results.filter((r) => !r.pass);
    console.log(`\nRLS Integration Summary: ${results.length - failed.length}/${results.length} passed`);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    for (const uid of createdUsers) {
      await apiFetch(`/rest/v1/report_templates?user_id=eq.${uid}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    if (handleId) {
      await apiFetch(`/rest/v1/settlement_handles?id=eq.${handleId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    if (expenseId) {
      await apiFetch(`/rest/v1/expense_revisions?expense_id=eq.${expenseId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
    }
    for (const targetGroupId of [eurGroupId, groupId].filter(Boolean)) {
      await apiFetch(`/rest/v1/expense_reports?group_id=eq.${targetGroupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/notifications?group_id=eq.${targetGroupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/settlements?group_id=eq.${targetGroupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/expenses?group_id=eq.${targetGroupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/group_members?group_id=eq.${targetGroupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
      await apiFetch(`/rest/v1/groups?id=eq.${targetGroupId}`, { method: "DELETE", key: SERVICE_KEY }).catch(() => {});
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
