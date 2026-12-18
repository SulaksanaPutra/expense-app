import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

function loadEnvLocal(): void {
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

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const HAS_SUPABASE_ENV = Boolean(SUPABASE_URL && ANON_KEY && SERVICE_KEY);
const SHOULD_RUN_REAL_DB =
  process.env.API_TEST_USE_REAL_DB === "true" ||
  (process.env.API_TEST_USE_REAL_DB !== "false" && HAS_SUPABASE_ENV);
if (process.env.API_TEST_USE_REAL_DB === "true" && !HAS_SUPABASE_ENV) {
  throw new Error(
    "API_TEST_USE_REAL_DB=true requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
  );
}

interface ApiFetchOptions {
  method?: string;
  key: string;
  jwt?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

interface ApiFetchResult<T = unknown> {
  status: number;
  ok: boolean;
  data: T;
}

interface TempUser {
  id: string;
  email: string;
  jwt: string;
}

async function apiFetch<T = unknown>(
  urlPath: string,
  { method = "GET", key, jwt, body, headers = {} }: ApiFetchOptions,
): Promise<ApiFetchResult<T>> {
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
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, data: json as T };
}

async function createTempUser(label: string, stamp: number): Promise<TempUser> {
  const email = `rls-test-${label}-${stamp}@ledgersplit.test`;
  const password = `RlsTest!${stamp}`;
  const created = await apiFetch<{ id?: string }>("/auth/v1/admin/users", {
    method: "POST",
    key: SERVICE_KEY!,
    body: {
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: `RLS ${label}` },
    },
  });
  if (!created.ok || !created.data?.id) {
    throw new Error(
      `Failed to create ${label} user: ${JSON.stringify(created.data)}`,
    );
  }
  const userId = created.data.id;

  await apiFetch("/rest/v1/users", {
    method: "POST",
    key: SERVICE_KEY!,
    headers: { Prefer: "resolution=merge-duplicates" },
    body: { id: userId, email, full_name: `RLS ${label}` },
  });

  const tok = await apiFetch<{ access_token?: string }>(
    "/auth/v1/token?grant_type=password",
    {
      method: "POST",
      key: ANON_KEY!,
      body: { email, password },
    },
  );
  if (!tok.ok || !tok.data?.access_token) {
    throw new Error(`Failed to sign in ${label}: ${JSON.stringify(tok.data)}`);
  }

  return { id: userId, email, jwt: tok.data.access_token };
}

describe.skipIf(!SHOULD_RUN_REAL_DB)(
  "Postgres RLS & Constraint Integration Tests",
  () => {
    const stamp = Date.now();
    const createdUsers: string[] = [];
    const createdGuestIds: string[] = [];

    let admin: TempUser;
    let member: TempUser;
    let outsider: TempUser;
    let groupId: string;
    let eurGroupId: string | null = null;
    let expenseId: string;
    let handleId: string | null = null;

    beforeAll(async () => {
      admin = await createTempUser("admin", stamp);
      createdUsers.push(admin.id);
      member = await createTempUser("member", stamp);
      createdUsers.push(member.id);
      outsider = await createTempUser("outsider", stamp);
      createdUsers.push(outsider.id);

      const grpRes = await apiFetch<Array<{ id: string }>>("/rest/v1/groups", {
        method: "POST",
        key: SERVICE_KEY!,
        headers: { Prefer: "return=representation" },
        body: {
          name: `[RLS-TEST] Isolation Group ${stamp}`,
          slug: `rls-test-${stamp}`,
          group_type: "RESIDENTIAL",
          base_currency: "USD",
          created_by: admin.id,
        },
      });
      if (!grpRes.ok || !grpRes.data?.[0]?.id) {
        throw new Error(
          `Failed to create test group: ${JSON.stringify(grpRes.data)}`,
        );
      }
      groupId = grpRes.data[0].id;

      await apiFetch("/rest/v1/group_members", {
        method: "POST",
        key: SERVICE_KEY!,
        body: [
          {
            group_id: groupId,
            user_id: admin.id,
            role: "ADMIN",
            status: "ACTIVE",
          },
          {
            group_id: groupId,
            user_id: member.id,
            role: "MEMBER",
            status: "ACTIVE",
          },
        ],
      });

      const expSeed = await apiFetch<Array<{ id: string }>>(
        "/rest/v1/expenses",
        {
          method: "POST",
          key: SERVICE_KEY!,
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
        },
      );
      if (!expSeed.ok || !expSeed.data?.[0]?.id) {
        throw new Error(
          `Failed to seed expense: ${JSON.stringify(expSeed.data)}`,
        );
      }
      expenseId = expSeed.data[0].id;
    }, 30_000);

    afterAll(async () => {
      for (const uid of createdUsers) {
        await apiFetch(`/rest/v1/report_templates?user_id=eq.${uid}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
      }
      if (handleId) {
        await apiFetch(`/rest/v1/settlement_handles?id=eq.${handleId}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
      }
      if (expenseId) {
        await apiFetch(
          `/rest/v1/expense_revisions?expense_id=eq.${expenseId}`,
          {
            method: "DELETE",
            key: SERVICE_KEY!,
          },
        ).catch(() => {});
      }
      for (const targetGroupId of [eurGroupId, groupId].filter(Boolean)) {
        await apiFetch(
          `/rest/v1/expense_reports?group_id=eq.${targetGroupId}`,
          {
            method: "DELETE",
            key: SERVICE_KEY!,
          },
        ).catch(() => {});
        await apiFetch(`/rest/v1/notifications?group_id=eq.${targetGroupId}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
        await apiFetch(`/rest/v1/settlements?group_id=eq.${targetGroupId}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
        await apiFetch(`/rest/v1/expenses?group_id=eq.${targetGroupId}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
        await apiFetch(`/rest/v1/group_members?group_id=eq.${targetGroupId}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
        await apiFetch(`/rest/v1/groups?id=eq.${targetGroupId}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
      }
      for (const gid of createdGuestIds) {
        await apiFetch(`/rest/v1/users?id=eq.${gid}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
      }
      for (const uid of createdUsers) {
        await apiFetch(`/auth/v1/admin/users/${uid}`, {
          method: "DELETE",
          key: SERVICE_KEY!,
        }).catch(() => {});
      }
    }, 30_000);

    it("prevents outsider from reading another user's group", async () => {
      const res = await apiFetch<unknown[]>(
        `/rest/v1/groups?id=eq.${groupId}`,
        {
          key: ANON_KEY!,
          jwt: outsider.jwt,
        },
      );
      expect(res.ok).toBe(true);
      expect(res.data).toEqual([]);
    });

    it("blocks outsider from inserting expense into foreign group", async () => {
      const res = await apiFetch<{ code?: string }>("/rest/v1/expenses", {
        method: "POST",
        key: ANON_KEY!,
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
      expect(res.ok).toBe(false);
      expect(
        res.data?.code === "42501" ||
          res.data?.code === "P0001" ||
          res.status === 401 ||
          res.status === 403,
      ).toBe(true);
    });

    it("allows active group member to read group expenses", async () => {
      const res = await apiFetch<unknown[]>(
        `/rest/v1/expenses?group_id=eq.${groupId}`,
        {
          key: ANON_KEY!,
          jwt: member.jwt,
        },
      );
      expect(res.ok).toBe(true);
      expect(res.data).toHaveLength(1);
    });

    it("blocks non-admin debtor from unilaterally recording CONFIRMED settlement", async () => {
      const res = await apiFetch<{ code?: string }>("/rest/v1/settlements", {
        method: "POST",
        key: ANON_KEY!,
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
      expect(res.ok).toBe(false);
      expect(
        res.data?.code === "42501" || res.status === 401 || res.status === 403,
      ).toBe(true);
    });

    it("allows creditor / admin to record settlement", async () => {
      const res = await apiFetch("/rest/v1/settlements", {
        method: "POST",
        key: ANON_KEY!,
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
      expect(res.ok).toBe(true);
      expect(res.status).toBe(201);
    });

    it("rejects off-origin notification href via DB CHECK constraint", async () => {
      const res = await apiFetch<{ code?: string }>("/rest/v1/notifications", {
        method: "POST",
        key: ANON_KEY!,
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
      expect(res.ok).toBe(false);
      expect(res.data?.code === "23514" || res.data?.code === "42501").toBe(
        true,
      );
    });

    it("prevents authenticated user from reading or tampering with api_rate_limits", async () => {
      const res = await apiFetch<unknown[]>("/rest/v1/api_rate_limits", {
        key: ANON_KEY!,
        jwt: member.jwt,
      });
      const isolated =
        res.status === 404 ||
        res.status === 401 ||
        res.status === 403 ||
        (res.ok && Array.isArray(res.data) && res.data.length === 0);
      expect(isolated).toBe(true);
    });

    describe("guest_members RLS", () => {
      let guestId: string | undefined;

      beforeAll(async () => {
        const guestCreate = await apiFetch<
          Array<{ user_id?: string }> | { user_id?: string }
        >("/rest/v1/rpc/create_group_guest_member", {
          method: "POST",
          key: ANON_KEY!,
          jwt: admin.jwt,
          body: { p_group_id: groupId, p_name: `RLS Guest ${stamp}` },
        });
        guestId = Array.isArray(guestCreate.data)
          ? guestCreate.data[0]?.user_id
          : guestCreate.data?.user_id;
        if (guestId) createdGuestIds.push(guestId);
      });

      it("prevents non-member from reading guest user row", async () => {
        expect(guestId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/users?id=eq.${guestId}`,
          {
            key: ANON_KEY!,
            jwt: outsider.jwt,
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toEqual([]);
      });

      it("blocks non-member from creating guest member via RPC", async () => {
        const res = await apiFetch("/rest/v1/rpc/create_group_guest_member", {
          method: "POST",
          key: ANON_KEY!,
          jwt: outsider.jwt,
          body: { p_group_id: groupId, p_name: "Unauthorized Guest" },
        });
        expect(res.ok).toBe(false);
      });

      it("prevents non-member from deleting guest membership", async () => {
        expect(guestId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/group_members?group_id=eq.${groupId}&user_id=eq.${guestId}`,
          {
            method: "DELETE",
            key: ANON_KEY!,
            jwt: outsider.jwt,
            headers: { Prefer: "return=representation" },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });
    });

    describe("expense_revisions RLS", () => {
      beforeAll(async () => {
        await apiFetch("/rest/v1/expense_revisions", {
          method: "POST",
          key: SERVICE_KEY!,
          body: {
            expense_id: expenseId,
            updated_by: admin.id,
            old_snapshot: { amount_cents: 9000 },
            new_snapshot: { amount_cents: 10000 },
          },
        });
      });

      it("prevents non-member from reading expense revisions", async () => {
        const res = await apiFetch<unknown[]>(
          `/rest/v1/expense_revisions?expense_id=eq.${expenseId}`,
          {
            key: ANON_KEY!,
            jwt: outsider.jwt,
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toEqual([]);
      });

      it("blocks non-member from inserting expense revision", async () => {
        const res = await apiFetch<{ code?: string }>(
          "/rest/v1/expense_revisions",
          {
            method: "POST",
            key: ANON_KEY!,
            jwt: outsider.jwt,
            body: {
              expense_id: expenseId,
              updated_by: outsider.id,
              old_snapshot: {},
              new_snapshot: { tampered: true },
            },
          },
        );
        expect(res.ok).toBe(false);
        expect(
          res.data?.code === "42501" ||
            res.status === 401 ||
            res.status === 403,
        ).toBe(true);
      });
    });

    describe("settlement_handles RLS", () => {
      beforeAll(async () => {
        const handleSeed = await apiFetch<Array<{ id: string }>>(
          "/rest/v1/settlement_handles",
          {
            method: "POST",
            key: SERVICE_KEY!,
            headers: { Prefer: "return=representation" },
            body: {
              user_id: admin.id,
              provider: "VENMO",
              handle: `@rls-admin-${stamp}`,
              is_default: true,
            },
          },
        );
        if (!handleSeed.ok || !handleSeed.data?.[0]?.id) {
          throw new Error(
            `Failed to seed settlement handle: ${JSON.stringify(handleSeed.data)}`,
          );
        }
        handleId = handleSeed.data[0].id;
      });

      it("prevents outsider without shared group from reading handle", async () => {
        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlement_handles?id=eq.${handleId}`,
          {
            key: ANON_KEY!,
            jwt: outsider.jwt,
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toEqual([]);
      });

      it("prevents non-owner group peer from updating another user's handle", async () => {
        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlement_handles?id=eq.${handleId}`,
          {
            method: "PATCH",
            key: ANON_KEY!,
            jwt: member.jwt,
            headers: { Prefer: "return=representation" },
            body: { handle: "@hijacked-handle" },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });

      it("prevents non-owner from deleting another user's handle", async () => {
        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlement_handles?id=eq.${handleId}`,
          {
            method: "DELETE",
            key: ANON_KEY!,
            jwt: member.jwt,
            headers: { Prefer: "return=representation" },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });
    });

    describe("PENDING_CONFIRMATION settlements RLS", () => {
      let pendingId: string | undefined;
      let pendingDismissId: string | undefined;

      it("allows debtor to log PENDING_CONFIRMATION settlement", async () => {
        const res = await apiFetch<Array<{ id: string }>>(
          "/rest/v1/settlements",
          {
            method: "POST",
            key: ANON_KEY!,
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
          },
        );
        pendingId = res.ok ? res.data?.[0]?.id : undefined;
        expect(res.ok).toBe(true);
        expect(res.status).toBe(201);
        expect(pendingId).toBeTruthy();
      });

      it("prevents outsider from reading pending settlement", async () => {
        expect(pendingId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlements?id=eq.${pendingId}`,
          {
            key: ANON_KEY!,
            jwt: outsider.jwt,
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toEqual([]);
      });

      it("blocks debtor from confirming own pending settlement", async () => {
        expect(pendingId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlements?id=eq.${pendingId}`,
          {
            method: "PATCH",
            key: ANON_KEY!,
            jwt: member.jwt,
            headers: { Prefer: "return=representation" },
            body: { status: "CONFIRMED", confirmed_by: member.id },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });

      it("allows creditor/admin to confirm pending settlement", async () => {
        expect(pendingId).toBeTruthy();
        const res = await apiFetch<Array<{ status: string }>>(
          `/rest/v1/settlements?id=eq.${pendingId}`,
          {
            method: "PATCH",
            key: ANON_KEY!,
            jwt: admin.jwt,
            headers: { Prefer: "return=representation" },
            body: { status: "CONFIRMED", confirmed_by: admin.id },
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data?.[0]?.status).toBe("CONFIRMED");
      });

      it("prevents outsider from deleting/rejecting pending settlement", async () => {
        const seedRes = await apiFetch<Array<{ id: string }>>(
          "/rest/v1/settlements",
          {
            method: "POST",
            key: ANON_KEY!,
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
          },
        );
        pendingDismissId = seedRes.ok ? seedRes.data?.[0]?.id : undefined;
        expect(pendingDismissId).toBeTruthy();

        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlements?id=eq.${pendingDismissId}`,
          {
            method: "DELETE",
            key: ANON_KEY!,
            jwt: outsider.jwt,
            headers: { Prefer: "return=representation" },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });

      it("allows debtor to cancel own PENDING_CONFIRMATION settlement", async () => {
        expect(pendingDismissId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/settlements?id=eq.${pendingDismissId}`,
          {
            method: "DELETE",
            key: ANON_KEY!,
            jwt: member.jwt,
            headers: { Prefer: "return=representation" },
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toHaveLength(1);
      });
    });

    describe("report_templates RLS & 50-template quota", () => {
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
      let templateId: string | undefined;

      it("allows owner to create personal report template", async () => {
        const res = await apiFetch<Array<{ id: string }>>(
          "/rest/v1/report_templates",
          {
            method: "POST",
            key: ANON_KEY!,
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
          },
        );
        templateId = res.ok ? res.data?.[0]?.id : undefined;
        expect(res.ok).toBe(true);
        expect(res.status).toBe(201);
        expect(templateId).toBeTruthy();
      });

      it("prevents non-owner group peer from reading another user's template", async () => {
        expect(templateId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/report_templates?id=eq.${templateId}`,
          {
            key: ANON_KEY!,
            jwt: member.jwt,
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toEqual([]);
      });

      it("blocks non-owner from inserting template for another user", async () => {
        const res = await apiFetch<{ code?: string }>(
          "/rest/v1/report_templates",
          {
            method: "POST",
            key: ANON_KEY!,
            jwt: member.jwt,
            body: {
              user_id: admin.id,
              name: "Forged Template",
              dataset: "EXPENSE_REPORTS",
              schema_version: 1,
              spec_json: sampleSpec,
            },
          },
        );
        expect(res.ok).toBe(false);
        expect(
          res.data?.code === "42501" ||
            res.status === 401 ||
            res.status === 403,
        ).toBe(true);
      });

      it("prevents non-owner from updating another user's template", async () => {
        expect(templateId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/report_templates?id=eq.${templateId}`,
          {
            method: "PATCH",
            key: ANON_KEY!,
            jwt: member.jwt,
            headers: { Prefer: "return=representation" },
            body: { name: "Hijacked Report" },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });

      it("prevents non-owner from deleting another user's template", async () => {
        expect(templateId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/report_templates?id=eq.${templateId}`,
          {
            method: "DELETE",
            key: ANON_KEY!,
            jwt: member.jwt,
            headers: { Prefer: "return=representation" },
          },
        );
        expect(
          !res.ok || (Array.isArray(res.data) && res.data.length === 0),
        ).toBe(true);
      });

      it("allows owner to update own template", async () => {
        expect(templateId).toBeTruthy();
        const res = await apiFetch<Array<{ is_pinned?: boolean }>>(
          `/rest/v1/report_templates?id=eq.${templateId}`,
          {
            method: "PATCH",
            key: ANON_KEY!,
            jwt: admin.jwt,
            headers: { Prefer: "return=representation" },
            body: {
              name: `RLS Owner Report Updated ${stamp}`,
              is_pinned: true,
            },
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data?.[0]?.is_pinned).toBe(true);
      });

      it("allows owner to delete own template", async () => {
        expect(templateId).toBeTruthy();
        const res = await apiFetch<unknown[]>(
          `/rest/v1/report_templates?id=eq.${templateId}`,
          {
            method: "DELETE",
            key: ANON_KEY!,
            jwt: admin.jwt,
            headers: { Prefer: "return=representation" },
          },
        );
        expect(res.ok).toBe(true);
        expect(res.data).toHaveLength(1);
      });

      it("enforces atomic 50-template quota under concurrent inserts (P0001)", async () => {
        const quotaSeedRows = Array.from({ length: 48 }, (_, index) => ({
          user_id: outsider.id,
          name: `Quota Seed ${index + 1} (${stamp})`,
          dataset: "EXPENSE_REPORTS",
          schema_version: 1,
          spec_json: sampleSpec,
        }));
        const quotaSeedRes = await apiFetch("/rest/v1/report_templates", {
          method: "POST",
          key: ANON_KEY!,
          jwt: outsider.jwt,
          body: quotaSeedRows,
        });
        expect(quotaSeedRes.ok).toBe(true);

        const concurrentInserts = await Promise.all(
          Array.from({ length: 5 }, (_, index) =>
            apiFetch<{ code?: string }>("/rest/v1/report_templates", {
              method: "POST",
              key: ANON_KEY!,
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
        );
        const concurrentSucceeded = concurrentInserts.filter(
          (r) => r.ok && r.status === 201,
        ).length;
        const concurrentP0001 = concurrentInserts.filter(
          (r) => !r.ok && r.data?.code === "P0001",
        ).length;
        const quotaFinalCountRes = await apiFetch<unknown[]>(
          `/rest/v1/report_templates?user_id=eq.${outsider.id}&select=id`,
          {
            key: ANON_KEY!,
            jwt: outsider.jwt,
          },
        );

        expect(concurrentSucceeded).toBe(2);
        expect(concurrentP0001).toBe(3);
        expect(quotaFinalCountRes.data).toHaveLength(50);
      }, 30_000);
    });

    describe("run_expense_report_query RPC", () => {
      const reportCycle = "2026-11";

      beforeAll(async () => {
        const eurGrpRes = await apiFetch<Array<{ id: string }>>(
          "/rest/v1/groups",
          {
            method: "POST",
            key: SERVICE_KEY!,
            headers: { Prefer: "return=representation" },
            body: {
              name: `[RLS-TEST] EUR Group ${stamp}`,
              slug: `rls-test-eur-${stamp}`,
              group_type: "TRIP",
              base_currency: "EUR",
              created_by: admin.id,
            },
          },
        );
        if (!eurGrpRes.ok || !eurGrpRes.data?.[0]?.id) {
          throw new Error(
            `Failed to create EUR test group: ${JSON.stringify(eurGrpRes.data)}`,
          );
        }
        eurGroupId = eurGrpRes.data[0].id;

        await apiFetch("/rest/v1/group_members", {
          method: "POST",
          key: SERVICE_KEY!,
          body: [
            {
              group_id: eurGroupId,
              user_id: admin.id,
              role: "ADMIN",
              status: "ACTIVE",
            },
            {
              group_id: eurGroupId,
              user_id: member.id,
              role: "MEMBER",
              status: "ACTIVE",
            },
          ],
        });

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

        const reportSeedExpensesRes = await apiFetch<Array<{ id: string }>>(
          "/rest/v1/expenses",
          {
            method: "POST",
            key: SERVICE_KEY!,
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
                {
                  user_id: admin.id,
                  share_cents: Math.floor(spec.amount_cents / 2),
                },
                {
                  user_id: member.id,
                  share_cents:
                    spec.amount_cents - Math.floor(spec.amount_cents / 2),
                },
              ],
            })),
          },
        );
        if (
          !reportSeedExpensesRes.ok ||
          !Array.isArray(reportSeedExpensesRes.data) ||
          reportSeedExpensesRes.data.length !== 4
        ) {
          throw new Error(
            `Failed to seed report expenses: ${JSON.stringify(reportSeedExpensesRes.data)}`,
          );
        }

        const reportProjectionRes = await apiFetch("/rest/v1/expense_reports", {
          method: "POST",
          key: SERVICE_KEY!,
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
          throw new Error(
            `Failed to seed expense_reports: ${JSON.stringify(reportProjectionRes.data)}`,
          );
        }
      }, 30_000);

      it("returns 0 rows and 0 KPIs for outsider JWT on foreign groups", async () => {
        const res = await apiFetch<{
          total_count: number;
          rows: unknown[];
          summary: unknown[];
        }>("/rest/v1/rpc/run_expense_report_query", {
          method: "POST",
          key: ANON_KEY!,
          jwt: outsider.jwt,
          body: {
            p_group_ids: [groupId, eurGroupId],
            p_cycle_slugs: [reportCycle],
            p_group_by: [],
          },
        });
        expect(res.ok).toBe(true);
        expect(res.data?.total_count).toBe(0);
        expect(res.data?.rows).toEqual([]);
        expect(res.data?.summary).toEqual([]);
      });

      it("returns 4 itemized rows and accurate multi-currency KPIs for member JWT", async () => {
        const res = await apiFetch<{
          total_count: number;
          rows: unknown[];
          last_synced_at?: string;
          summary: Array<{
            kpi_key: string;
            currency?: string;
            amount_cents?: number;
            count?: number;
            entity_id?: string;
            locked_count?: number;
            total_count?: number;
            percentage?: number | string;
          }>;
        }>("/rest/v1/rpc/run_expense_report_query", {
          method: "POST",
          key: ANON_KEY!,
          jwt: member.jwt,
          body: {
            p_group_ids: [groupId, eurGroupId],
            p_cycle_slugs: [reportCycle],
            p_group_by: [],
            p_kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
          },
        });
        expect(res.ok).toBe(true);
        expect(res.data?.total_count).toBe(4);
        expect(res.data?.rows).toHaveLength(4);
        expect(Boolean(res.data?.last_synced_at)).toBe(true);

        const summary = res.data?.summary ?? [];
        const totalUsd = summary.find(
          (k) => k.kpi_key === "TOTAL_SPEND" && k.currency === "USD",
        );
        const totalEur = summary.find(
          (k) => k.kpi_key === "TOTAL_SPEND" && k.currency === "EUR",
        );
        const topUsd = summary.find(
          (k) => k.kpi_key === "TOP_SPENDER" && k.currency === "USD",
        );
        const topEur = summary.find(
          (k) => k.kpi_key === "TOP_SPENDER" && k.currency === "EUR",
        );
        const lockKpi = summary.find((k) => k.kpi_key === "LOCK_COVERAGE");

        expect(totalUsd?.amount_cents).toBe(15000);
        expect(totalUsd?.count).toBe(3);
        expect(totalEur?.amount_cents).toBe(8000);
        expect(totalEur?.count).toBe(1);
        expect(topUsd?.entity_id).toBe(admin.id);
        expect(topUsd?.amount_cents).toBe(11000);
        expect(topEur?.entity_id).toBe(member.id);
        expect(topEur?.amount_cents).toBe(8000);
        expect(lockKpi?.locked_count).toBe(2);
        expect(lockKpi?.total_count).toBe(4);
        expect(Number(lockKpi?.percentage)).toBe(50);
      });

      it("partitions USD/EUR separately and computes ALL_LOCKED/PARTIAL/OPEN in 1-dim groupBy", async () => {
        const res = await apiFetch<{
          total_count: number;
          rows: Array<{
            category: string;
            currency: string;
            sum_amount_cents: number;
            lock_state: string;
          }>;
        }>("/rest/v1/rpc/run_expense_report_query", {
          method: "POST",
          key: ANON_KEY!,
          jwt: member.jwt,
          body: {
            p_group_ids: [groupId, eurGroupId],
            p_cycle_slugs: [reportCycle],
            p_group_by: ["category"],
            p_sort_field: "SUM_AMOUNT",
            p_sort_direction: "DESC",
          },
        });
        expect(res.ok).toBe(true);
        expect(res.data?.total_count).toBe(3);

        const rows = res.data?.rows ?? [];
        const grocUsd = rows.find(
          (r) => r.category === "Groceries" && r.currency === "USD",
        );
        const grocEur = rows.find(
          (r) => r.category === "Groceries" && r.currency === "EUR",
        );
        const utilUsd = rows.find(
          (r) => r.category === "Utilities" && r.currency === "USD",
        );

        expect(grocUsd?.sum_amount_cents).toBe(10000);
        expect(grocUsd?.lock_state).toBe("PARTIAL");
        expect(grocEur?.sum_amount_cents).toBe(8000);
        expect(grocEur?.lock_state).toBe("OPEN");
        expect(utilUsd?.sum_amount_cents).toBe(5000);
        expect(utilUsd?.lock_state).toBe("ALL_LOCKED");
      });

      it("returns accurate multi-dimensional buckets for 2-dim and 3-dim groupBy", async () => {
        const grouped2Res = await apiFetch<{ total_count: number }>(
          "/rest/v1/rpc/run_expense_report_query",
          {
            method: "POST",
            key: ANON_KEY!,
            jwt: member.jwt,
            body: {
              p_group_ids: [groupId, eurGroupId],
              p_cycle_slugs: [reportCycle],
              p_group_by: ["category", "paid_by"],
            },
          },
        );
        const grouped3Res = await apiFetch<{
          total_count: number;
          rows: Array<{
            group_id?: string;
            category?: string;
            split_method?: string;
            currency?: string;
          }>;
        }>("/rest/v1/rpc/run_expense_report_query", {
          method: "POST",
          key: ANON_KEY!,
          jwt: member.jwt,
          body: {
            p_group_ids: [groupId, eurGroupId],
            p_cycle_slugs: [reportCycle],
            p_group_by: ["group_id", "category", "split_method"],
          },
        });

        expect(grouped2Res.ok).toBe(true);
        expect(grouped2Res.data?.total_count).toBe(4);
        expect(grouped3Res.ok).toBe(true);
        expect(grouped3Res.data?.total_count).toBe(3);
        expect(
          grouped3Res.data?.rows.every(
            (r) =>
              Boolean(r.group_id) &&
              Boolean(r.category) &&
              Boolean(r.split_method) &&
              Boolean(r.currency),
          ),
        ).toBe(true);
      });

      it("supports p_split_methods array filter and deterministic is_locked ordinal sort", async () => {
        const splitFilterRes = await apiFetch<{ total_count: number }>(
          "/rest/v1/rpc/run_expense_report_query",
          {
            method: "POST",
            key: ANON_KEY!,
            jwt: member.jwt,
            body: {
              p_group_ids: [groupId, eurGroupId],
              p_cycle_slugs: [reportCycle],
              p_split_methods: ["EQUAL", "EXACT"],
              p_group_by: [],
            },
          },
        );
        const lockSortAscRes = await apiFetch<{
          rows: Array<{ lock_state: string }>;
        }>("/rest/v1/rpc/run_expense_report_query", {
          method: "POST",
          key: ANON_KEY!,
          jwt: member.jwt,
          body: {
            p_group_ids: [groupId, eurGroupId],
            p_cycle_slugs: [reportCycle],
            p_group_by: ["category"],
            p_sort_field: "is_locked",
            p_sort_direction: "ASC",
          },
        });

        expect(splitFilterRes.ok).toBe(true);
        expect(splitFilterRes.data?.total_count).toBe(3);
        expect(lockSortAscRes.ok).toBe(true);
        expect(
          lockSortAscRes.data?.rows.map((r) => r.lock_state).join(","),
        ).toBe("OPEN,PARTIAL,ALL_LOCKED");
      });
    });
  },
);
