import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const DEMO_PASSWORD = "LedgerSplitDemo!2026";

const DEMO_USERS = [
  {
    email: "demo@ledgersplit.test",
    full_name: "Jordan Doe",
    timezone: "America/Los_Angeles",
    base_currency: "USD",
    display_currency: "USD",
    handles: [
      {
        provider: "VENMO",
        handle: "@jordan-doe",
        display_note: "Primary Venmo",
        is_default: true,
      },
      {
        provider: "ZELLE",
        handle: "demo@ledgersplit.test",
        display_note: "Zelle email",
        is_default: false,
      },
    ],
  },
  {
    email: "demo-marcus@ledgersplit.test",
    full_name: "Marcus Kim",
    timezone: "America/Los_Angeles",
    base_currency: "USD",
    display_currency: "USD",
    handles: [
      {
        provider: "VENMO",
        handle: "@marcus-kim",
        display_note: "Venmo",
        is_default: true,
      },
    ],
  },
  {
    email: "demo-sarah@ledgersplit.test",
    full_name: "Sarah Chen",
    timezone: "America/New_York",
    base_currency: "USD",
    display_currency: "USD",
    handles: [
      {
        provider: "ZELLE",
        handle: "demo-sarah@ledgersplit.test",
        display_note: "Zelle",
        is_default: true,
      },
    ],
  },
  {
    email: "demo-alex@ledgersplit.test",
    full_name: "Alex Lee",
    timezone: "America/Chicago",
    base_currency: "USD",
    display_currency: "USD",
    handles: [
      {
        provider: "CASH_APP",
        handle: "$alexlee",
        display_note: "Cash App",
        is_default: true,
      },
    ],
  },
];

const DEMO_EMAILS = DEMO_USERS.map((u) => u.email);
const DEMO_GROUP_SLUGS = [
  "demo-apt-4b",
  "demo-cabin-crew",
  "demo-iceland-trip",
  "demo-lunch-club",
  "demo-ski-2025",
];

function loadEnvLocal() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), ".env.local"),
    resolve(__dirname, "..", ".env.local"),
  ];

  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue;
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
    break;
  }
}

function currentMonthDate(targetDay, hour = 12) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const maxDay = Math.max(1, now.getUTCDate());
  const clampedDay = Math.max(1, Math.min(targetDay, maxDay));
  const dt = new Date(Date.UTC(year, month, clampedDay, hour, 0, 0, 0));
  if (dt.getTime() > now.getTime()) {
    return new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  }
  return dt.toISOString();
}

function afterTimestamp(baseIso, offsetMs = 60 * 60 * 1000) {
  const baseMs = new Date(baseIso).getTime();
  const cappedMs = Math.min(Date.now() - 1000, baseMs + offsetMs);
  return new Date(Math.max(baseMs + 1000, cappedMs)).toISOString();
}

function currentMonthBounds() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 0));
  return {
    periodStart: start.toISOString().slice(0, 10),
    periodEnd: end.toISOString().slice(0, 10),
  };
}

async function withRetry(fn, { attempts = 3, delayMs = 750 } = {}) {
  let lastError;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (i < attempts) {
        await new Promise((r) => setTimeout(r, delayMs * i));
      }
    }
  }
  throw lastError;
}

function formatError(err) {
  if (!err) return "Unknown error";
  const msg = err.message ?? String(err);
  const cause = err.cause?.code || err.cause?.message;
  return cause ? `${msg} (${cause})` : msg;
}

async function listAllAuthUsers(supabase) {
  const users = [];
  let page = 1;
  const perPage = 200;
  while (true) {
    const { data, error } = await withRetry(async () => {
      const res = await supabase.auth.admin.listUsers({
        page,
        perPage,
      });
      if (
        res.error &&
        /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(res.error.message)
      ) {
        throw res.error;
      }
      return res;
    });
    if (error) {
      throw new Error(`Failed to list auth users: ${formatError(error)}`);
    }
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }
  return users;
}

async function resetDemoData(supabase) {
  console.log(
    "Resetting scoped demo data (demo-* groups and demo*@ledgersplit.test users)...",
  );

  // 1. Delete demo-* groups first (cascades to expenses, settlements, members, cycles, logs, notifications)
  const { data: existingGroups, error: groupFetchErr } = await supabase
    .from("groups")
    .select("id, slug")
    .in("slug", DEMO_GROUP_SLUGS);

  if (groupFetchErr) {
    throw new Error(`Failed to query demo groups: ${groupFetchErr.message}`);
  }

  let deletedGroupCount = 0;
  let hasLockedGroup = false;

  for (const group of existingGroups ?? []) {
    const { error: groupDelErr } = await supabase
      .from("groups")
      .delete()
      .eq("id", group.id);
    if (groupDelErr) {
      if (groupDelErr.message.includes("Locked expenses are immutable")) {
        hasLockedGroup = true;
        console.warn(
          `  Skipped deleting ${group.slug} (contains locked expenses protected by DB immutability trigger).`,
        );
        continue;
      }
      throw new Error(
        `Failed to delete demo group ${group.slug}: ${groupDelErr.message}`,
      );
    }
    deletedGroupCount += 1;
  }
  console.log(`  Deleted ${deletedGroupCount} demo group(s).`);

  // 2. Delete scoped demo auth users (cascades to public.users, user_settings, & settlement_handles)
  if (!hasLockedGroup) {
    const allUsers = await listAllAuthUsers(supabase);
    const demoAuthUsers = allUsers.filter(
      (u) => u.email && DEMO_EMAILS.includes(u.email.toLowerCase()),
    );

    let deletedUserCount = 0;
    for (const user of demoAuthUsers) {
      const { error: delErr } = await supabase.auth.admin.deleteUser(user.id);
      if (delErr) {
        throw new Error(
          `Failed to delete demo auth user ${user.email}: ${delErr.message}`,
        );
      }
      deletedUserCount += 1;
    }
    console.log(`  Deleted ${deletedUserCount} demo user(s).`);
  } else {
    console.log(
      "  Kept demo user accounts referenced by locked demo group(s).",
    );
  }
}

async function ensureDemoUsers(supabase) {
  const allUsers = await listAllAuthUsers(supabase);
  const byEmail = new Map(
    allUsers.filter((u) => u.email).map((u) => [u.email.toLowerCase(), u]),
  );

  const userMap = new Map();

  for (const spec of DEMO_USERS) {
    const existing = byEmail.get(spec.email.toLowerCase());
    let userId;

    if (existing) {
      const { data, error } = await supabase.auth.admin.updateUserById(
        existing.id,
        {
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: { full_name: spec.full_name },
        },
      );
      if (error) {
        throw new Error(
          `Failed to update demo user ${spec.email}: ${error.message}`,
        );
      }
      userId = data.user.id;
    } else {
      const { data, error } = await supabase.auth.admin.createUser({
        email: spec.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
        user_metadata: { full_name: spec.full_name },
      });
      if (error) {
        throw new Error(
          `Failed to create demo user ${spec.email}: ${error.message}`,
        );
      }
      userId = data.user.id;
    }

    const { error: upsertErr } = await supabase.from("users").upsert(
      {
        id: userId,
        full_name: spec.full_name,
        email: spec.email,
        timezone: spec.timezone,
        base_currency: spec.base_currency,
        display_currency: spec.display_currency,
      },
      { onConflict: "id" },
    );

    if (upsertErr) {
      throw new Error(
        `Failed to upsert public.users for ${spec.email}: ${upsertErr.message}`,
      );
    }

    const { error: userSettingsErr } = await supabase
      .from("user_settings")
      .upsert(
        {
          user_id: userId,
          auto_include_in_expenses: true,
          notification_prefs: {
            new_expense_added: true,
            settlement_recorded: true,
            cycle_close_reminder: true,
            monthly_summary_digest: true,
          },
        },
        { onConflict: "user_id" },
      );

    if (userSettingsErr) {
      throw new Error(
        `Failed to upsert public.user_settings for ${spec.email}: ${userSettingsErr.message}`,
      );
    }

    // Seed settlement_handles idempotently
    const { data: existingHandles, error: handleFetchErr } = await supabase
      .from("settlement_handles")
      .select("id, provider, is_default")
      .eq("user_id", userId);

    if (handleFetchErr) {
      throw new Error(
        `Failed to fetch settlement_handles for ${spec.email}: ${handleFetchErr.message}`,
      );
    }

    const existingProviders = new Set(
      (existingHandles ?? []).map((h) => h.provider),
    );
    const hasDefault = (existingHandles ?? []).some((h) => h.is_default);

    const handlesToInsert = spec.handles
      .filter((h) => !existingProviders.has(h.provider))
      .map((h) => ({
        user_id: userId,
        provider: h.provider,
        handle: h.handle,
        display_note: h.display_note,
        is_default: hasDefault ? false : h.is_default,
      }));

    if (handlesToInsert.length > 0) {
      const { error: handleInsertErr } = await supabase
        .from("settlement_handles")
        .insert(handlesToInsert);
      if (handleInsertErr) {
        throw new Error(
          `Failed to insert settlement_handles for ${spec.email}: ${handleInsertErr.message}`,
        );
      }
    }

    userMap.set(spec.email, userId);
  }

  return userMap;
}

async function syncGroupExpenseReports(supabase, groupId) {
  const { data: activeExpenses, error: fetchErr } = await supabase
    .from("expenses")
    .select(
      "id, group_id, expense_date, description, category, paid_by, amount_cents, currency, split_method, is_locked",
    )
    .eq("group_id", groupId)
    .is("deleted_at", null);

  if (fetchErr) {
    throw new Error(
      `Failed to fetch expenses for expense_reports sync: ${fetchErr.message}`,
    );
  }

  if (activeExpenses && activeExpenses.length > 0) {
    const reportRows = activeExpenses.map((e) => ({
      expense_id: e.id,
      group_id: e.group_id,
      cycle_slug: String(e.expense_date).slice(0, 7),
      expense_date: e.expense_date,
      description: e.description,
      category: e.category,
      paid_by: e.paid_by,
      amount_cents: e.amount_cents,
      currency: e.currency,
      split_method: e.split_method,
      is_locked: e.is_locked,
      synced_at: new Date().toISOString(),
    }));

    const { error: upsertErr } = await supabase
      .from("expense_reports")
      .upsert(reportRows, { onConflict: "expense_id" });

    if (upsertErr) {
      throw new Error(
        `Failed to upsert expense_reports for group ${groupId}: ${upsertErr.message}`,
      );
    }
  }

  const { data: claimedEvents, error: claimErr } = await supabase.rpc(
    "claim_report_outbox_batch",
    { p_batch_size: 500, p_lease_timeout_seconds: 300 },
  );

  if (claimErr) {
    throw new Error(`Failed to claim report_outbox batch: ${claimErr.message}`);
  }

  if (claimedEvents && claimedEvents.length > 0) {
    const claimedIds = claimedEvents.map((ev) => ev.id);
    const { error: ackErr } = await supabase
      .from("report_outbox")
      .update({
        status: "PROCESSED",
        processed_at: new Date().toISOString(),
      })
      .in("id", claimedIds);

    if (ackErr) {
      throw new Error(
        `Failed to mark report_outbox rows PROCESSED: ${ackErr.message}`,
      );
    }
  }
}

async function main() {
  loadEnvLocal();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment or .env.local.",
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const isReset = process.argv.includes("--reset");
  if (isReset) {
    await resetDemoData(supabase);
  }

  const userMap = await ensureDemoUsers(supabase);
  const userByEmail = Object.fromEntries(userMap);
  const jordanId = userByEmail["demo@ledgersplit.test"];
  const marcusId = userByEmail["demo-marcus@ledgersplit.test"];
  const sarahId = userByEmail["demo-sarah@ledgersplit.test"];
  const alexId = userByEmail["demo-alex@ledgersplit.test"];

  const { periodStart, periodEnd } = currentMonthBounds();
  const aptRentDate = currentMonthDate(1, 9);

  const groupSpecs = [
    {
      slug: "demo-apt-4b",
      name: "Apartment 4B Shared",
      group_type: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      split_mode: "PERCENTAGE",
      operational_budget_cents: 450000,
      members: [
        {
          user_id: jordanId,
          role: "ADMIN",
          share_percentage: 40.0,
          share_units: 1.0,
        },
        {
          user_id: marcusId,
          role: "MEMBER",
          share_percentage: 35.0,
          share_units: 1.0,
        },
        {
          user_id: sarahId,
          role: "MEMBER",
          share_percentage: 25.0,
          share_units: 1.0,
        },
      ],
      billingCycle: {
        period_start: periodStart,
        period_end: periodEnd,
        status: "OPEN",
      },
      expenses: [
        {
          paid_by: jordanId,
          created_by: jordanId,
          description: "Monthly Apartment Rent",
          category: "Utilities",
          expense_date: aptRentDate,
          amount_cents: 240000,
          split_method: "PERCENTAGE",
          split_breakdown: [
            { user_id: jordanId, share_cents: 96000, percentage: 40 },
            { user_id: marcusId, share_cents: 84000, percentage: 35 },
            { user_id: sarahId, share_cents: 60000, percentage: 25 },
          ],
        },
        {
          paid_by: marcusId,
          created_by: marcusId,
          description: "ConEd Electric & Gas",
          category: "Utilities",
          expense_date: currentMonthDate(4, 14),
          amount_cents: 18000,
          split_method: "PERCENTAGE",
          split_breakdown: [
            { user_id: jordanId, share_cents: 7200, percentage: 40 },
            { user_id: marcusId, share_cents: 6300, percentage: 35 },
            { user_id: sarahId, share_cents: 4500, percentage: 25 },
          ],
        },
        {
          paid_by: sarahId,
          created_by: sarahId,
          description: "Whole Foods Weekly Groceries",
          category: "Groceries",
          expense_date: currentMonthDate(7, 18),
          amount_cents: 21000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 7000 },
            { user_id: marcusId, share_cents: 7000 },
            { user_id: sarahId, share_cents: 7000 },
          ],
        },
        {
          paid_by: jordanId,
          created_by: jordanId,
          description: "Cleaning & Paper Supplies",
          category: "Supplies",
          expense_date: currentMonthDate(10, 11),
          amount_cents: 6600,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 2200 },
            { user_id: marcusId, share_cents: 2200 },
            { user_id: sarahId, share_cents: 2200 },
          ],
        },
      ],
      revision: {
        targetDescription: "Whole Foods Weekly Groceries",
        actor_id: sarahId,
        description: "Whole Foods & Produce Groceries",
      },
      settlements: [
        {
          payer_id: marcusId,
          recipient_id: jordanId,
          amount_cents: 30000,
          payment_rail: "VENMO",
          settled_at: afterTimestamp(aptRentDate, 60 * 60 * 1000),
        },
      ],
      adjustment: {
        targetDescription: "Monthly Apartment Rent",
        actor_id: jordanId,
        paid_by: jordanId,
        reason: "Water & trash pass-through credit",
        delta_cents: -4000,
        split_method: "PERCENTAGE",
        split_breakdown: [
          { user_id: jordanId, share_cents: -1600, percentage: 40 },
          { user_id: marcusId, share_cents: -1400, percentage: 35 },
          { user_id: sarahId, share_cents: -1000, percentage: 25 },
        ],
      },
    },
    {
      slug: "demo-cabin-crew",
      name: "Weekend Cabin Crew",
      group_type: "TRIP",
      category: "TRIP",
      status: "ACTIVE",
      split_mode: "EQUAL",
      operational_budget_cents: 240000,
      members: [
        {
          user_id: jordanId,
          role: "ADMIN",
          share_percentage: 25.0,
          share_units: 1.0,
        },
        {
          user_id: marcusId,
          role: "MEMBER",
          share_percentage: 25.0,
          share_units: 1.0,
        },
        {
          user_id: sarahId,
          role: "MEMBER",
          share_percentage: 25.0,
          share_units: 1.0,
        },
        {
          user_id: alexId,
          role: "MEMBER",
          share_percentage: 25.0,
          share_units: 1.0,
        },
      ],
      expenses: [
        {
          paid_by: marcusId,
          created_by: marcusId,
          description: "Lakefront Cabin Rental",
          category: "Travel",
          expense_date: currentMonthDate(5, 10),
          amount_cents: 80000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 20000 },
            { user_id: marcusId, share_cents: 20000 },
            { user_id: sarahId, share_cents: 20000 },
            { user_id: alexId, share_cents: 20000 },
          ],
        },
        {
          paid_by: jordanId,
          created_by: jordanId,
          description: "Campfire & Snacks Run",
          category: "Groceries",
          expense_date: currentMonthDate(6, 15),
          amount_cents: 12000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 3000 },
            { user_id: marcusId, share_cents: 3000 },
            { user_id: sarahId, share_cents: 3000 },
            { user_id: alexId, share_cents: 3000 },
          ],
        },
        {
          paid_by: alexId,
          created_by: alexId,
          description: "Board Games & Streaming",
          category: "Entertainment",
          expense_date: currentMonthDate(8, 20),
          amount_cents: 8400,
          split_method: "EXACT",
          split_breakdown: [
            { user_id: jordanId, share_cents: 2400 },
            { user_id: marcusId, share_cents: 2000 },
            { user_id: sarahId, share_cents: 2000 },
            { user_id: alexId, share_cents: 2000 },
          ],
        },
      ],
      settlements: [],
    },
    {
      slug: "demo-iceland-trip",
      name: "Iceland Roadtrip",
      group_type: "TRIP",
      category: "TRIP",
      status: "ACTIVE",
      split_mode: "SHARES",
      operational_budget_cents: 600000,
      members: [
        {
          user_id: jordanId,
          role: "ADMIN",
          share_percentage: 33.34,
          share_units: 2.0,
        },
        {
          user_id: sarahId,
          role: "MEMBER",
          share_percentage: 33.33,
          share_units: 1.0,
        },
        {
          user_id: alexId,
          role: "MEMBER",
          share_percentage: 33.33,
          share_units: 1.0,
        },
      ],
      expenses: [
        {
          paid_by: sarahId,
          created_by: sarahId,
          description: "4x4 Camper Van Rental",
          category: "Travel",
          expense_date: currentMonthDate(9, 11),
          amount_cents: 120000,
          split_method: "SHARES",
          split_breakdown: [
            { user_id: jordanId, share_cents: 60000, shares: 2 },
            { user_id: sarahId, share_cents: 30000, shares: 1 },
            { user_id: alexId, share_cents: 30000, shares: 1 },
          ],
        },
        {
          paid_by: alexId,
          created_by: alexId,
          description: "Blue Lagoon & Geothermal Passes",
          category: "Entertainment",
          expense_date: currentMonthDate(11, 16),
          amount_cents: 27000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 9000 },
            { user_id: sarahId, share_cents: 9000 },
            { user_id: alexId, share_cents: 9000 },
          ],
        },
        {
          paid_by: sarahId,
          created_by: sarahId,
          description: "Reykjavik Supermarket Provisions",
          category: "Groceries",
          expense_date: currentMonthDate(13, 17),
          amount_cents: 15000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 5000 },
            { user_id: sarahId, share_cents: 5000 },
            { user_id: alexId, share_cents: 5000 },
          ],
        },
      ],
      settlements: [],
    },
    {
      slug: "demo-lunch-club",
      name: "Friday Lunch Club",
      group_type: "RECURRING",
      category: "DINING",
      status: "ACTIVE",
      split_mode: "EQUAL",
      operational_budget_cents: 60000,
      members: [
        {
          user_id: jordanId,
          role: "ADMIN",
          share_percentage: 33.34,
          share_units: 1.0,
        },
        {
          user_id: marcusId,
          role: "MEMBER",
          share_percentage: 33.33,
          share_units: 1.0,
        },
        {
          user_id: alexId,
          role: "MEMBER",
          share_percentage: 33.33,
          share_units: 1.0,
        },
      ],
      expenses: [
        {
          paid_by: alexId,
          created_by: alexId,
          description: "Bistro Tacos & Drinks",
          category: "Dining",
          expense_date: currentMonthDate(14, 13),
          amount_cents: 9600,
          split_method: "EXACT",
          split_breakdown: [
            { user_id: jordanId, share_cents: 3600 },
            { user_id: marcusId, share_cents: 3000 },
            { user_id: alexId, share_cents: 3000 },
          ],
        },
        {
          paid_by: jordanId,
          created_by: jordanId,
          description: "Ramen House Team Lunch",
          category: "Dining",
          expense_date: currentMonthDate(15, 13),
          amount_cents: 9000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 3000 },
            { user_id: marcusId, share_cents: 3000 },
            { user_id: alexId, share_cents: 3000 },
          ],
        },
      ],
      settlements: [],
    },
    {
      slug: "demo-ski-2025",
      name: "2025 Ski Trip",
      group_type: "TRIP",
      category: "TRIP",
      status: "ARCHIVED",
      split_mode: "EQUAL",
      operational_budget_cents: 150000,
      members: [
        {
          user_id: jordanId,
          role: "ADMIN",
          share_percentage: 50.0,
          share_units: 1.0,
        },
        {
          user_id: marcusId,
          role: "MEMBER",
          share_percentage: 50.0,
          share_units: 1.0,
        },
      ],
      expenses: [
        {
          paid_by: jordanId,
          created_by: jordanId,
          description: "Lift Tickets & Gear Rental",
          category: "Travel",
          expense_date: currentMonthDate(2, 10),
          amount_cents: 40000,
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: jordanId, share_cents: 20000 },
            { user_id: marcusId, share_cents: 20000 },
          ],
        },
      ],
      settlements: [
        {
          payer_id: marcusId,
          recipient_id: jordanId,
          amount_cents: 20000,
          payment_rail: "VENMO",
          settled_at: currentMonthDate(2, 9),
        },
      ],
    },
  ];

  const { data: existingGroups, error: existingGroupErr } = await supabase
    .from("groups")
    .select("id, slug")
    .in("slug", DEMO_GROUP_SLUGS);

  if (existingGroupErr) {
    throw new Error(
      `Failed to check existing demo groups: ${existingGroupErr.message}`,
    );
  }

  const existingBySlug = new Map(
    (existingGroups ?? []).map((g) => [g.slug, g.id]),
  );

  const createdGroupIds = new Map();
  let createdCount = 0;
  let skippedCount = 0;

  for (const spec of groupSpecs) {
    const existingId = existingBySlug.get(spec.slug);
    if (existingId) {
      createdGroupIds.set(spec.slug, existingId);
      skippedCount += 1;
      continue;
    }

    const shouldArchiveAfter = spec.status === "ARCHIVED";

    const { data: groupRow, error: groupInsertErr } = await supabase
      .from("groups")
      .insert({
        name: spec.name,
        slug: spec.slug,
        group_type: spec.group_type,
        category: spec.category,
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: spec.split_mode,
        operational_budget_cents: spec.operational_budget_cents,
        billing_cycle_anchor_day: 1,
        cycle_reset_day: 1,
        created_by: jordanId,
      })
      .select("id")
      .single();

    if (groupInsertErr) {
      throw new Error(
        `Failed to create group ${spec.slug}: ${groupInsertErr.message}`,
      );
    }

    const groupId = groupRow.id;
    createdGroupIds.set(spec.slug, groupId);
    createdCount += 1;

    const { error: groupSettingsErr } = await supabase
      .from("group_settings")
      .insert({
        group_id: groupId,
        auto_settle_on_reset: true,
        allow_any_member_add_expense: true,
        require_receipt_over_100: false,
        send_cycle_close_reminders: true,
      });

    if (groupSettingsErr) {
      throw new Error(
        `Failed to create group_settings for ${spec.slug}: ${groupSettingsErr.message}`,
      );
    }

    const { error: memberErr } = await supabase.from("group_members").insert(
      spec.members.map((m) => ({
        group_id: groupId,
        user_id: m.user_id,
        role: m.role,
        status: "ACTIVE",
        share_percentage: m.share_percentage,
        share_units: m.share_units,
      })),
    );
    if (memberErr) {
      throw new Error(
        `Failed to add members to ${spec.slug}: ${memberErr.message}`,
      );
    }

    if (spec.billingCycle) {
      const { error: cycleErr } = await supabase.from("billing_cycles").insert({
        group_id: groupId,
        period_start: spec.billingCycle.period_start,
        period_end: spec.billingCycle.period_end,
        status: spec.billingCycle.status,
      });
      if (cycleErr) {
        throw new Error(
          `Failed to create billing cycle for ${spec.slug}: ${cycleErr.message}`,
        );
      }
    }

    const expenseIdByDescription = Object.create(null);
    for (const e of spec.expenses) {
      const { data: createdExpense, error: expErr } = await supabase.rpc(
        "create_expense_atomic",
        {
          p_group_id: groupId,
          p_actor_id: e.created_by,
          p_paid_by: e.paid_by,
          p_description: e.description,
          p_category: e.category,
          p_expense_date: e.expense_date,
          p_amount_cents: e.amount_cents,
          p_currency: "USD",
          p_split_method: e.split_method,
          p_split_breakdown: e.split_breakdown,
        },
      );
      if (expErr) {
        throw new Error(
          `Failed to create expense for ${spec.slug}: ${expErr.message}`,
        );
      }
      if (createdExpense?.id) {
        expenseIdByDescription[e.description] = createdExpense.id;
      }
    }

    if (spec.revision) {
      const targetExpenseId =
        expenseIdByDescription[spec.revision.targetDescription];
      if (targetExpenseId) {
        const { error: revErr } = await supabase.rpc("update_expense_atomic", {
          p_group_id: groupId,
          p_expense_id: targetExpenseId,
          p_actor_id: spec.revision.actor_id,
          p_description: spec.revision.description,
        });
        if (revErr) {
          throw new Error(
            `Failed to create expense revision for ${spec.slug}: ${revErr.message}`,
          );
        }
      }
    }

    for (const s of spec.settlements) {
      const { error: setErr } = await supabase.rpc("create_settlement_atomic", {
        p_group_id: groupId,
        p_actor_id: jordanId,
        p_payer_id: s.payer_id,
        p_recipient_id: s.recipient_id,
        p_amount_cents: s.amount_cents,
        p_currency: "USD",
        p_payment_rail: s.payment_rail,
        p_status: "CONFIRMED",
        p_settled_at: s.settled_at,
      });
      if (setErr) {
        throw new Error(
          `Failed to create settlement for ${spec.slug}: ${setErr.message}`,
        );
      }
    }

    if (spec.adjustment) {
      const targetExpenseId =
        expenseIdByDescription[spec.adjustment.targetDescription];
      if (targetExpenseId) {
        const { error: adjErr } = await supabase.rpc(
          "create_expense_adjustment_atomic",
          {
            p_group_id: groupId,
            p_expense_id: targetExpenseId,
            p_actor_id: spec.adjustment.actor_id,
            p_paid_by: spec.adjustment.paid_by,
            p_reason: spec.adjustment.reason,
            p_delta_cents: spec.adjustment.delta_cents,
            p_currency: "USD",
            p_split_method: spec.adjustment.split_method,
            p_split_breakdown: spec.adjustment.split_breakdown,
          },
        );
        if (adjErr) {
          throw new Error(
            `Failed to create expense adjustment for ${spec.slug}: ${adjErr.message}`,
          );
        }
      }
    }

    await syncGroupExpenseReports(supabase, groupId);

    const auditEntries = [
      {
        group_id: groupId,
        actor_id: jordanId,
        event_type: "GROUP_CREATED",
        summary: `${spec.name} created`,
        metadata: { slug: spec.slug },
      },
    ];

    if (shouldArchiveAfter) {
      auditEntries.push({
        group_id: groupId,
        actor_id: jordanId,
        event_type: "GROUP_ARCHIVED",
        summary: `${spec.name} archived after all balances settled`,
        metadata: { slug: spec.slug },
      });
    }

    const { error: auditErr } = await supabase
      .from("group_audit_logs")
      .insert(auditEntries);
    if (auditErr) {
      throw new Error(
        `Failed to insert audit logs for ${spec.slug}: ${auditErr.message}`,
      );
    }

    if (shouldArchiveAfter) {
      const { error: archiveErr } = await supabase
        .from("groups")
        .update({
          status: "ARCHIVED",
          archived_at: new Date().toISOString(),
          archived_by: jordanId,
        })
        .eq("id", groupId);
      if (archiveErr) {
        throw new Error(
          `Failed to archive group ${spec.slug}: ${archiveErr.message}`,
        );
      }
    }
  }

  // Seed 4 notifications for Jordan (idempotent via dedupe_key)
  const apt4bId = createdGroupIds.get("demo-apt-4b");
  const icelandId = createdGroupIds.get("demo-iceland-trip");
  const lunchId = createdGroupIds.get("demo-lunch-club");

  const notifications = [
    {
      user_id: jordanId,
      group_id: icelandId,
      actor_id: sarahId,
      type: "NEW_EXPENSE",
      title: "Sarah Chen added 4x4 Camper Van Rental",
      description: "Your share is $600.00 (2 shares) in Iceland Roadtrip.",
      delta_cents: -60000,
      currency: "USD",
      href: `/split-groups?group=${icelandId}`,
      is_read: false,
      dedupe_key: "demo-notif-camper-van",
    },
    {
      user_id: jordanId,
      group_id: apt4bId,
      actor_id: marcusId,
      type: "SETTLEMENT_CONFIRMATION",
      title: "Marcus Kim recorded a $300.00 payment",
      description: "Settled via Venmo in Apartment 4B Shared.",
      delta_cents: 30000,
      currency: "USD",
      href: `/split-groups?group=${apt4bId}`,
      is_read: false,
      dedupe_key: "demo-notif-marcus-settlement",
    },
    {
      user_id: jordanId,
      group_id: lunchId,
      actor_id: alexId,
      type: "NEW_EXPENSE",
      title: "Alex Lee added Bistro Tacos & Drinks",
      description: "Your exact share is $36.00 in Friday Lunch Club.",
      delta_cents: -3600,
      currency: "USD",
      href: `/split-groups?group=${lunchId}`,
      is_read: true,
      dedupe_key: "demo-notif-bistro-tacos",
    },
    {
      user_id: jordanId,
      group_id: apt4bId,
      actor_id: null,
      type: "CYCLE_CLOSE_REMINDER",
      title: "Monthly cycle closes soon for Apartment 4B Shared",
      description: "Review open balances before the 1st of the month.",
      delta_cents: null,
      currency: "USD",
      href: `/split-groups?group=${apt4bId}`,
      is_read: true,
      dedupe_key: "demo-notif-cycle-reminder",
    },
  ];

  const { data: existingNotifs, error: notifFetchErr } = await supabase
    .from("notifications")
    .select("dedupe_key")
    .eq("user_id", jordanId)
    .in(
      "dedupe_key",
      notifications.map((n) => n.dedupe_key),
    );

  if (notifFetchErr) {
    throw new Error(`Failed to check notifications: ${notifFetchErr.message}`);
  }

  const existingNotifKeys = new Set(
    (existingNotifs ?? []).map((n) => n.dedupe_key),
  );
  const notifsToInsert = notifications.filter(
    (n) => !existingNotifKeys.has(n.dedupe_key),
  );

  if (notifsToInsert.length > 0) {
    const { error: notifErr } = await supabase
      .from("notifications")
      .insert(notifsToInsert);
    if (notifErr) {
      throw new Error(`Failed to seed notifications: ${notifErr.message}`);
    }
  }

  console.log(
    `Demo seed complete: ${DEMO_USERS.length} users ensured, ${createdCount} group(s) created, ${skippedCount} existing group(s) skipped.`,
  );
}

function redactSensitive(message) {
  return String(message)
    .replaceAll(DEMO_PASSWORD, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(
      /eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
      "[REDACTED_JWT]",
    )
    .replace(/(password["']?\s*[:=]\s*["']?)[^"'\s,&]+/gi, "$1[REDACTED]");
}

main().catch((err) => {
  const detail = err instanceof Error ? err.message : String(err);
  console.error("Demo seed failed:", redactSensitive(detail));
  process.exit(1);
});
