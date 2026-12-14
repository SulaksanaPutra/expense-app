import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { expect, test, type Page } from "./helpers/error-guard";
import {
  authenticateContextAsUser,
  cleanupE2EGroupsForUser,
  createAdminSupabase,
  deleteE2EUsersById,
  ensureE2EUser,
} from "./helpers/supabase-auth";

function resolveScreenshotDir(): string {
  return path.resolve(process.cwd(), ".verification", "screenshots");
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe("LedgerSplit Mobile UI — 4 Screens, Navigation & Visual Parity (375x812)", () => {
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  test.beforeAll(() => {
    fs.mkdirSync(resolveScreenshotDir(), { recursive: true });
  });

  test.afterAll(async () => {
    const admin = createAdminSupabase();
    if (createdGroupIds.length > 0) {
      await admin.from("notifications").delete().in("group_id", createdGroupIds);
      await admin.from("reminder_logs").delete().in("group_id", createdGroupIds);
      await admin.from("group_invites").delete().in("group_id", createdGroupIds);
      await admin.from("settlements").delete().in("group_id", createdGroupIds);
      await admin.from("expense_adjustments").delete().in("group_id", createdGroupIds);
      await admin.from("expenses").delete().in("group_id", createdGroupIds);
      await admin.from("billing_cycles").delete().in("group_id", createdGroupIds);
      await admin.from("group_audit_logs").delete().in("group_id", createdGroupIds);
      await admin.from("group_settings").delete().in("group_id", createdGroupIds);
      await admin.from("group_members").delete().in("group_id", createdGroupIds);
      await admin.from("groups").delete().in("id", createdGroupIds);
    }
    for (const uid of createdUserIds) {
      await cleanupE2EGroupsForUser(uid).catch(() => {});
    }
    await deleteE2EUsersById(createdUserIds);
  });

  test("renders all 4 mobile views, interactive flows, bottom nav, and captures live 375x812 screenshots", async ({
    page,
    context,
    baseURL,
    errorGuard,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("mobile"),
      "Mobile-specific E2E suite runs under mobile-chromium (375x812)",
    );
    test.setTimeout(120_000);

    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    const screenshotDir = resolveScreenshotDir();
    const admin = createAdminSupabase();
    const ts = `${Date.now()}`;

    const jordanEmail = `e2e-mob-jordan-${ts}@ledgersplit.test`;
    const marcusEmail = `e2e-mob-marcus-${ts}@ledgersplit.test`;
    const sarahEmail = `e2e-mob-sarah-${ts}@ledgersplit.test`;

    const [jordanUser, marcusUser, sarahUser] = await Promise.all([
      ensureE2EUser(jordanEmail, "Jordan Doe"),
      ensureE2EUser(marcusEmail, "Marcus Kim"),
      ensureE2EUser(sarahEmail, "Sarah Chen"),
    ]);
    createdUserIds.push(jordanUser.id, marcusUser.id, sarahUser.id);

    await admin
      .from("users")
      .update({
        display_currency: "USD",
        base_currency: "USD",
        personal_share_cap_cents: 90000,
      })
      .eq("id", jordanUser.id);
    await admin.from("user_settings").upsert(
      {
        user_id: jordanUser.id,
        auto_include_in_expenses: true,
      },
      { onConflict: "user_id" },
    );

    // Seed Jordan's default Venmo handle
    await admin.from("settlement_handles").insert({
      id: crypto.randomUUID(),
      user_id: jordanUser.id,
      provider: "VENMO",
      handle: "@jordandoe",
      display_note: "Primary Venmo",
      is_default: true,
    });

    const aptGroupId = crypto.randomUUID();
    const baliGroupId = crypto.randomUUID();
    const utilGroupId = crypto.randomUUID();

    const { error: grpErr } = await admin.from("groups").insert([
      {
        id: aptGroupId,
        name: "Apartment 4B Shared",
        slug: `e2e-mob-apt4b-${ts}`,
        group_type: "RESIDENTIAL",
        category: "HOME",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 250000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        invite_token: `tok-mob-apt-${ts}`,
        invite_token_version: 1,
        created_by: jordanUser.id,
      },
      {
        id: baliGroupId,
        name: "Bali Trip 2026",
        slug: `e2e-mob-bali-${ts}`,
        group_type: "TRIP",
        category: "TRIP",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "PERCENTAGE",
        operational_budget_cents: 300000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        invite_token: `tok-mob-bali-${ts}`,
        invite_token_version: 1,
        created_by: jordanUser.id,
      },
      {
        id: utilGroupId,
        name: "Shared Utilities",
        slug: `e2e-mob-util-${ts}`,
        group_type: "RESIDENTIAL",
        category: "UTILITIES",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 100000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        invite_token: `tok-mob-util-${ts}`,
        invite_token_version: 1,
        created_by: jordanUser.id,
      },
    ]);
    if (grpErr) throw grpErr;
    createdGroupIds.push(aptGroupId, baliGroupId, utilGroupId);

    const { error: settingsErr } = await admin.from("group_settings").upsert(
      [
        {
          group_id: aptGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          auto_settle_on_reset: true,
        },
        {
          group_id: baliGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          auto_settle_on_reset: false,
        },
        {
          group_id: utilGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          auto_settle_on_reset: false,
        },
      ],
      { onConflict: "group_id" },
    );
    if (settingsErr) throw settingsErr;

    const { error: memErr } = await admin.from("group_members").insert([
      { group_id: aptGroupId, user_id: jordanUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 34, share_units: 1 },
      { group_id: aptGroupId, user_id: marcusUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 33, share_units: 1 },
      { group_id: aptGroupId, user_id: sarahUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 33, share_units: 1 },
      { group_id: baliGroupId, user_id: jordanUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: baliGroupId, user_id: sarahUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: utilGroupId, user_id: jordanUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: utilGroupId, user_id: marcusUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1 },
    ]);
    if (memErr) throw memErr;

    const { error: expErr } = await admin.from("expenses").insert([
      {
        id: crypto.randomUUID(),
        group_id: aptGroupId,
        created_by: jordanUser.id,
        paid_by: jordanUser.id,
        description: "Trader Joe's Provisions",
        category: "Groceries",
        expense_date: "2026-11-28T15:00:00.000Z",
        amount_cents: 18650,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: jordanUser.id, share_cents: 6218 },
          { user_id: marcusUser.id, share_cents: 6216 },
          { user_id: sarahUser.id, share_cents: 6216 },
        ],
        is_locked: false,
      },
      {
        id: crypto.randomUUID(),
        group_id: aptGroupId,
        created_by: marcusUser.id,
        paid_by: marcusUser.id,
        description: "ConEdison High-Speed Fiber",
        category: "Utilities",
        expense_date: "2026-11-27T12:00:00.000Z",
        amount_cents: 14000,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: jordanUser.id, share_cents: 4666 },
          { user_id: marcusUser.id, share_cents: 4668 },
          { user_id: sarahUser.id, share_cents: 4666 },
        ],
        is_locked: false,
      },
      {
        id: crypto.randomUUID(),
        group_id: baliGroupId,
        created_by: sarahUser.id,
        paid_by: sarahUser.id,
        description: "Nobu Downtown Omakase",
        category: "Dining",
        expense_date: "2026-11-25T19:30:00.000Z",
        amount_cents: 43620,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: jordanUser.id, share_cents: 21810 },
          { user_id: sarahUser.id, share_cents: 21810 },
        ],
        is_locked: false,
      },
    ]);
    if (expErr) throw expErr;

    await admin.from("notifications").insert({
      user_id: jordanUser.id,
      group_id: aptGroupId,
      type: "NEW_EXPENSE",
      title: 'Marcus Kim added "ConEdison High-Speed Fiber"',
      description: "$140.00 · Apartment 4B Shared",
      href: `/expenses?group=${aptGroupId}`,
      is_read: false,
    });

    await authenticateContextAsUser(context, resolvedBaseUrl, jordanEmail);

    // Dismiss onboarding tours so clean UI screenshots can be captured
    await page.addInitScript((uid) => {
      const key = `ledgersplit:onboarding:v2:${uid}`;
      window.localStorage.setItem(
        key,
        JSON.stringify({
          seenScopes: {
            dashboard: true,
            expenses: true,
            "split-groups": true,
            settings: true,
          },
        }),
      );
    }, jordanUser.id);

    // -----------------------------------------------------------------------
    // 1. Mobile Dashboard Overview
    // -----------------------------------------------------------------------
    await page.goto(`/dashboard?group=${aptGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await assertNoHorizontalOverflow(page, "mobile-dashboard");

    const bottomNav = page.getByRole("navigation", {
      name: "Mobile primary navigation",
    });
    await expect(bottomNav).toBeVisible();
    await expect(page.getByTestId("kpi-net-settlement-balance")).toBeVisible();
    await expect(page.getByTestId("mobile-settle-now-btn")).toBeVisible();
    await expect(page.getByTestId("mobile-export-csv-btn")).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-dashboard-live.png"),
      fullPage: true,
    });

    // Cycle KPI carousel via Next KPI button
    await page.getByTestId("mobile-next-kpi-btn").first().click();
    await expect(page.getByTestId("kpi-total-spent")).toBeVisible();

    // Switch Segmented Insights Card to Categories tab
    await page.getByRole("tab", { name: /^Categories/i }).click();
    await expect(page.getByTestId("category-breakdown-card")).toBeVisible();

    // Open Add Expense modal via center bottom-nav + Add button
    await bottomNav.getByRole("button", { name: "Add Expense" }).click();
    const addDialog = page.getByRole("dialog", { name: "Add Expense" });
    await expect(addDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(addDialog).toHaveCount(0);

    // -----------------------------------------------------------------------
    // 2. Mobile Expenses Ledger
    // -----------------------------------------------------------------------
    await bottomNav.getByRole("link", { name: "Expenses" }).click();
    await page.waitForURL(/\/expenses/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow(page, "mobile-expenses");

    await expect(page.getByText("Trader Joe's Provisions")).toBeVisible();
    await expect(page.getByText("ConEdison High-Speed Fiber")).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-expenses-live.png"),
      fullPage: true,
    });

    // Test Category Filter chip
    await page.getByRole("button", { name: "Groceries", exact: true }).click();
    await expect(page.getByText("Trader Joe's Provisions")).toBeVisible();
    await expect(page.getByText("ConEdison High-Speed Fiber")).toHaveCount(0);

    // Test Filter sheet dialog
    await page.getByRole("button", { name: /^Filter/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");

    // -----------------------------------------------------------------------
    // 3. Mobile Split Groups
    // -----------------------------------------------------------------------
    await bottomNav.getByRole("link", { name: "Groups" }).click();
    await page.waitForURL(/\/split-groups/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow(page, "mobile-split-groups");

    await expect(
      page.getByRole("heading", { name: "Split Groups", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId(`mobile-group-card-${aptGroupId}`)).toBeVisible();
    await expect(page.getByTestId(`mobile-group-card-${baliGroupId}`)).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-split-groups-live.png"),
      fullPage: true,
    });

    // Switch detail view to Rules & Invite tab
    await page.getByRole("tab", { name: /Rules & Invite/i }).click();
    await assertNoHorizontalOverflow(page, "mobile-split-groups-rules");

    // -----------------------------------------------------------------------
    // 4. Mobile Settings
    // -----------------------------------------------------------------------
    await bottomNav.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow(page, "mobile-settings");

    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Jordan Doe")).toBeVisible();
    await expect(page.getByText("SPLIT PREFERENCES")).toBeVisible();
    await expect(page.getByText("SETTLEMENT HANDLES")).toBeVisible();
    await expect(page.getByText("NOTIFICATIONS")).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-settings-live.png"),
      fullPage: true,
    });

    errorGuard.assertNoErrors();
  });
});
