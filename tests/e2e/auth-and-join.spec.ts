import { authenticateE2EUser } from "./helpers/demo-auth";
import { expect, test, type Page } from "./helpers/error-guard";

async function assertNoHorizontalOverflow(page: Page, routeLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${routeLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe("FE-W34-05 — Auth (/login) & Invite Join (/join/[slug]) UI E2E", () => {
  test("renders /login form cleanly and displays safe error banner for otp_expired", async ({
    page,
    errorGuard,
  }) => {
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.getByTestId("login-page")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Sign in to your ledger" }),
    ).toBeVisible();
    await expect(page.locator("#login-email")).toBeVisible();
    await expect(page.locator("#login-magic-link-submit-button")).toBeVisible();
    await expect(page.locator("#login-google-signin-button")).toBeVisible();
    await expect(page.locator("#login-passkey-signin-button")).toBeVisible();
    await assertNoHorizontalOverflow(page, "login");

    await page.goto("/login?error=otp_expired", { waitUntil: "networkidle" });
    const errorBanner = page.locator("#login-auth-error-banner");
    await expect(errorBanner).toBeVisible();
    await expect(errorBanner).toContainText(
      "Your sign-in link is invalid or has expired. Please request a new one.",
    );
    await assertNoHorizontalOverflow(page, "login-otp-expired");

    errorGuard.assertNoErrors();
  });

  test("shows 409 PASSKEY_UNSUPPORTED disabled banner from real backend route on Passkey click", async ({
    page,
    errorGuard,
  }) => {
    // Allow only the expected HTTP 409 from the real backend passkey endpoint.
    errorGuard.allowStatus(409);

    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.locator("#login-passkey-signin-button")).toBeVisible();

    const responsePromise = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url().includes("/api/auth/passkey/sign-in"),
    );

    await page.locator("#login-passkey-signin-button").click();
    const res = await responsePromise;
    expect(res.status()).toBe(409);

    const payload = (await res.json().catch(() => ({}))) as {
      code?: string;
      details?: { code?: string };
      error?: string;
    };
    const serialized = JSON.stringify(payload);
    expect(
      payload.code === "PASSKEY_UNSUPPORTED" ||
        payload.details?.code === "PASSKEY_UNSUPPORTED" ||
        serialized.includes("PASSKEY_UNSUPPORTED"),
      `Expected PASSKEY_UNSUPPORTED in 409 response, got: ${serialized}`,
    ).toBe(true);

    const errorBanner = page.locator("#login-auth-error-banner");
    await expect(errorBanner).toBeVisible();
    await expect(errorBanner).toContainText(
      /not enabled|unsupported|disabled/i,
    );

    errorGuard.assertNoErrors();
  });

  test("Google OAuth button triggers POST /api/auth/oauth/google", async ({
    page,
    errorGuard,
  }) => {
    await page.route("**/api/auth/oauth/google", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data: { url: "/login?oauth_mock=1" } }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    const requestPromise = page.waitForRequest(
      (req) =>
        req.method() === "POST" && req.url().includes("/api/auth/oauth/google"),
    );

    await page.locator("#login-google-signin-button").click();
    const req = await requestPromise;
    expect(req.method()).toBe("POST");
    const oauthRequestBody = req.postDataJSON() as Record<
      string,
      unknown
    > | null;
    expect(oauthRequestBody).not.toBeNull();
    expect(oauthRequestBody?.redirectTo).toBe("/dashboard");

    errorGuard.assertNoErrors();
  });

  test("renders /join/[slug] invalid invite state cleanly without console or page errors", async ({
    page,
    errorGuard,
  }) => {
    const slug = "non-existent-invite-slug";
    await page.goto(`/join/${slug}`, { waitUntil: "networkidle" });
    await expect(page.getByTestId("join-page")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /invalid|revoked|expired/i }),
    ).toBeVisible();
    await expect(page.getByText(slug)).toBeVisible();
    await assertNoHorizontalOverflow(page, "join-invalid-slug");

    errorGuard.assertNoErrors();
  });

  test("renders /join/[slug] valid seeded invite preview cleanly without console or page errors", async ({
    page,
    errorGuard,
  }) => {
    await authenticateE2EUser(page, "seeded");
    const seededGroupId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const inviteRes = await page.request.post("/api/group-invites", {
      data: {
        groupId: seededGroupId,
        email: `e2e-join-${Date.now()}@example.com`,
      },
    });
    expect(inviteRes.status()).toBe(201);
    const inviteBody = (await inviteRes.json()) as {
      data: { id: string; invitePath: string };
    };

    try {
      await page.goto(inviteBody.data.invitePath, { waitUntil: "networkidle" });
      await expect(page.getByTestId("join-page")).toBeVisible();
      await expect(
        page.getByRole("heading", { name: /Join Apartment 4B Shared/i }),
      ).toBeVisible();
      await expect(page.locator("#join-group-refresh-btn")).toBeVisible();
      await assertNoHorizontalOverflow(page, "join-valid-slug");

      errorGuard.assertNoErrors();
    } finally {
      await page.request
        .delete(
          `/api/group-invites/${inviteBody.data.id}?groupId=${seededGroupId}`,
        )
        .catch(() => {});
    }
  });
});
