import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { attachErrorGuard, expect, test, type Page } from "./helpers/error-guard";
import {
  authenticateContextAsUser,
  cleanupE2EGroupsForUser,
  createAdminSupabase,
  deleteE2EUsersById,
  ensureE2EUser,
} from "./helpers/supabase-auth";

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

function resolveScreenshotDir(): string {
  return path.resolve(process.cwd(), ".verification", "screenshots");
}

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

test.describe("Issue #119 — Cross-spec v2 E2E regression suite (desktop & mobile)", () => {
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

  test("verifies cross-route App Shell state, zero overflow on all routes, Display Currency rollup, Multi-Handle Settle now, Shares + receipt policy gate, Auto-settle, and Archive/Restore/Delete", async ({
    page,
    context,
    browser,
    baseURL,
    errorGuard,
  }, testInfo) => {
    test.setTimeout(150_000);

    const isMobile = testInfo.project.name.includes("mobile");
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    const screenshotDir = resolveScreenshotDir();
    const admin = createAdminSupabase();
    const ts = `${Date.now()}-${isMobile ? "m" : "d"}`;

    const adminEmail = `e2e-119-admin-${ts}@ledgersplit.test`;
    const marcusEmail = `e2e-119-marcus-${ts}@ledgersplit.test`;
    const sarahEmail = `e2e-119-sarah-${ts}@ledgersplit.test`;

    const [adminUser, marcusUser, sarahUser] = await Promise.all([
      ensureE2EUser(adminEmail, "Jordan Doe"),
      ensureE2EUser(marcusEmail, "Marcus Kim"),
      ensureE2EUser(sarahEmail, "Sarah Chen"),
    ]);
    createdUserIds.push(adminUser.id, marcusUser.id, sarahUser.id);

    await admin
      .from("users")
      .update({
        display_currency: "USD",
        base_currency: "USD",
        personal_share_cap_cents: 160000,
      })
      .eq("id", adminUser.id);
    await admin.from("user_settings").upsert(
      {
        user_id: adminUser.id,
        auto_include_in_expenses: true,
      },
      { onConflict: "user_id" },
    );

    // Seed Sarah's multi-handle payout destinations (Venmo default + Zelle + Cash App)
    const sarahVenmoId = crypto.randomUUID();
    const sarahZelleId = crypto.randomUUID();
    const sarahCashAppId = crypto.randomUUID();
    const { error: hdlErr } = await admin.from("settlement_handles").insert([
      {
        id: sarahZelleId,
        user_id: sarahUser.id,
        provider: "ZELLE",
        handle: `sarah-${ts}@ledgersplit.test`,
        display_note: "Chase Zelle",
        is_default: false,
      },
      {
        id: sarahVenmoId,
        user_id: sarahUser.id,
        provider: "VENMO",
        handle: `@sarah-v2-${ts}`,
        display_note: "Primary Venmo",
        is_default: true,
      },
      {
        id: sarahCashAppId,
        user_id: sarahUser.id,
        provider: "CASH_APP",
        handle: `$sarahv2${Date.now() % 10000}`,
        display_note: "Backup Cash App",
        is_default: false,
      },
    ]);
    if (hdlErr) throw hdlErr;

    // Seed 4 groups covering USD rollup, EUR base_currency, Shares + receipt policy gate, and Archive/Restore/Delete
    const usdGroupId = crypto.randomUUID();
    const eurGroupId = crypto.randomUUID();
    const policyGroupId = crypto.randomUUID();
    const archiveGroupId = crypto.randomUUID();
    const inviteToken = `tok-119-usd-${ts}`;
    const usdSlug = `e2e-119-usd-${ts}`;

    const { error: grpErr } = await admin.from("groups").insert([
      {
        id: usdGroupId,
        name: `[E2E] Apartment 4B Shared`,
        slug: usdSlug,
        group_type: "RESIDENTIAL",
        category: "HOME",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 300000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        invite_token: inviteToken,
        invite_token_version: 1,
        created_by: adminUser.id,
      },
      {
        id: eurGroupId,
        name: `[E2E] Lisbon Retreat`,
        slug: `e2e-119-eur-${ts}`,
        group_type: "TRIP",
        category: "TRIP",
        status: "ACTIVE",
        base_currency: "EUR",
        split_mode: "EQUAL",
        operational_budget_cents: 100000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 15,
        invite_token: `tok-119-eur-${ts}`,
        invite_token_version: 1,
        created_by: adminUser.id,
      },
      {
        id: policyGroupId,
        name: `[E2E] Policy Guard Group`,
        slug: `e2e-119-policy-${ts}`,
        group_type: "RESIDENTIAL",
        category: "UTILITIES",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "SHARES",
        operational_budget_cents: 200000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        invite_token: `tok-119-pol-${ts}`,
        invite_token_version: 1,
        created_by: adminUser.id,
      },
      {
        id: archiveGroupId,
        name: `[E2E] Archive Lifecycle Group`,
        slug: `e2e-119-arch-${ts}`,
        group_type: "TRIP",
        category: "OTHER",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        operational_budget_cents: 50000,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        invite_token: `tok-119-arch-${ts}`,
        invite_token_version: 1,
        created_by: adminUser.id,
      },
    ]);
    if (grpErr) throw grpErr;
    createdGroupIds.push(usdGroupId, eurGroupId, policyGroupId, archiveGroupId);

    const { error: settingsErr } = await admin.from("group_settings").upsert(
      [
        {
          group_id: usdGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          auto_settle_on_reset: true,
        },
        {
          group_id: eurGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          auto_settle_on_reset: true,
        },
        {
          group_id: policyGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: true,
          auto_settle_on_reset: true,
        },
        {
          group_id: archiveGroupId,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
          auto_settle_on_reset: false,
        },
      ],
      { onConflict: "group_id" },
    );
    if (settingsErr) throw settingsErr;

    const { error: memErr } = await admin.from("group_members").insert([
      { group_id: usdGroupId, user_id: adminUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: usdGroupId, user_id: marcusUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: eurGroupId, user_id: adminUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: eurGroupId, user_id: sarahUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: policyGroupId, user_id: adminUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 50, share_units: 2 },
      { group_id: policyGroupId, user_id: marcusUser.id, role: "MEMBER", status: "ACTIVE", share_percentage: 50, share_units: 1 },
      { group_id: archiveGroupId, user_id: adminUser.id, role: "ADMIN", status: "ACTIVE", share_percentage: 100, share_units: 1 },
    ]);
    if (memErr) throw memErr;

    const usdExpId = crypto.randomUUID();
    const { error: expErr } = await admin.from("expenses").insert([
      {
        id: crypto.randomUUID(),
        group_id: usdGroupId,
        created_by: adminUser.id,
        paid_by: adminUser.id,
        description: "October Baseline Utilities",
        category: "Utilities",
        expense_date: "2026-10-12T12:00:00.000Z",
        amount_cents: 40000,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: adminUser.id, share_cents: 20000 },
          { user_id: marcusUser.id, share_cents: 20000 },
        ],
        is_locked: false,
      },
      {
        id: usdExpId,
        group_id: usdGroupId,
        created_by: adminUser.id,
        paid_by: adminUser.id,
        description: "Whole Foods Market",
        category: "Groceries",
        expense_date: "2026-11-26T19:42:00.000Z",
        amount_cents: 60000, // Marcus owes Jordan $300.00 (+$200 Oct = +$500.00)
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: adminUser.id, share_cents: 30000 },
          { user_id: marcusUser.id, share_cents: 30000 },
        ],
        is_locked: false,
      },
      {
        id: crypto.randomUUID(),
        group_id: eurGroupId,
        created_by: sarahUser.id,
        paid_by: sarahUser.id,
        description: "Lisbon Boutique Hotel",
        category: "Travel",
        expense_date: "2026-11-20T14:00:00.000Z",
        amount_cents: 20000, // €200.00 -> Jordan owes Sarah €100.00
        currency: "EUR",
        split_method: "EQUAL",
        split_breakdown: [
          { user_id: adminUser.id, share_cents: 10000 },
          { user_id: sarahUser.id, share_cents: 10000 },
        ],
        is_locked: false,
      },
    ]);
    if (expErr) throw expErr;

    for (const gid of [usdGroupId, eurGroupId, policyGroupId, archiveGroupId]) {
      const { error: rmErr } = await admin.rpc("recompute_group_read_models", {
        p_group_id: gid,
      });
      if (rmErr) throw rmErr;
    }

    await authenticateContextAsUser(context, resolvedBaseUrl, adminEmail);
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
    }, adminUser.id);

    // -------------------------------------------------------------------------
    // 1. Dashboard Overview v2: Display Currency rollup, Peer Balances, Recent Tx
    // -------------------------------------------------------------------------
    await page.goto("/dashboard?group=all&cycle=2026-11", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Dashboard Overview", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, "dashboard-all-groups");

    // Clean removal assertions
    await expect(page.getByText("Live Sync")).toHaveCount(0);
    await expect(page.getByText("SHARED", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Filter dashboard by group")).toHaveCount(0);
    await expect(page.getByRole("switch", { name: /Simplify/i })).toHaveCount(0);

    // All Groups rolls up into User.display_currency (USD $)
    await expect(page.getByTestId("kpi-net-settlement-balance")).toContainText("$");
    await expect(page.getByTestId("kpi-total-spent")).toContainText("TOTAL SPENT (NOV 2026)");
    await expect(page.getByTestId("kpi-total-spent")).toContainText("BUDGET UTILIZATION:");
    await expect(page.getByTestId("kpi-you-owe")).toContainText("Next auto-reconciliation:");
    await expect(page.getByTestId("category-breakdown-card")).toContainText("Cycle: Nov 1-30");

    // Capture desktop/mobile verification screenshot
    await page.screenshot({
      path: path.join(
        screenshotDir,
        isMobile ? "issue-119-mobile.png" : "issue-119-desktop.png",
      ),
      fullPage: false,
    });

    // Click row in Recent Shared Transactions -> Split Details dialog opens
    const txCard = page.getByTestId("recent-shared-transactions-card");
    await expect(txCard.getByTestId("view-all-expenses-link")).toHaveAttribute(
      "href",
      "/expenses?group=all&cycle=2026-11",
    );
    await txCard.getByTestId(`dashboard-tx-row-${usdExpId}`).click();
    const splitDialog = page.getByRole("dialog", { name: "Whole Foods Market" });
    await expect(splitDialog).toBeVisible();
    await splitDialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(splitDialog).toHaveCount(0);

    // Multi-Handle RecordSettlementModal from Peer Balances "Settle now"
    const peerCard = page.getByTestId("peer-balances-card");
    const remindBtn = peerCard.getByRole("button", {
      name: "Remind Marcus Kim",
      exact: true,
    });
    await expect(remindBtn).toBeVisible();
    await expect(remindBtn).toHaveText("Remind");
    await peerCard.getByRole("button", { name: "Settle now", exact: true }).click();
    const settleDialog = page.getByRole("dialog", { name: "Record Settlement" });
    await expect(settleDialog).toBeVisible();
    await expect(
      settleDialog.getByTestId("recipient-settlement-tag"),
    ).toContainText(`@sarah-v2-${ts}`);

    // Switch handle to Zelle, record partial payment (€50.00), and verify DB persistence
    await settleDialog.getByRole("button", { name: /Settlement Handle/i }).click();
    await settleDialog
      .getByRole("option", { name: new RegExp(`Zelle · sarah-${ts}@ledgersplit\\.test`, "i") })
      .click();
    await settleDialog.getByLabel(/Settlement Amount/i).fill("50.00");
    await settleDialog.getByRole("button", { name: /Mark as Settled/i }).click();
    await expect(settleDialog).toHaveCount(0);

    const { data: eurSettlements } = await admin
      .from("settlements")
      .select("amount_cents, payment_rail, settlement_handle_id")
      .eq("group_id", eurGroupId);
    expect(eurSettlements).toHaveLength(1);
    expect(eurSettlements?.[0]).toMatchObject({
      amount_cents: 5000,
      payment_rail: "ZELLE",
      settlement_handle_id: sarahZelleId,
    });

    // Single-group EUR view shows figures strictly in EUR (€)
    await page.goto(`/dashboard?group=${eurGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("kpi-total-spent")).toContainText("€200.00");
    await expect(page.getByTestId("kpi-you-owe")).toContainText("-€50.00");
    await assertNoHorizontalOverflow(page, "dashboard-single-eur-group");

    // -------------------------------------------------------------------------
    // 2. Expenses Ledger v2 + Shares Split & Receipt Policy Gate (> $100)
    // -------------------------------------------------------------------------
    await page.goto(`/expenses?group=${policyGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: "Expenses Ledger", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("tab", { name: "Recurring" })).toHaveCount(0);
    await assertNoHorizontalOverflow(page, "expenses-ledger");

    // Open TopBar + Add Expense modal (scoped to banner to avoid empty-table CTA collision)
    await page
      .getByRole("banner")
      .getByRole("button", { name: "Add Expense", exact: true })
      .click();
    const addDialog = page.getByRole("dialog", { name: "Add Expense", exact: true });
    await expect(addDialog).toBeVisible();

    await addDialog.getByLabel(/Merchant \/ Description/i).fill("Shared Ski Chalet");
    await addDialog.getByLabel(/^Amount/i).fill("120.00");
    await addDialog.getByRole("tab", { name: "Shares", exact: true }).click();

    // Receipt policy gate blocks submit until receipt is uploaded for > $100
    await expect(addDialog.getByTestId("required-receipt-section")).toBeVisible();
    const submitExpenseBtn = addDialog.getByRole("button", {
      name: "Add Expense ($120.00)",
      exact: true,
    });
    await expect(submitExpenseBtn).toBeDisabled();

    await addDialog
      .getByLabel("Upload receipt file", { exact: true })
      .setInputFiles({
        name: "chalet-receipt.png",
        mimeType: "image/png",
        buffer: ONE_PIXEL_PNG,
      });

    await expect(submitExpenseBtn).toBeEnabled({ timeout: 10_000 });
    await submitExpenseBtn.click();
    await expect(addDialog).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText("Shared Ski Chalet", { exact: true })).toBeVisible({ timeout: 10_000 });

    // -------------------------------------------------------------------------
    // 3. Auto-settle Cycle Close + Split Groups Archive / Restore / Delete
    // -------------------------------------------------------------------------
    const closeRes = await page.request.post(
      `/api/groups/${encodeURIComponent(usdGroupId)}/billing-cycles/close`,
      {
        data: { cycle: "2026-10" },
      },
    );
    expect(closeRes.status()).toBeLessThan(300);

    await page.goto("/split-groups?group=all&cycle=2026-11", {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: "Split Groups", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, "split-groups-active");

    // Archive -> Restore -> Archive -> Delete $0.00 group
    const archiveCard = page.getByTestId(`group-card-${archiveGroupId}`);
    await expect(archiveCard).toBeVisible();
    await archiveCard
      .getByRole("button", {
        name: "Actions for [E2E] Archive Lifecycle Group",
        exact: true,
      })
      .click();
    await page.getByRole("menuitem", { name: "Archive Group", exact: true }).click();
    const archiveConfirm = page.getByRole("dialog", {
      name: "Archive [E2E] Archive Lifecycle Group?",
      exact: true,
    });
    await expect(archiveConfirm).toBeVisible();
    await archiveConfirm
      .getByRole("button", { name: "Archive Group", exact: true })
      .click();
    await expect(archiveConfirm).toHaveCount(0);

    // Switch to Archived view and Restore
    await page.getByRole("tab", { name: /^Archived \(/ }).click();
    const archivedCard = page.getByTestId(`archived-group-card-${archiveGroupId}`);
    await expect(archivedCard).toBeVisible();
    await assertNoHorizontalOverflow(page, "split-groups-archived");
    await archivedCard
      .getByRole("button", { name: "Restore Group", exact: true })
      .click();

    await page.getByRole("tab", { name: /^Active \(/ }).click();
    await expect(page.getByTestId(`group-card-${archiveGroupId}`)).toBeVisible();

    // Archive again & Permanently Delete ($0.00 balance)
    await page
      .getByTestId(`group-card-${archiveGroupId}`)
      .getByRole("button", {
        name: "Actions for [E2E] Archive Lifecycle Group",
        exact: true,
      })
      .click();
    await page.getByRole("menuitem", { name: "Archive Group", exact: true }).click();
    const archiveConfirm2 = page.getByRole("dialog", {
      name: "Archive [E2E] Archive Lifecycle Group?",
      exact: true,
    });
    await archiveConfirm2
      .getByRole("button", { name: "Archive Group", exact: true })
      .click();
    await expect(archiveConfirm2).toHaveCount(0);

    await page.getByRole("tab", { name: /^Archived \(/ }).click();
    await page
      .getByTestId(`archived-group-card-${archiveGroupId}`)
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    const deleteConfirm = page.getByRole("dialog", {
      name: "Delete [E2E] Archive Lifecycle Group?",
      exact: true,
    });
    await expect(deleteConfirm).toBeVisible();
    await deleteConfirm
      .getByRole("button", { name: "Delete Group", exact: true })
      .click();
    await expect(deleteConfirm).toHaveCount(0);
    await expect(
      page.getByTestId(`archived-group-card-${archiveGroupId}`),
    ).toHaveCount(0);

    // -------------------------------------------------------------------------
    // 4. Settings v2 overflow & clean removal check
    // -------------------------------------------------------------------------
    await page.goto("/settings?group=all&cycle=2026-11", {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("500 MB")).toHaveCount(0);
    await assertNoHorizontalOverflow(page, "settings");

    // -------------------------------------------------------------------------
    // 5. Auth (/login) & Join (/join/[slug]?token=...) overflow & smoke check
    // -------------------------------------------------------------------------
    const guestContext = await browser.newContext({
      viewport: isMobile
        ? { width: 375, height: 812 }
        : { width: 1280, height: 800 },
    });
    try {
      const guestPage = await guestContext.newPage();
      const guestGuard = attachErrorGuard(guestPage);
      await guestPage.goto(`${resolvedBaseUrl}/login`, {
        waitUntil: "networkidle",
      });
      await assertNoHorizontalOverflow(guestPage, "login");
      await guestPage.goto(
        `${resolvedBaseUrl}/join/${encodeURIComponent(usdSlug)}?token=${encodeURIComponent(inviteToken)}`,
        { waitUntil: "networkidle" },
      );
      await assertNoHorizontalOverflow(guestPage, "join-invite");
      guestGuard.assertNoErrors();
      guestGuard.detach();
    } finally {
      await guestContext.close();
    }

    errorGuard.assertNoErrors();
  });
});
