import type { Page } from "@playwright/test";

export const DEMO_USER_EMAIL =
  process.env.E2E_USER_EMAIL ||
  process.env.DEMO_USER_EMAIL ||
  "demo@ledgersplit.test";

const MOCK_AUTH_COOKIE = "ledgersplit-mock-auth";
const MOCK_EMPTY_USER_ID = "33333333-3333-4333-8333-333333333333";

export interface E2EUserProfile {
  id: string;
  email: string;
  name: string;
}

function isLocalhostUrl(rawUrl: string): boolean {
  if (!rawUrl) return true;
  return (
    rawUrl.includes("127.0.0.1") ||
    rawUrl.includes("localhost") ||
    rawUrl.startsWith("/")
  );
}

export function isRealSiteMode(): boolean {
  if (process.env.E2E_USE_REAL_SITE === "1") return true;
  if (process.env.E2E_USER_EMAIL && process.env.E2E_USER_PASSWORD) return true;
  const baseUrl =
    process.env.E2E_BASE_URL || process.env.PLAYWRIGHT_BASE_URL || "";
  return Boolean(baseUrl && !isLocalhostUrl(baseUrl));
}

/**
 * Fetches the currently authenticated user profile from `/api/shell`.
 */
export async function getCurrentUser(page: Page): Promise<E2EUserProfile> {
  const meRes = await page.request.get("/api/shell");
  if (!meRes.ok()) {
    return { id: "", email: "", name: "" };
  }
  const meJson = (await meRes.json().catch(() => null)) as
    | {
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
      }
    | null;

  const record = meJson?.data?.user ?? meJson?.user ?? meJson?.data ?? meJson;
  return {
    id: record?.id || "",
    email: record?.email || "",
    name: record?.fullName || record?.full_name || record?.name || "",
  };
}

async function loginViaSupabaseAdminMagicLink(
  page: Page,
  email: string,
  nextPath: string,
): Promise<boolean> {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(
    /\/$/,
    "",
  );
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !serviceKey) return false;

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

  const baseUrl = (
    process.env.E2E_BASE_URL ||
    process.env.PLAYWRIGHT_BASE_URL ||
    "http://127.0.0.1:3000"
  ).replace(/\/$/, "");
  const redirectTo = `${baseUrl}${nextPath.startsWith("/") ? nextPath : `/${nextPath}`}`;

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

  if (!linkRes.ok) return false;
  const linkJson = (await linkRes.json().catch(() => null)) as
    | { action_link?: string; properties?: { action_link?: string } }
    | null;
  const actionLink =
    linkJson?.action_link || linkJson?.properties?.action_link;
  if (!actionLink) return false;

  await page.goto(actionLink, { waitUntil: "networkidle" });
  return true;
}

async function loginViaUiCredentials(
  page: Page,
  email: string,
  password: string,
  nextPath: string,
): Promise<boolean> {
  await page.goto(`/login?next=${encodeURIComponent(nextPath)}`, {
    waitUntil: "domcontentloaded",
  });

  const emailInput = page
    .locator('input[type="email"], input[name="email"]')
    .first();
  const passwordInput = page
    .locator('input[type="password"], input[name="password"]')
    .first();

  if ((await emailInput.count()) === 0 || (await passwordInput.count()) === 0) {
    return false;
  }

  await emailInput.fill(email);
  await passwordInput.fill(password);

  const submitBtn = page.locator('button[type="submit"]').first();
  await submitBtn.click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 25_000,
  });
  return true;
}

/**
 * Authenticates the Playwright browser session for both local `dev:demo` servers
 * and real deployed websites:
 * 1. Reuses an existing authenticated session if `/api/shell` already returns a user.
 * 2. On real websites (or when `E2E_USER_EMAIL` + `E2E_USER_PASSWORD` are set),
 *    signs in via `/login` or Supabase Admin magic link.
 * 3. Otherwise falls back to `/api/dev/demo-login` for local `dev:demo` mode.
 */
export async function loginAsDemo(
  page: Page,
  nextPath = "/dashboard",
): Promise<string> {
  const existing = await getCurrentUser(page);
  if (existing.id) {
    return existing.id;
  }

  const email = process.env.E2E_USER_EMAIL || process.env.DEMO_USER_EMAIL || "";
  const password = process.env.E2E_USER_PASSWORD || "";

  if (email && password) {
    const signedIn = await loginViaUiCredentials(
      page,
      email,
      password,
      nextPath,
    );
    if (signedIn) {
      const user = await getCurrentUser(page);
      if (user.id) return user.id;
    }
  }

  if (!isRealSiteMode()) {
    const loginRes = await page.request.get(
      `/api/dev/demo-login?next=${encodeURIComponent(nextPath)}`,
      { maxRedirects: 0 },
    );
    if (loginRes.status() < 400) {
      const user = await getCurrentUser(page);
      return user.id;
    }
  }

  const fallbackEmail = email || DEMO_USER_EMAIL;
  const magicOk = await loginViaSupabaseAdminMagicLink(
    page,
    fallbackEmail,
    nextPath,
  );
  if (magicOk) {
    const user = await getCurrentUser(page);
    if (user.id) return user.id;
  }

  throw new Error(
    "E2E authentication failed. For real websites, configure E2E_USER_EMAIL and E2E_USER_PASSWORD (or NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY). For local dev, run with LEDGERSPLIT_DEMO_MODE=true.",
  );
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
 * Authenticates as a brand-new unseeded user via Supabase Admin magic link so
 * SSR pages render genuine empty states. In `E2E_MOCK_SUPABASE=true` mode,
 * signs in as an unseeded mock user with zero groups/expenses/handles.
 * Falls back to loginAsDemo when admin credentials are unavailable.
 */
export async function loginAsFreshEmptyUser(
  page: Page,
  nextPath = "/dashboard",
): Promise<{ userId: string; isFreshAdminUser: boolean }> {
  if (process.env.E2E_MOCK_SUPABASE === "true") {
    const healthRes = await page.request.get("/api/health").catch(() => null);
    const cookieUrl = healthRes
      ? new URL(healthRes.url()).origin
      : (
          process.env.E2E_BASE_URL ||
          process.env.PLAYWRIGHT_BASE_URL ||
          "http://127.0.0.1:3101"
        ).replace(/\/$/, "");
    await page.context().addCookies([
      {
        name: MOCK_AUTH_COOKIE,
        value: MOCK_EMPTY_USER_ID,
        url: cookieUrl,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const me = await getCurrentUser(page);
    if (me.id) {
      return { userId: me.id, isFreshAdminUser: false };
    }
  }

  const uniqueEmail = `e2e-empty-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@ledgersplit.test`;
  const ok = await loginViaSupabaseAdminMagicLink(page, uniqueEmail, nextPath);
  if (ok) {
    const me = await getCurrentUser(page);
    if (me.id) {
      return { userId: me.id, isFreshAdminUser: true };
    }
  }
  const userId = await loginAsDemo(page, nextPath);
  return { userId, isFreshAdminUser: false };
}

/**
 * Deletes a temporary Supabase Auth user created by loginAsFreshEmptyUser.
 */
export async function deleteSupabaseAuthUser(userId: string): Promise<void> {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!supabaseUrl || !serviceKey || !userId) return;
  await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  }).catch(() => {});
}
