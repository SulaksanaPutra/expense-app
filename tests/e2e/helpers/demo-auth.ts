import type { Page } from "@playwright/test";

export const DEMO_USER_EMAIL =
  process.env.E2E_USER_EMAIL || "demo@ledgersplit.test";

const MOCK_AUTH_COOKIE = "ledgersplit-mock-auth";
const MOCK_DEMO_USER_ID = "11111111-1111-4111-8111-111111111111";
const MOCK_EMPTY_USER_ID = "33333333-3333-4333-8333-333333333333";

export interface E2EUserProfile {
  id: string;
  email: string;
  name: string;
}

function resolveBaseUrl(): string {
  const baseUrl = (process.env.E2E_BASE_URL || "").replace(/\/$/, "");
  if (!baseUrl) {
    throw new Error("[demo-auth] Missing E2E_BASE_URL.");
  }
  return baseUrl;
}

function isMockSupabaseMode(): boolean {
  return process.env.E2E_MOCK_SUPABASE === "true";
}

async function loginWithMockCookie(
  page: Page,
  mockUserId: string,
  nextPath: string,
): Promise<string> {
  const baseUrl = resolveBaseUrl();
  const cookieUrl = new URL(baseUrl).origin;
  const redirectTo = `${baseUrl}${nextPath.startsWith("/") ? nextPath : `/${nextPath}`}`;
  await page.context().addCookies([
    {
      name: MOCK_AUTH_COOKIE,
      value: mockUserId,
      url: cookieUrl,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await page.goto(redirectTo, { waitUntil: "domcontentloaded" });
  const me = await getCurrentUser(page);
  if (!me.id) {
    throw new Error(
      `[demo-auth] Mock cookie auth failed for user ${mockUserId} against ${cookieUrl}.`,
    );
  }
  return me.id;
}

/**
 * Fetches the currently authenticated user profile from `/api/shell`.
 */
export async function getCurrentUser(page: Page): Promise<E2EUserProfile> {
  const meRes = await page.request.get("/api/shell");
  if (!meRes.ok()) {
    return { id: "", email: "", name: "" };
  }
  const meJson = (await meRes.json().catch(() => null)) as {
    id?: string;
    email?: string;
    fullName?: string;
    full_name?: string;
    name?: string;
    data?: {
      id?: string;
      email?: string;
      fullName?: string;
      full_name?: string;
      name?: string;
      user?: {
        id?: string;
        email?: string;
        fullName?: string;
        full_name?: string;
        name?: string;
      } | null;
    };
    user?: {
      id?: string;
      email?: string;
      fullName?: string;
      full_name?: string;
      name?: string;
    } | null;
  } | null;

  const record = meJson?.data?.user ?? meJson?.user ?? meJson?.data ?? meJson;
  return {
    id: record?.id || "",
    email: record?.email || "",
    name: record?.fullName || record?.full_name || record?.name || "",
  };
}

const cachedSessionCookies = new Map<
  string,
  Array<{
    name: string;
    value: string;
    url: string;
    httpOnly: boolean;
    secure: boolean;
    sameSite: "Lax";
  }>
>();

async function loginViaSupabaseAdminMagicLink(
  page: Page,
  email: string,
  nextPath: string,
): Promise<void> {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(
    /\/$/,
    "",
  );
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !serviceKey) {
    throw new Error(
      "[demo-auth] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for live E2E auth.",
    );
  }

  const baseUrl = resolveBaseUrl();
  const redirectTo = `${baseUrl}${nextPath.startsWith("/") ? nextPath : `/${nextPath}`}`;
  const targetOrigin = new URL(baseUrl).origin;
  const cacheKey = `${targetOrigin}::${email}`;

  const cached = cachedSessionCookies.get(cacheKey);
  if (cached) {
    await page.context().addCookies(cached);
    const existing = await getCurrentUser(page);
    if (existing.id) {
      await page.goto(redirectTo, { waitUntil: "domcontentloaded" });
      return;
    }
    cachedSessionCookies.delete(cacheKey);
  }

  // Ensure the user exists in Supabase Auth (idempotent).
  await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      email_confirm: true,
      user_metadata: { full_name: "E2E Test User" },
    }),
  }).catch(() => {});

  const linkRes = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: "magiclink",
      email,
      options: { redirect_to: redirectTo },
    }),
  });

  if (!linkRes.ok) {
    throw new Error(
      `[demo-auth] generate_link failed for ${email}: HTTP ${linkRes.status}`,
    );
  }
  const linkJson = (await linkRes.json().catch(() => null)) as {
    hashed_token?: string;
    properties?: { hashed_token?: string };
  } | null;
  const hashedToken =
    linkJson?.hashed_token || linkJson?.properties?.hashed_token;
  if (!hashedToken) {
    throw new Error(
      `[demo-auth] generate_link returned no hashed_token for ${email}.`,
    );
  }

  const verifyRes = await fetch(`${supabaseUrl}/auth/v1/verify`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: "magiclink",
      token_hash: hashedToken,
    }),
  });

  if (!verifyRes.ok) {
    throw new Error(
      `[demo-auth] verify failed for ${email}: HTTP ${verifyRes.status}`,
    );
  }
  const session = (await verifyRes.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    expires_at?: number;
    token_type?: string;
    user?: Record<string, unknown>;
  } | null;
  if (!session?.access_token || !session?.refresh_token) {
    throw new Error(
      `[demo-auth] verify returned no session tokens for ${email}.`,
    );
  }

  const projectRef = new URL(supabaseUrl).hostname.split(".")[0] || "local";
  const cookieName = `sb-${projectRef}-auth-token`;
  const encoded = `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
  const chunkSize = 3180;
  const isSecure = targetOrigin.startsWith("https://");

  const cookies =
    encoded.length <= chunkSize
      ? [
          {
            name: cookieName,
            value: encoded,
            url: targetOrigin,
            httpOnly: false,
            secure: isSecure,
            sameSite: "Lax" as const,
          },
        ]
      : Array.from(
          { length: Math.ceil(encoded.length / chunkSize) },
          (_, i) => ({
            name: `${cookieName}.${i}`,
            value: encoded.slice(i * chunkSize, (i + 1) * chunkSize),
            url: targetOrigin,
            httpOnly: false,
            secure: isSecure,
            sameSite: "Lax" as const,
          }),
        );

  cachedSessionCookies.set(cacheKey, cookies);
  await page.context().addCookies(cookies);
  await page.goto(redirectTo, { waitUntil: "domcontentloaded" });
}

/**
 * Single E2E authentication entrypoint switched strictly on `E2E_MOCK_SUPABASE`:
 * - `E2E_MOCK_SUPABASE=true`: sets the mock auth cookie directly.
 * - `E2E_MOCK_SUPABASE=false`: signs in via Supabase Admin magic link (no fallback).
 */
export async function authenticateE2EUser(
  page: Page,
  profile: "seeded" | "fresh-empty",
  nextPath = "/dashboard",
): Promise<{ userId: string; isFreshAdminUser: boolean }> {
  const existing = await getCurrentUser(page);
  if (existing.id && profile === "seeded") {
    return { userId: existing.id, isFreshAdminUser: false };
  }

  if (isMockSupabaseMode()) {
    const mockUserId =
      profile === "fresh-empty" ? MOCK_EMPTY_USER_ID : MOCK_DEMO_USER_ID;
    const userId = await loginWithMockCookie(page, mockUserId, nextPath);
    return { userId, isFreshAdminUser: false };
  }

  const email =
    profile === "fresh-empty"
      ? `e2e-empty-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@ledgersplit.test`
      : DEMO_USER_EMAIL;

  await loginViaSupabaseAdminMagicLink(page, email, nextPath);
  const user = await getCurrentUser(page);
  if (!user.id) {
    throw new Error(
      `[demo-auth] Supabase magic-link auth completed but /api/shell returned no user for ${email}.`,
    );
  }
  return { userId: user.id, isFreshAdminUser: profile === "fresh-empty" };
}

/**
 * Suppresses the onboarding tour modal for the given user ID before navigating.
 */
export async function suppressOnboarding(
  page: Page,
  userId: string,
): Promise<void> {
  if (!userId) return;
  await page.addInitScript((uid) => {
    window.localStorage.setItem(
      `ledgersplit:onboarding:v2:${uid}`,
      JSON.stringify({
        seenScopes: {
          dashboard: true,
          expenses: true,
          "split-groups": true,
          "split-rules": true,
          reports: true,
          "report-viewer": true,
          settings: true,
          "add-expense": true,
          "create-group": true,
        },
      }),
    );
  }, userId);
}

/**
 * Creates a group via the app's own HTTP API using the authenticated browser session.
 */
export async function createGroupViaApi(
  page: Page,
  payload: {
    name: string;
    groupType?: string;
    category?: string;
    baseCurrency?: string;
    splitMode?: string;
    operationalBudgetCents?: number;
    billingCycleAnchorDay?: number;
  },
): Promise<{ id: string; slug: string; name: string }> {
  const res = await page.request.post("/api/groups", {
    data: {
      name: payload.name,
      groupType: payload.groupType ?? "RESIDENTIAL",
      category: payload.category ?? "HOME",
      baseCurrency: payload.baseCurrency ?? "USD",
      splitMode: payload.splitMode ?? "EQUAL",
      operationalBudgetCents: payload.operationalBudgetCents ?? 250000,
      billingCycleAnchorDay: payload.billingCycleAnchorDay ?? 1,
    },
  });
  if (!res.ok()) {
    throw new Error(
      `POST /api/groups failed (${res.status()}): ${await res.text()}`,
    );
  }
  const body = (await res.json()) as {
    id?: string;
    slug?: string;
    name?: string;
    data?: { id?: string; slug?: string; name?: string };
  };
  const group = body.data ?? body;
  if (!group.id) {
    throw new Error(
      `POST /api/groups returned unexpected payload: ${JSON.stringify(body)}`,
    );
  }
  return {
    id: group.id,
    slug: group.slug ?? "",
    name: group.name ?? payload.name,
  };
}

/**
 * Creates an expense via the app's own HTTP API using the authenticated browser session.
 */
export async function createExpenseViaApi(
  page: Page,
  payload: {
    groupId: string;
    description: string;
    category: string;
    expenseDate: string;
    amountCents: number;
    currency?: string;
    splitMethod?: string;
  },
): Promise<{ id: string }> {
  const res = await page.request.post("/api/expenses", {
    data: {
      groupId: payload.groupId,
      description: payload.description,
      category: payload.category,
      expenseDate: payload.expenseDate,
      amountCents: payload.amountCents,
      currency: payload.currency ?? "USD",
      splitMethod: payload.splitMethod ?? "EQUAL",
    },
  });
  if (!res.ok()) {
    throw new Error(
      `POST /api/expenses failed (${res.status()}): ${await res.text()}`,
    );
  }
  const body = (await res.json()) as { id?: string; data?: { id?: string } };
  const expense = body.data ?? body;
  return { id: expense.id ?? "" };
}

/**
 * Archives/deletes a group created during an E2E test via the app's own HTTP API.
 */
export async function deleteGroupViaApi(
  page: Page,
  groupId: string,
): Promise<void> {
  if (!groupId) return;
  await page.request.delete(`/api/groups/${groupId}`).catch(() => {});
}
/**
 * Deletes a temporary Supabase Auth user created by authenticateE2EUser(page, "fresh-empty").
 */
export async function deleteSupabaseAuthUser(userId: string): Promise<void> {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(
    /\/$/,
    "",
  );
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !serviceKey || !userId) return;
  await fetch(
    `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  ).catch(() => {});
}
