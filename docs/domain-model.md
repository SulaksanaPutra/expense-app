# LedgerSplit Domain Model

## 1. Core Entities & Relationships

Canonical TypeScript entity definitions live unsuffixed in `src/types/<domain>.ts` (consumed by `src/types/database.ts`; see `docs/adr/0010-domain-entities-in-src-types.md`).

```
User (1) ────┬── (1) UserSetting
  │          ├──< SettlementHandle
  │          ├──< ReportTemplate
  │          ├──< Current Session (Sign out other devices)
  │          └──< GroupMember >──────── (1) Group ──── (1) GroupSetting
  │                                       │
  │                                       ├──< BillingCycle ── (1) GroupCycleSummary
  │                                       ├──< Expense ──┬──< ExpenseRevision
  │                                       │              └──< ExpenseAdjustment
  │                                       ├──< GroupInvite
  │                                       ├──< GroupBalance / GroupDebt
  └───────────────────────────────────────┴──< Settlement
```

### `User` (`users`)

- `id`: UUID (Supabase Auth user ID)
- `full_name`: string
- `email`: string (unique, managed via Google SSO / Email)
- `phone_number`: string (nullable, used for Zelle settlement identity & SMS reminders)
- `timezone`: string (IANA timezone, e.g., `America/Los_Angeles`)
- `display_currency`: ISO-4217 `VARCHAR(3)` (rollup currency for `All Groups` Dashboard & Expenses totals)
- `personal_share_cap_cents`: `BIGINT` (nullable, e.g., `160000` for `$1,600.00`)

### `UserSetting` (`user_settings`)

- `user_id`: UUID (primary key, references `User.id`)
- `auto_include_in_expenses`: boolean (default `true`; pre-selects user in new expense splits)
- `notification_prefs`: `{ new_expense_added: boolean, settlement_recorded: boolean, cycle_close_reminder: boolean, monthly_summary_digest: boolean }` (governs in-app notification preferences)
- `updated_at`: timestamp

### `SettlementHandle`

- `id`: UUID
- `user_id`: UUID (references `User.id`)
- `provider`: `'VENMO' | 'ZELLE' | 'CASH_APP' | 'PAYPAL' | 'WISE' | 'REVOLUT' | 'BANK_TRANSFER' | 'CUSTOM'`
- `handle`: string (username, phone number, email, `$cashtag`, IBAN/account, or custom payout tag)
- `display_note`: string (nullable, e.g., `"Personal Venmo"`)
- `is_default`: boolean (at most one default handle per user; pre-selected when peers settle up)
- `created_at`: timestamp

### `Group` (`groups`)

- `id`: UUID
- `name`: string (e.g., `Apartment 4B Shared`)
- `slug`: string (unique, e.g., `apt-4b-8x9k`)
- `group_type`: `'RESIDENTIAL' | 'TRIP' | 'RECURRING'` (structural group type alongside display `category`)
- `category`: `'HOME' | 'TRIP' | 'DINING' | 'UTILITIES' | 'OTHER'`
- `status`: `'ACTIVE' | 'NEEDS_RATIO_UPDATE' | 'ARCHIVED'`
- `archived_at`: timestamp (nullable)
- `base_currency`: ISO-4217 `VARCHAR(3)` (canonical currency for all ledger arithmetic in this group)
- `split_mode`: `'EQUAL' | 'PERCENTAGE' | 'SHARES' | 'CUSTOM'`
- `operational_budget_cents`: `BIGINT` (nullable, e.g., `400000`)
- `cycle_reset_day`: integer (`1..28`, default `1`)
- `invite_token`: raw UUID hex stored in DB (`invite_token_version` integer), used to mint and verify signed 14-day `/join/[slug]?token=...` invite link tokens (regenerable by Owner/Admin)

### `GroupSetting` (`group_settings`)

- `group_id`: UUID (primary key, references `Group.id`)
- `auto_settle_on_reset`: boolean (default `true`; when `true`, cycle reset auto-closes and auto-creates `SETTLEMENT` records)
- `allow_any_member_add_expense`: boolean (default `true`; when `false`, only `ADMIN`/`OWNER` can log expenses)
- `require_receipt_over_100`: boolean (default `false`; requires receipt attachment when `amount_cents > 10000`)
- `send_cycle_close_reminders`: boolean (default `true`; triggers in-app notification 48h prior to cycle cut-off)
- `updated_at`: timestamp

### `GroupMember`

- `group_id`: UUID
- `user_id`: UUID
- `role`: `'ADMIN' | 'MEMBER'` (`ADMIN` is displayed as `Owner` / `Primary Organizer` for group creator)
- `status`: `'ACTIVE' | 'FORMER_MEMBER'`
- `share_percentage`: numeric (`0..100`, sum of active members = `100.00` when `PERCENTAGE` / `CUSTOM` is active)
- `share_units`: numeric (`>= 0`, used when `split_mode = 'SHARES'`)
- `joined_at`: timestamp

### `GroupInvite`

- `id`: UUID
- `group_id`: UUID
- `invited_email`: string
- `invited_by`: UUID
- `token`: string (signed 14-day invite link token stored for `/join/[slug]?token=...` URL verification, distinct from `Group.invite_token` raw UUID hex in DB)
- `status`: `'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED'`
- `expires_at`: timestamp (14-day expiry)
- `created_at`: timestamp

### `Expense` (`expenses`)

- `id`: UUID
- `group_id`: UUID
- `created_by`: UUID
- `paid_by`: UUID (single payer)
- `description`: string (merchant / description)
- `category`: string (e.g., `Groceries`, `Utilities`, `Dining`, `Travel`, `Entertainment`, `Supplies`)
- `expense_date`: timestamp
- `amount_cents`: `BIGINT NOT NULL` (`> 0`, in `Group.base_currency`)
- `currency`: `VARCHAR(3) NOT NULL` (must equal `Group.base_currency`)
- `split_method`: `'EQUAL' | 'PERCENTAGE' | 'EXACT' | 'SHARES'`
- `split_breakdown`: JSONB array `[{ user_id, share_cents, percentage?, shares? }]` (immutable snapshot at write time)
- `receipt_url`: string (nullable; required when `GroupSetting.require_receipt_over_100 == true` and `amount_cents > 10000`)
- `is_locked`: boolean (computed/persisted lock state)
- `deleted_at`: timestamp (nullable, soft delete)

### `ExpenseRevision` (`expense_revisions`)

- Pre-lock edit audit history for unlocked expenses.
- `id`: UUID
- `expense_id`: UUID (references `Expense.id`)
- `updated_by`: UUID (references `User.id`)
- `old_snapshot`: JSONB
- `new_snapshot`: JSONB
- `is_latest`: boolean (partial unique index `WHERE is_latest = true` per `expense_id`)
- `created_at`: timestamp

### `ExpenseAdjustment` (`expense_adjustments`)

- Append-only post-lock offsetting correction for locked expenses (replaces self-FK `adjustment_for_expense_id` on `expenses`). Never edited or deleted; dated in the current open billing cycle so closed cycles remain immutable.
- `id`: UUID
- `group_id`: UUID (references `Group.id`)
- `expense_id`: UUID (references locked `Expense.id` on delete restrict)
- `created_by`: UUID (references `User.id`)
- `paid_by`: UUID (references `User.id`)
- `reason`: string (explanation for the correction)
- `delta_cents`: `BIGINT NOT NULL` (`<> 0`, signed compensating delta in `Group.base_currency`; guarded by `expense.amount_cents + SUM(delta_cents) >= 0`)
- `currency`: `VARCHAR(3) NOT NULL` (must equal `Group.base_currency`)
- `split_method`: `'EQUAL' | 'PERCENTAGE' | 'EXACT' | 'SHARES'`
- `split_breakdown`: JSONB array `[{ user_id, share_cents, percentage?, shares? }]` (sums exactly to `delta_cents`)
- `adjusted_at`: timestamp

### `Settlement`

- `id`: UUID
- `group_id`: UUID
- `payer_id`: UUID (debtor paying)
- `recipient_id`: UUID (creditor receiving)
- `amount_cents`: `BIGINT NOT NULL` (`> 0`, in `Group.base_currency`, supports partial payments)
- `payment_rail`: `'VENMO' | 'ZELLE' | 'CASH_APP' | 'CASH' | 'BANK_SETTLEMENT' | 'AUTO_SETTLED' | 'APPLE_CARD' | 'OTHER'`
- `settlement_handle_id`: UUID (nullable, references `SettlementHandle.id` when settled via a configured handle)
- `status`: `'PENDING_CONFIRMATION' | 'CONFIRMED'` (default `'CONFIRMED'` when recorded by creditor/admin; `'PENDING_CONFIRMATION'` when debtor logs a payment awaiting creditor/admin confirmation—pending settlements do not reduce ledger balances or advance the lock watermark)
- `confirmed_by`: UUID (nullable, references `User.id` of the creditor or admin who confirmed)
- `confirmed_at`: timestamp (nullable, set when `status` becomes `'CONFIRMED'`)
- `settled_at`: timestamp (immutable ledger event)

### `BillingCycle`

- `id`: UUID
- `group_id`: UUID
- `period_start`: date
- `period_end`: date
- `status`: `'OPEN' | 'CLOSED'`
- `closed_by`: UUID (nullable; `NULL` when auto-closed by cycle reset job)
- `closed_at`: timestamp (nullable)

### `ReminderLog`

- `creditor_id`: UUID
- `debtor_id`: UUID
- `group_id`: UUID
- `channel`: `'PUSH' | 'EMAIL' | 'SMS'`
- `sent_at`: timestamp

### Write-Time Materialized Read Models & Async Report Tables (ADR-0011)

All ledger read models below are persisted strictly in `Group.base_currency` and updated synchronously inside atomic Postgres write RPCs (`FOR UPDATE` locked on `groups.id`) so read endpoints execute pure table reads without in-memory ledger replay:

#### `GroupBalance` (`group_balances`)

- `group_id`: UUID (references `Group.id`)
- `user_id`: UUID (references `User.id`)
- `currency`: ISO-4217 `VARCHAR(3)` (equals `Group.base_currency`)
- `balance_cents`: `BIGINT NOT NULL` (exact lifetime integer minor units; positive = creditor, negative = debtor)
- `unsettled_expense_count`: `INTEGER NOT NULL` (count of active unlocked expenses involving this member)
- `updated_at`: timestamp

#### `GroupDebt` (`group_debts`)

- `id`: UUID
- `group_id`: UUID (references `Group.id`)
- `payer_id`: UUID (debtor paying)
- `recipient_id`: UUID (creditor receiving)
- `amount_cents`: `BIGINT NOT NULL` (`> 0`, in `Group.base_currency`)
- `currency`: ISO-4217 `VARCHAR(3)` (equals `Group.base_currency`)
- `updated_at`: timestamp

#### `GroupCycleSummary` (`group_cycle_summaries`)

- `id`: UUID
- `group_id`: UUID (references `Group.id`)
- `billing_cycle_id`: UUID (references `BillingCycle.id`, created/linked on first write in the cycle)
- `cycle_slug`: string (e.g., `2026-12`, unique with `group_id`)
- `currency`: ISO-4217 `VARCHAR(3)` (equals `Group.base_currency`)
- `total_expenses_cents`: `BIGINT NOT NULL`
- `total_settled_cents`: `BIGINT NOT NULL`
- `transaction_count`: integer
- `category_totals`: JSONB array `[{ category, amount_cents, transaction_count }]`
- `member_totals`: JSONB array `[{ user_id, paid_cents, share_cents }]` (per-member spend and personal share for this cycle)
- `updated_at`: timestamp

#### `ExpenseReport` (`expense_reports`)

- Lean, pre-provisioned flat export projection backing `GET /api/expenses/report` (used by both the Expenses Ledger export and Settings "Export Ledger Archive"; `/api/settings/report` is removed). Holds strictly normalized export columns (omitting `split_breakdown`, `receipt_url`, `created_by`, and denormalized `group_name`/`payer_full_name` strings); controllers batch-hydrate `payer: UserResource` and group details dynamically from `usersService` and `groupsService` on read. Maintained asynchronously by `POST /api/cron/reports`.
- `expense_id`: UUID (primary key, references `Expense.id` on delete cascade)
- `group_id`: UUID
- `cycle_slug`: string
- `expense_date`: timestamp
- `description`: string
- `category`: string
- `paid_by`: UUID
- `amount_cents`: `BIGINT NOT NULL`
- `currency`: ISO-4217 `VARCHAR(3)`
- `split_method`: `'EQUAL' | 'PERCENTAGE' | 'EXACT' | 'SHARES'`
- `is_locked`: boolean
- `synced_at`: timestamp

#### `ReportOutboxEvent` (`report_outbox`)

- Monotonically ordered transactional outbox populated inside atomic Postgres write RPCs, claimed concurrently via `claim_report_outbox_batch` (`FOR UPDATE SKIP LOCKED` with lease recovery), and folded in strict `id ASC` causal order by the application worker (`POST /api/cron/reports` → `cronController` orchestrating `transactionsService` + `expenseReportsService` + `reportOutboxService`) without re-scanning `expenses`, `groups`, or `users`.
- `id`: `BIGINT GENERATED ALWAYS AS IDENTITY` (primary key; monotonic causal sequence)
- `event_type`: `'EXPENSE_CREATED' | 'EXPENSE_UPDATED' | 'EXPENSE_DELETED' | 'EXPENSES_LOCKED'`
- `payload`: JSONB (exact lean export delta needed to incrementally upsert, update, or delete rows in `expense_reports`)
- `status`: `'PENDING' | 'PROCESSING' | 'PROCESSED' | 'FAILED'`
- `claimed_at`: timestamp (nullable; lease timestamp for stale-claim recovery)
- `created_at`: timestamp
- `processed_at`: timestamp (nullable)
- `last_error`: string (nullable)

### AI Reports & Semantic Layer Entities (ADR-0012)

#### `ReportTemplate` (`report_templates`)

- Per-user saved declarative report definition governed by strict owner RLS (`user_id = auth.uid()`). Stores a Zod-validated `ReportSpec` JSONB payload referencing strictly one registered dataset (`1 Template = 1 Dataset`) and immutable entity UUIDs (never mutable names and never raw SQL or Postgres `VIEW`s). Capped at `50` saved templates per user.
- `id`: UUID (primary key)
- `user_id`: UUID (references `User.id` on delete cascade; sole owner)
- `name`: string (user-editable template title)
- `description`: string (nullable, short human-readable summary)
- `dataset`: `'EXPENSE_REPORTS'` (canonical dataset registry discriminator; extensible as new read-safe datasets are registered)
- `schema_version`: integer (default `1`; governs `spec_json` compatibility and evolution)
- `spec_json`: JSONB (strictly typed `ReportSpec` containing `groupBy` array of `0..3` allowlisted dimensions, `metrics`, `filters` with immutable UUIDs, `timeWindow`: `'SINGLE_CYCLE' | 'TRAILING_3_CYCLES' | 'TRAILING_6_CYCLES' | 'YEAR_TO_DATE'`, `sort`, and `kpiKeys`; never exposed as raw `Record<string, unknown>` in `*Resource` DTOs)
- `is_pinned`: boolean (default `false`; surfaces template in the `Pinned` filter on `/reports`)
- `last_run_at`: timestamp (nullable; updated only on explicit live run via `POST /api/report-templates/:id/run` or initial `Save & Build Report`, never on read-only `GET`/SSR/pagination)
- `last_run_row_count`: integer (nullable; total row/bucket count from the latest explicit live execution)
- `created_at`: timestamp
- `updated_at`: timestamp

---

## 2. State Lifecycles

### Expense Lifecycle

1. **Unlocked (`is_locked = FALSE`, `deleted_at IS NULL`)**:
   - Creator or Group Owner/Admin may edit fields/splits (recording an `ExpenseRevision`; notifying affected members) or soft-delete (`deleted_at = NOW()`).
2. **Locked (`is_locked = TRUE`)**:
   - Triggered when **either**:
     - The Expense's `BillingCycle` transitions to `CLOSED`, **OR**
     - Any confirmed `Settlement` (`status = 'CONFIRMED'`) exists in the same `group_id` with `settled_at >= expense.expense_date` between any pair of participants involved in that Expense (`paid_by` and any member in `split_breakdown`).
   - **Terminal immutability:** Locked Expenses cannot be edited or soft-deleted. Discrepancies must be resolved via an append-only `ExpenseAdjustment` row (`expense_adjustments`) referencing the locked `expense_id` in the current open billing cycle.

### Group Lifecycle

- `ACTIVE` → `NEEDS_RATIO_UPDATE`: When a new member joins a Group in `PERCENTAGE` or `CUSTOM` mode (new member gets `0%`; ratio-based splits pause until Owner/Admin saves a valid 100% allocation).
- `ACTIVE` → `ARCHIVED`: Owner/Admin archives the group (permitted even if unsettled balances exist; confirmation modal displays current net ledger and unsettled balance count). Group becomes strictly read-only.
- `ARCHIVED` → `ACTIVE`: Owner/Admin clicks **`Restore Group`** from the Archived view, resuming expense entry and split rule edits.
- `ARCHIVED` → **Permanently Deleted**: Owner/Admin clicks **`Delete`** on an archived group. **Blocked** if any member has a non-zero unsettled balance (`balance_cents != 0`); requires explicit confirmation when all balances have a zero net balance.

### Billing Cycle & Auto-Settle Lifecycle

- When `GroupSetting.auto_settle_on_reset == true`:
  - 48 hours before `cycle_reset_day` (if `GroupSetting.send_cycle_close_reminders == true`), send a cycle-close reminder notification.
  - On `cycle_reset_day`, close the current `BillingCycle` (`status = 'CLOSED'`, locking all period expenses) AND generate `SETTLEMENT` records (`payment_rail = 'AUTO_SETTLED'`) for all open simplified pairwise balances in that cycle.
- When `GroupSetting.auto_settle_on_reset == false`:
  - Cycle closes manually by Owner/Admin; open balances remain pending until manually settled.

### Member & Account Lifecycle

- `ACTIVE` → Self-Leave **Blocked** if `balance_cents != 0` in the Group (and `Delete Account` in Settings is **Blocked** if any Group has `balance_cents != 0`).
- `ACTIVE` → `FORMER_MEMBER`: Owner/Admin removes a member with `balance_cents != 0`. Excluded from future default splits; retains ability to record Settlements to clear remaining debt.

### ReportTemplate & Ephemeral AI Chat Lifecycle (ADR-0012)

- **Quick Report Chat (Ephemeral):** User opens the Quick Report Chat drawer and asks natural-language questions. Conversation turns remain ephemeral in browser session memory (at most `10` recent turns sent per API call; zero chat transcripts persisted in Postgres). Each resolved spec executes a live read-only preview (`<= 10` rows) and may be promoted via **Save as Template** (normalizing any ad-hoc group/month override to the global `Active Group` + anchor `timeWindow` contract), opened in the **AI Report Builder**, or exported to CSV client-side.
- **AI Report Builder Draft → Saved (`ReportTemplate`):** In the side-by-side Builder modal (used for both **Create New** and **Edit with AI**), each chat turn updates `ReportSpec` and renders a deterministic **Sample Data Preview** (`isMock: true`, zero DB queries; `Export CSV` disabled while `isMock: true`). Clicking **Test with Live Data** executes a live read-only preview against the registered dataset; clicking **Save & Build Report** atomically enforces the per-user `50`-template quota, persists `report_templates`, and runs page 1 live (updating `last_run_at` and `last_run_row_count`).
- **Saved Template Maintenance:** Owners may open `/reports/[id]` (strictly read-only `GET`/SSR with ephemeral local/URL inline filter overrides, `Reset` back to template defaults, and `Export CSV` exporting up to `10,000` filtered live rows), trigger an explicit live run (`POST /api/report-templates/:id/run` updating `last_run_at` and `last_run_row_count`), `Pin` / `Unpin`, `Rename`, `Duplicate` (subject to the atomic `50`-template cap), `Edit with AI`, or **Hard-Delete** (via `ConfirmDialog`). Deleting a template immediately removes the row from `report_templates` with zero DDL side effects.

### Floating AI Helper & Client Action Lifecycle (ADR-0013)

- **Ephemeral Page-Scoped Session:** Rendered on `/dashboard`, `/expenses`, `/split-groups`, and `/settings` (hidden on `/reports*` and public routes). Conversation turns live strictly in client memory (max `10` recent turns sent per `POST /api/ai-helper/chat` request; zero DB or browser-storage persistence). Refreshing, changing `pathname`, or changing global Sidebar `Active Group` or TopBar `Cycle` immediately clears the thread.
- **Page Explanation & Verdict:** The client sends a strictly typed, bounded `pageSnapshot` alongside the user prompt; the server combines static Page Registry metadata with the snapshot (and optional RLS-scoped `resolve_entities` lookups) to return an explanation, verdict, and same-page follow-up chips.
- **Action Preview Card (`READY` → `EXECUTING` → `COMPLETED` | `FAILED` | `CANCELLED`):** When an allowlisted same-page mutation is requested, the server validates the payload against the target endpoint's Zod/DTO contract and returns a single-use `ActionProposal` (never mutating the DB server-side). Clicking **`Edit Details`** refines the draft inside the chat thread/card; clicking **`Cancel`** marks the card `CANCELLED`; clicking **Confirm** disables buttons (`EXECUTING`), dispatches the existing client `/api/*` endpoint directly, and transitions to `COMPLETED` (permanently replacing action buttons with a success confirmation + calling `router.refresh()`) or `FAILED` (displaying the inline API error with `Retry` / `Revise in Chat`).
- **Off-Page & Report Redirect (`RedirectProposal`):** Requests for analytical reports or mutations owned by another page never execute in place; the helper returns a `RedirectProposal` card with an explicit navigation button carrying active `group`/`cycle` query parameters.

---

## 3. Domain Invariants (Must Hold at All Times)

1. **Integer Minor Units Only:** Every monetary value in storage, APIs, and calculations is `BIGINT` minor units (`cents`). Floating-point arithmetic is forbidden for balances and splits.
2. **Zero Penny-Bleed Conservation Law:** For every Expense (`amount_cents > 0`), `SUM(split_breakdown[].share_cents) == amount_cents`. For every `ExpenseAdjustment` (`delta_cents <> 0`), `SUM(split_breakdown[].share_cents) == delta_cents` and `expense.amount_cents + SUM(adjustments.delta_cents) >= 0`. For `EQUAL`, `PERCENTAGE`, and `SHARES` divisions with remainders, floor to integer cents (`floor(total * weight / total_weight)`) and assign residual cent(s) to `paid_by` (if in the split) or sequentially from participant index `0`.
3. **Group Isolation Boundary:** Debt simplification (always-on per group), settlements, balances, and expense locking operate strictly within a single `group_id`. Cross-group netting is forbidden.
4. **Single-Currency Ledger vs. Display-Only Rollup:** All `Expense.amount_cents`, `Settlement.amount_cents`, and per-group balance queries operate strictly in `Group.base_currency`. When `All Groups` is selected on Dashboard or Expenses, totals convert to `User.display_currency` at display time only without mutating group ledgers.
5. **Point-in-Time Snapshot Integrity:** Updating group split rules, changing `Group.split_mode`, or onboarding a new member never mutates existing `Expense.split_breakdown` rows.
6. **Whole-Expense Lock Integrity:** Once any participant pair on an Expense is covered by a confirmed `Settlement` watermark or `BillingCycle.status == 'CLOSED'`, the entire Expense is immutable.
7. **Policy Enforcement at Write Time:**
   - If `GroupSetting.allow_any_member_add_expense == false`, `POST /api/expenses` rejects non-Admin members with `403 Forbidden`.
   - If `GroupSetting.require_receipt_over_100 == true` and `amount_cents > 10000`, saving without a `receipt_url` is rejected with `400 Bad Request`.
8. **Reminder Rate Limit:** At most 1 manual reminder per `(creditor_id, debtor_id, group_id)` per 24 hours.
9. **Archived Group Immutability:** While `Group.status == 'ARCHIVED'`, no new Expenses, Settlements, or rule edits are permitted until restored.
10. **Write-Time Materialized Ledger Conservation:** After every atomic ledger write RPC (expense create/update/soft-delete, expense adjustment create, settlement confirm/delete, billing cycle close), within a single `group_id`:
    - `SUM(group_balances.balance_cents) == 0`.
    - For every member `u`, the net flow implied by `group_debts` (`SUM(received) - SUM(paid)`) equals `group_balances.balance_cents` for `u`.
    - `group_cycle_summaries` (linked to `billing_cycles.id`, including `category_totals` and per-member `member_totals`) matches the active (non-deleted) `expenses`, `expense_adjustments`, and confirmed `settlements` in that `(group_id, cycle_slug)`, all strictly in `Group.base_currency`.
11. **Causally Ordered Async Expense Report Projection:** Every expense create/update/delete or lock mutation inserts a monotonic `BIGINT`-sequenced event (`event_type` + lean `payload`) into `report_outbox` inside the same Postgres transaction; the application worker (`POST /api/cron/reports`) atomically claims batches via `claim_report_outbox_batch` (`FOR UPDATE SKIP LOCKED` with lease timeout), folds events in strict `id ASC` causal order before flushing bulk upserts/updates/deletes to `expense_reports` (zero full-table re-scans, zero out-of-order overwrites), and `GET /api/expenses/report` hydrates `payer: UserResource` and group details via batch lookups without mutating state or replaying the ledger on read.
12. **Personal Report Template Isolation, Atomic Quota & Read-Only `GET` (ADR-0012):** `report_templates` enforces strict owner-only RLS (`user_id = auth.uid()` for `SELECT`, `INSERT`, `UPDATE`, `DELETE`) and caps each user at `50` saved templates atomically in Postgres via a `BEFORE INSERT` advisory-locked trigger (`pg_advisory_xact_lock`). `GET`/SSR report loads, pagination, and ephemeral filter overrides never write to `report_templates`; `last_run_at` and `last_run_row_count` update only on explicit `POST` live runs. Deleting a template performs a hard delete; no per-user Postgres `VIEW`s or dynamic DDL are ever created.
13. **Semantic Dataset Safety, Multi-Column Grouping & Immutable UUID Hydration (ADR-0012):** Every AI report binds strictly to one registered dataset (`1 Template = 1 Dataset`, zero AI-invented cross-table SQL joins and zero LLM-authored raw SQL). In v1, `EXPENSE_REPORTS` queries base `expense_reports` only (excluding post-lock `expense_adjustments`, surfacing async freshness via `meta.lastSyncedAt`) and supports `0..3` allowlisted `groupBy` dimensions (no `week` bucketing in v1). Queries run via `SECURITY INVOKER` Postgres RPCs (inheriting tenant RLS such as `is_group_member(group_id)`) with `statement_timeout = 5000ms`, `pageSize <= 100`, max `500` grouped rows, and `<= 10,000` filtered live CSV export rows (`Export CSV` disabled when `isMock: true`). Under `All Groups`, execution scopes strictly to `ACTIVE` memberships in `ACTIVE` groups; `ARCHIVED` or `FORMER_MEMBER` groups are queried only when explicitly selected as `Active Group`. Saved specs store immutable entity UUIDs only; controllers batch-hydrate display labels (`groupsService.listByIds`, `usersService.listByIds`) into flat depth-1 lookup payloads with safe fallback labels for missing/former entities.
14. **Global Scope, Anchor-Cycle Window & Native Currency Conservation (ADR-0012):** Saved `ReportTemplate` runs inherit group scope from the global Sidebar `Active Group` and anchor month from the TopBar cycle (`YYYY-MM`) combined with `ReportSpec.timeWindow` (`SINGLE_CYCLE`, `TRAILING_3_CYCLES`, `TRAILING_6_CYCLES`, `YEAR_TO_DATE`), with no duplicate Group or Cycle inline dropdowns. Every monetary aggregation partitions strictly by ISO-4217 `currency` (`GROUP BY ..., currency`) and returns integer minor units with zero cross-currency summing and zero spot-FX drift on historical totals; monetary sorts order deterministically with `currency ASC` tie-breaking, leader KPIs group per currency (or annotate primary currency + other currency count), and grouped lock states compute deterministically as `ALL_LOCKED`, `PARTIAL`, or `OPEN`.
15. **Server-Only AI Boundary, Bounded Tool Loop, Degraded Mode & Ephemeral Chat (ADR-0012):** Gemini (`@google/genai`, env-configurable model defaulting to `gemini-2.5-flash`) executes strictly server-side behind stacked hourly (`20`/hr) and daily (`100`/day) Hono middleware rate limits (`distributed_rate_limits`), resolves natural-language entity names on demand via RLS-scoped `resolve_entities` tool calls (`LIMIT 10`, max `3` tool rounds and `15s` timeout per turn, never dumping unbounded group/member lists into prompts), caps request history at `10` ephemeral chat turns, and persists zero chat transcripts in Postgres. When `GEMINI_API_KEY` is unset or Gemini is unavailable, AI chat fails fast with a canonical domain error (`503`) while saved templates, manual filtering, live execution, and CSV export remain fully functional.
16. **Floating AI Helper Client-Bridged Execution, Page Boundary & Ephemeral Context (ADR-0013):** `POST /api/ai-helper/chat` is strictly read-only with respect to operational domain tables and never executes mutations server-side. Every proposed mutation MUST map to a server-side Page & Action Registry `actionType` allowlisted for the caller's current page, with `targetMethod` and `targetEndpoint` derived exclusively from the registry (never raw LLM URLs) and `payloadJson` validated against the target endpoint's Zod/DTO schema before returning. Client execution occurs only after an explicit user click on a single-use Action Preview Card (preserving normal auth, RLS, and ledger invariants), followed by `router.refresh()`. Off-page mutations and all report-generation requests MUST return a user-confirmed `RedirectProposal` (never executing off-page writes or generating reports). Chat state is never persisted and clears immediately on refresh, route change, or global `Active Group` / `Cycle` change.
17. **Floating AI Helper Safety Exclusions, Role Pre-Checks & Independent Rate-Limit Budget (ADR-0013):** Irreversible danger-zone mutations (`DELETE /api/account`, hard-deleting groups/expenses, removing members, revoking sessions) are permanently excluded from the Page & Action Registry. The helper receives a bounded, typed `pageSnapshot` (zero raw DOM scraping) including `currentUserRole` and `activeGroupStatus` to proactively decline role- or state-forbidden actions while target `/api/*` endpoints and Postgres RLS remain authoritative. `POST /api/ai-helper/chat` runs with its own independent Hono middleware rate-limit bucket (`40`/hr, `200`/day in `distributed_rate_limits`, separate from ADR-0012's `20`/hr & `100`/day report budget), max `10` turns, max `3` `resolve_entities` rounds, `15s` timeout, and `503` graceful degradation (`AiServiceUnavailableError`).

---

## 4. Role Permission Matrix

| Capability                                                                              | Group Owner / Admin (`ADMIN`) | Active Member (`MEMBER`) |        Former Member (`FORMER_MEMBER`)        |
| --------------------------------------------------------------------------------------- | :---------------------------: | :----------------------: | :-------------------------------------------: |
| Log New Expense (`allow_any_member_add_expense = true`)                                 |              Yes              |           Yes            |                      No                       |
| Log New Expense (`allow_any_member_add_expense = false`)                                |              Yes              |            No            |                      No                       |
| Edit / Soft-Delete Own Unlocked Expense                                                 |              Yes              |           Yes            |                      No                       |
| Edit / Soft-Delete Any Member's Unlocked Expense                                        |              Yes              |            No            |                      No                       |
| Record Settlement (Self-involved)                                                       |              Yes              |           Yes            |       Yes (clearing debt/payouts only)        |
| Send Nudge / Reminder (24h cooldown)                                                    |              Yes              |           Yes            |                      No                       |
| Edit Split Rules, Policies & Invite Settings                                            |              Yes              |      No (View only)      |                      No                       |
| Send Email Invite / Regenerate Invite Link                                              |              Yes              |   No (Copy link only)    |                      No                       |
| Close Billing Cycle / Archive / Restore Group                                           |              Yes              |            No            |                      No                       |
| Permanently Delete Archived Group (zero net balance)                                    |              Yes              |            No            |                      No                       |
| Remove Member / Transition to `FORMER_MEMBER`                                           |              Yes              |            No            |                      No                       |
| Create / Edit / Run / Delete Own `ReportTemplate` (scoped to accessible groups via RLS) |              Yes              |           Yes            | Yes (historical groups where RLS grants read) |
