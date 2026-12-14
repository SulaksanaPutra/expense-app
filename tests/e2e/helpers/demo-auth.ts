import type { Page } from "@playwright/test";

export const DEMO_USER_EMAIL = process.env.DEMO_USER_EMAIL || "demo@ledgersplit.test";

/**
 * Logs in via the app's `/api/dev/demo-login` endpoint (requires `LEDGERSPLIT_DEMO_MODE=true`
 * on a non-production Next.js server). Requires zero Supabase keys in the E2E test runner.
 */
export async function loginAsDemo(page: Page, nextPath = "/dashboard"): Promise<string> {
  const loginRes = await page.request.get(
    `/api/dev/demo-login?next=${encodeURIComponent(nextPath)}`,
    { maxRedirects: 0 },
  );
  if (loginRes.status() >= 400) {
    throw new Error(
      `Demo login failed with HTTP ${loginRes.status()}: ${await loginRes.text()}`,
    );
  }

  const meRes = await page.request.get("/api/account");
  if (!meRes.ok()) {
    return "";
  }
  const meJson = (await meRes.json().catch(() => null)) as
    | { id?: string; data?: { id?: string }; user?: { id?: string } }
    | null;
  return meJson?.id || meJson?.data?.id || meJson?.user?.id || "";
}

/**
 * Suppresses the onboarding tour modal for the given user ID before navigating.
 */
export async function suppressOnboarding(page: Page, userId: string): Promise<void> {
  if (!userId) return;
  await page.addInitScript((uid) => {
    window.localStorage.setItem(
      `ledgersplit:onboarding:v2:${uid}`,
      JSON.stringify({
        seenScopes: {
          dashboard: true,
          expenses: true,
          "split-groups": true,
          settings: true,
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
    },
  });
  if (!res.ok()) {
    throw new Error(`POST /api/groups failed (${res.status()}): ${await res.text()}`);
  }
  const body = (await res.json()) as {
    id?: string;
    slug?: string;
    name?: string;
    data?: { id?: string; slug?: string; name?: string };
  };
  const group = body.data ?? body;
  if (!group.id) {
    throw new Error(`POST /api/groups returned unexpected payload: ${JSON.stringify(body)}`);
  }
  return {
    id: group.id,
    slug: group.slug ?? "",
    name: group.name ?? payload.name,
  };
}

/**
 * Archives/deletes a group created during an E2E test via the app's own HTTP API.
 */
export async function deleteGroupViaApi(page: Page, groupId: string): Promise<void> {
  if (!groupId) return;
  await page.request.delete(`/api/groups/${groupId}`).catch(() => {});
}
