# ADR-0011: Controller, Service, Write-Time Ledger & Flat API Conventions

- **Status:** Accepted (Amends [ADR-0010](./0010-domain-entities-in-src-types.md))
- **Date:** 2026-12-08

## Context

Following [ADR-0010](./0010-domain-entities-in-src-types.md), the codebase transitioned to domain-first entities (`src/types/`), a 5-tier DTO contract (`src/dto/`), a single Hono catch-all API (`src/app/api/[[...route]]/route.ts`), and shared controllers/services. However, auditing the resulting `src/controllers/` and `src/services/` layers exposed systemic structural and runtime defects:

1. **Flat Suffixed Exports & God Files:** Controllers exported standalone suffixed functions (`getAccountStatusController()`, `deleteAccountController()`) and services exported flat functions alongside stateless helpers and hand-rolled validators, causing files like `settings.service.ts` (1,176 lines), `groups.service.ts` (891 lines), and `groups.controller.ts` (610 lines) to balloon past maintainable boundaries.
2. **Repetitive Session, Error & Empty-Check Boilerplate:** Almost every service repeated `if (!supabase) throw ...`, `if (!userId) throw ...`, `const { data, error } = await supabase.from(...); if (error) throw ...`, and manual `if (!data || data.length === 0) return ...` guards, while `session.service.ts` directly queried foreign tables (`users`, `group_members`) and admin operations silently fell back to the RLS client (`adminSupabase ?? supabase`).
3. **Cross-Table Services, N+1 Loops & Non-Atomic Multi-Step Writes:** Services like `account.service.ts` queried and mutated 7 tables sequentially (including per-group DB loops) without ACID transaction protection.
4. **God Endpoints, Deep Nesting & Read-Time Replay:** `GET /api/dashboard`, `GET /api/expenses` (stuffed `meta`), and `GET /api/groups` (embedded `members`, `peerBalances`, `simplifiedDebts`, `auditLogs`, and `meta.archivedGroups`) packed entire screens into single responses, hydrated ad-hoc string labels (`payerName`, `recipientName`, `formattedBalance`), sliced arrays in `src/controllers/pagination.ts`, and replayed the entire ledger in `src/services/engines/` on every `GET`.
5. **Magic Domain Strings, Mutant Types & Leaked JSONB:** Raw domain string literals (`"ACTIVE"`, `"MEMBER_JOINED"`, `"EQUAL"`), ad-hoc local interfaces (`DebtGroupContext`, `LedgerEnrichmentContext`, `SsrGroupSummary`), raw JSONB fields (`metadata?: Record<string, unknown>`), silent `catch {}` blocks, inline comments, and HTTP rate-limit imports leaked across services and controllers.

## Decision

We amend [ADR-0010](./0010-domain-entities-in-src-types.md) with **29 mandatory conventions** governing controller/service structure, transport-agnostic domain errors & middleware HTTP translation, wrapped Supabase error/empty handling, strict single-table ownership, write-time materialized ledger read models, async report projection workers, flat focused APIs, reusable `UserResource` hydration, canonical `as const` domain constants in `src/types/`, hard schema cutover (zero backward-compatibility residue), and hard-blocking Tier 1 AST enforcement.

### 1. Namespaced Controller & Service Objects (Rules #1, #2, #11, #23, #27)

1. **Namespaced Controller Exports (`<domain>Controller`):** Each `src/controllers/<domain>.controller.ts` exports a single cohesive const object matching its filename (e.g., `export const accountController = { getStatus, delete }`). Standalone `*Controller` function exports are forbidden.
2. **Namespaced Service Exports (`<domain>Service`):** Each `src/services/<domain>.service.ts` exports a single cohesive const object matching its filename (e.g., `export const accountService = { ... }`). Bare top-level function exports are forbidden.
3. **Standardized CRUD Method Naming:** Use standard CRUD verb prefixes (`get`, `list`, `create`, `update`, `delete`) rather than ad-hoc synonyms (`append*`, `fetch*`, `load*`). Any operation inserting a row MUST use the `create` prefix (e.g., `auditLogsService.create(...)`, not `appendGroupAuditLog`).
4. **Pure Reusable Helpers Outside `src/services/`:** Stateless client-safe helpers belong in `src/utils/` and server-only platform/crypto helpers belong in `src/lib/` — never defined or exported from `src/services/`.
5. **Single-Resource Modules & 350-Line Cap:** Split multi-domain god files into focused single-resource modules (`users`, `user-settings`, `settlement-handles`, `security-sessions`, `groups`, `group-settings`, `expense-revisions`, `expense-adjustments`, `group-balances`, `group-debts`, `group-cycle-summaries`, `expense-reports`, `report-outbox`). Every file in `src/controllers/**` and `src/services/**` is capped at **350 lines**.

### 2. Fail-Fast Auth-Only `sessionService`, Wrapped Supabase Layer & Transport-Agnostic Domain Errors (Rules #3, #4, #5, #6, #12, #21, #28)

6. **Auth/Client-Only `sessionService` (Zero DB Table Queries):** `src/services/session.service.ts` exposes only request-scoped client and auth resolution:
   - `sessionService.getClient()`: returns a guaranteed non-null wrapped server Supabase client, or throws the canonical `ServiceNotConfiguredError` from `src/lib/errors.ts` immediately when Supabase env is missing.
   - `sessionService.getAdminClient()`: returns a guaranteed non-null wrapped admin Supabase client, or throws the canonical `AdminServiceNotConfiguredError` from `src/lib/errors.ts` immediately when admin credentials are missing — silent fallback to the RLS client (`adminSupabase ?? supabase`) is strictly forbidden.
   - `sessionService.getUserId()`: returns a guaranteed non-null authenticated `string` user ID, or throws the canonical `UnauthenticatedError` from `src/lib/errors.ts` immediately.
   - `sessionService.getOptionalUserId()`: returns `Promise<string | null>` strictly for public/anonymous entry points (`/api/health`, `/api/ready`, `/api/auth/*`, `/join/[slug]`, and `sessionService.resolveRateLimitActorKey()`).
   - `sessionService.runWithRequestSessionCache(fn)`: initializes the per-request `AsyncLocalStorage` cache.
   - Direct table queries (`getAuthenticatedProfile` on `users` and `getAuthenticatedMemberships` on `group_members`) are **removed** from `sessionService` so Rule #7 single-table ownership has zero exceptions. Controllers fetch user profiles and memberships through `usersService` and `groupMembersService`.
7. **Centralized Wrapped Supabase Client (`src/lib/supabase/`):** Wrap the server and admin Supabase clients inside `src/lib/supabase/` so every query and RPC call automatically:
   - Checks PostgREST/Postgres errors centrally and translates them into canonical **transport-agnostic domain errors** defined in `src/lib/errors.ts` (e.g., `PGRST116` / `P0002` → `RecordNotFoundError`, `23505` → `DuplicateRecordError`, `23503` → `ReferenceConflictError`, `P0001` → `DomainConflictError`, `42501` → `AccessDeniedError`, all other DB errors → `DatabaseOperationError`) — with zero HTTP status codes and zero hand-written error messages.
   - Returns unwrapped `data` (or `{ data, count }` for paginated queries), eliminating `{ data, error }` destructuring and `if (error) throw ...` checks across all services.
8. **Empty Query Results Throw `RecordNotFoundError` at the Supabase Layer:** The Supabase wrapper throws the canonical `RecordNotFoundError` (from `src/lib/errors.ts`) whenever a query returns `null` or an empty row set (`[]`), eliminating manual `if (!data || data.length === 0) return ...` fallback branches inside services:
   - When unhandled, `RecordNotFoundError` bubbles cleanly to HTTP middleware (`app.onError`) / SSR boundary mapper, which translates it into HTTP `404 Not Found` (or Next.js `notFound()`).
   - When an empty result is a **valid business condition** for a specific endpoint or workflow (for example, `accountController.getStatus` for a user with zero group memberships where `canDelete` is `true`, or a filtered UI view showing an empty state), the controller explicitly catches `RecordNotFoundError` (`if (err instanceof RecordNotFoundError) { ... } else { throw err; }`) and produces the valid domain response.
9. **Zero Silent `catch` Blocks:** Empty `catch {}` blocks and silent `.catch(() => null)` / `.catch(() => undefined)` handlers are forbidden across `src/**`. Every `catch` must either handle a specific typed domain error (re-throwing unknown errors) or explicitly log/report and propagate.
10. **Transport-Agnostic Domain Errors in `src/lib/errors.ts` & Middleware-Owned HTTP Translation (Rule #28):**
    - **No HTTP Status Codes or Hand-Written Error Messages Below the Boundary:** Every layer below HTTP middleware (`src/services/**`, `src/lib/supabase/**`, and business logic in `src/controllers/**`) is **strictly forbidden** from embedding HTTP status codes (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`, `503`) or hand-written error message strings (`throw new Error("...")`, `throw new ConflictError("Unable to ...")`).
    - **Canonical Error Registry (`src/lib/errors.ts`):** All known error cases MUST be defined as explicit, HTTP-agnostic domain error types/codes in `src/lib/errors.ts` (carrying only a canonical domain error code and optional structured machine-readable `details`, never HTTP status codes or prose messages). Whenever a new failure condition is introduced, add a new canonical domain error case to `src/lib/errors.ts` instead of writing inline strings.
    - **Middleware / Boundary Owns HTTP Status & Response Messages:** HTTP middleware (`app.onError` in `src/app/api/[[...route]]/route.ts`, backed by a single error-to-HTTP mapping table) is the **sole** layer responsible for converting each known domain error from `src/lib/errors.ts` into its HTTP status code, response headers (e.g., `Retry-After`), and canonical API response message. SSR pages use the same domain error types/boundary helper (`UnauthenticatedError` → `redirect("/login")`, `RecordNotFoundError` → `notFound()`). Unrecognized/unexpected errors map centrally to `500 INTERNAL_ERROR` with a generic middleware message — business logic never formats or writes API error responses.

### 3. Single-Table Service Ownership, Atomic Postgres RPCs & Zero N+1 (Rules #7, #16, #17, #20, #22)

11. **Strict 1:1 Single-Table Service Ownership:** Each database table is owned by **strictly one** `src/services/<domain>.service.ts` module (zero tables shared across multiple services):
    - `users`: `users.service.ts` (profile reads/updates and batch `listByIds` for controller `UserResource` hydration)
    - `user_settings`: `user-settings.service.ts` (`auto_include_in_expenses`, `notification_prefs`)
    - `settlement_handles`: `settlement-handles.service.ts`
    - `groups`: `groups.service.ts` (`split_mode`, budget, cycle anchor/reset, invite token)
    - `group_settings`: `group-settings.service.ts` (`auto_settle_on_reset`, `allow_any_member_add_expense`, `require_receipt_over_100`, `send_cycle_close_reminders`)
    - `group_members`: `group-members.service.ts`
    - `group_invites`: `group-invites.service.ts`
    - `expenses`: `expenses.service.ts` (`amount_cents > 0` pure real charges; self-FK `adjustment_for_expense_id` removed)
    - `expense_revisions`: `expense-revisions.service.ts` (pre-lock edit snapshots with `is_latest`)
    - `expense_adjustments`: `expense-adjustments.service.ts` (append-only post-lock offsetting corrections)
    - `settlements`: `settlements.service.ts`
    - `billing_cycles`: `billing-cycles.service.ts`
    - `group_balances`: `group-balances.service.ts`
    - `group_debts`: `group-debts.service.ts`
    - `group_cycle_summaries`: `group-cycle-summaries.service.ts`
    - `expense_reports`: `expense-reports.service.ts`
    - `report_outbox`: `report-outbox.service.ts`
    - `group_audit_logs`: `audit-logs.service.ts`
    - `reminder_logs`: `reminders.service.ts`
    - `notifications`: `notifications.service.ts`
    - `fx_rates`: `fx.service.ts`
    - Non-table platform/provider services (zero direct `.from(...)` table queries): `auth.service.ts` (Supabase Auth flows), `security-sessions.service.ts` (Auth sessions & passkeys), `account.service.ts` (Auth Admin user deletion & sign-out), `receipts.service.ts` (Supabase Storage), `realtime.service.ts` (Realtime/SSE), and `transactions.service.ts` (cross-table ACID Postgres RPCs).
    - **Controller-Only Composition:** Only `src/controllers/<domain>.controller.ts` may orchestrate multiple domain services to assemble cross-domain workflows or hydrate related resources.
12. **Zero N+1 Queries:** Calling `await supabase.from(...)`, `await supabase.rpc(...)`, or any service method inside `for`/`while` loops or `.map(async ...)` is forbidden. Always batch with `.in(...)`, bulk writes, or a single Postgres RPC.
13. **Atomic Postgres RPCs for Multi-Step / Ledger Writes:** Every multi-table or transactional mutation runs inside a single ACID Postgres RPC invoked through `transactionsService`:
    - `create_expense_atomic`, `update_expense_atomic`, `delete_expense_atomic`
    - `create_expense_adjustment_atomic` (verifies target expense is locked and `expense.amount_cents + SUM(delta_cents) >= 0`, appends to `expense_adjustments`, and updates `group_balances`, `group_debts`, and current-cycle `group_cycle_summaries` atomically)
    - `create_settlement_atomic`, `confirm_settlement_atomic`, `delete_settlement_atomic`
    - `close_billing_cycle_atomic`
    - `create_group_with_admin`
    - `set_default_settlement_handle`
    - `claim_report_outbox_batch` (claims `PENDING` or lease-expired `PROCESSING` events in monotonic `id ASC` order with `FOR UPDATE SKIP LOCKED`)
    - `delete_account_atomic` — **fail-fast ordering:** `accountController` verifies admin auth readiness (`sessionService.getAdminClient()`) **before** invoking `delete_account_atomic` (preventing DB mutation when admin env is misconfigured). Inside Postgres, `delete_account_atomic` checks zero `group_balances.balance_cents` across all groups under lock, transfers admin role to the oldest active member, deletes active memberships, and hard-deletes or anonymizes `public.users` atomically. Only after DB commit does `accountController` call `accountService.deleteAuthUser()` (`auth.admin.deleteUser` + local sign-out).
14. **DB-Level Pagination & Deletion of `src/controllers/pagination.ts`:** Filtering, sorting, and pagination execute at the Postgres query layer via `.range(from, to)` + `{ count: "exact" }`. Delete `src/controllers/pagination.ts`; shared pure range/meta helpers live in `src/lib/`.
15. **Thin, Logic-Free Controllers & Deletion of `src/services/engines/`:** Delete `src/services/engines/` (`debt-simplification.ts`, `expense-ledger.ts`, `split-engine.ts`). Pure write-time input split calculation (`EQUAL`, `PERCENTAGE`, `SHARES`, `EXACT` penny-rounding) moves directly into `expenses.service.ts` to produce verified `split_breakdown` payloads before invoking the atomic expense RPC. Controllers contain zero imperative loops or domain math.

### 4. Write-Time Materialized Read Models & Async Report Projection Worker (Rule #19)

16. **Calculate & Record on Write — Read Queries Only Read:** Eliminate live JS replay of balances, simplified debts, lock status, and cycle KPIs on `GET` requests:
    - Every ledger write RPC (`create/update/delete expense`, `create expense adjustment`, `create/confirm/delete settlement`, `close billing cycle`) acquires a row lock (`SELECT ... FROM groups WHERE id = p_group_id FOR UPDATE`) and synchronously updates the group's persisted read-model tables inside the same ACID transaction:
      - `group_balances`: exact integer minor-unit lifetime `balance_cents` and `unsettled_expense_count` per `(group_id, user_id)` in `Group.base_currency`.
      - `group_debts`: simplified bipartite `WHO OWES WHOM` edges `(group_id, payer_id, recipient_id, amount_cents)` in `Group.base_currency` (directly serving `youOwe*`, `owedToYou*`, and `unsettledTotalCents` KPIs).
      - `group_cycle_summaries`: per-`(group_id, billing_cycle_id, cycle_slug)` row (referencing an active/closed `billing_cycles` row created on first cycle write) storing `total_expenses_cents`, `total_settled_cents`, `transaction_count`, typed `category_totals` JSONB `[{ category, amount_cents, transaction_count }]`, and typed `member_totals` JSONB `[{ user_id, paid_cents, share_cents }]` in `Group.base_currency` — supplying every Dashboard and Expenses KPI (including per-user cycle share and prior-cycle delta) with zero read-time scanning of `expenses`.
      - Enqueues a `PENDING` event in `report_outbox` (monotonic `BIGINT` identity `id`, `event_type`, `payload` JSONB carrying the exact lean export delta) inside the same transaction.
    - `expenses.is_locked` (maintained by Postgres triggers on cycle close and confirmed settlement watermarks) is the sole source of truth on read.
    - **Pure Per-Group Table Reads & Client-Side Multi-Currency Rollup:** All stored read models remain strictly in `Group.base_currency` (Domain Invariant #4). `GET /api/balances`, `GET /api/debts`, and `GET /api/cycle-summaries` execute pure table reads returning per-group rows in `Group.base_currency` with zero server-side FX conversion; when `All Groups` is selected, the client performs display-only FX conversion into `User.display_currency` using `/api/fx` (`useFxRates`).
17. **Async Incremental Expense Report Worker (`POST /api/cron/reports` + `report_outbox` → `expense_reports`):**
    - Remove the redundant `GET /api/settings/report` endpoint completely (Settings "Export Ledger Archive" calls the single canonical `GET /api/expenses/report` endpoint without a cycle filter).
    - **Lean Projection Schema (`expense_reports`):** Stores strictly the normalized flat columns required for filtered ledger export (`expense_id`, `group_id`, `cycle_slug`, `expense_date`, `description`, `category`, `paid_by`, `amount_cents`, `currency`, `split_method`, `is_locked`, `synced_at`) — omitting non-export columns (`split_breakdown`, `receipt_url`, `created_by`) and omitting denormalized `group_name` / `payer_full_name` strings. On `GET /api/expenses/report`, `expenseReportsController` batch-hydrates `payer: UserResource` (via `usersService.listByIds`) and group metadata (via `groupsService.listByIds`) dynamically so `UserResource` stays consistent and group/user renames require zero outbox fanout.
    - **Write path (producer):** Inside the same ACID transaction as the expense mutation (expense create/update/delete or expense lock on cycle close/settlement watermark), the Postgres write RPC inserts a `PENDING` row into `report_outbox` (`id` monotonic `BIGINT`, `event_type`, `payload`, `status`, `claimed_at`, `created_at`, `processed_at`, `last_error`) for `EXPENSE_CREATED`, `EXPENSE_UPDATED`, `EXPENSE_DELETED`, or `EXPENSES_LOCKED`.
    - **Worker logic (application consumer behind `POST /api/cron/reports`):** Triggered by the external scheduler calling `POST /api/cron/reports` (`Bearer CRON_SECRET`, matching `POST /api/cron/cycle-reset`). `cronController` orchestrates `transactionsService` (`claim_report_outbox_batch`), `expenseReportsService` (`expense_reports`), and `reportOutboxService` (`report_outbox`) with strict causal ordering and concurrency safety (zero N+1 loops, zero re-scanning `expenses`):
      1. **Atomic Claim (`FOR UPDATE SKIP LOCKED`):** `transactionsService.claimReportOutboxBatch()` atomically claims up to 500 `PENDING` (or lease-expired `PROCESSING`) rows ordered by monotonic `id ASC`, marking them `PROCESSING` with `claimed_at = NOW()` so overlapping cron ticks never double-process the same events.
      2. **Causal-Order Folding Before Flush:** Fold the claimed events in strict `id ASC` sequence per `expense_id` into minimal causally-consistent batch mutations (e.g., `CREATE` → `LOCK` → `DELETE` collapses to `DELETE`; `CREATE` → `UPDATE` → `LOCK` collapses to a single `UPSERT` with `is_locked = true`), then flush the folded bulk mutations (`upsert`, bulk `delete` via `.in(...)`, bulk `update` via `.in(...)`) via `expenseReportsService`.
      3. **Acknowledge / Failure Recording:** `reportOutboxService` bulk-updates the claimed outbox `id`s to `PROCESSED` (`processed_at = NOW()`) on success, or `FAILED` with `last_error` on failure.
    - **Read path (`GET /api/expenses/report`):** `expenseReportsController` executes a capped (`<= 10,000` rows) flat read against `expense_reports`, batch-hydrates `payer: UserResource` and group details via `usersService` + `groupsService`, and includes `lastSyncedAt` alongside `truncated`, `totalCount`, and `limit` in `meta`. Export serialization (CSV/JSON + formula-injection neutralization) remains strictly client-side in `src/utils/export.ts`.

### 5. Flat Focused APIs, Reusable `UserResource` & Zero God Endpoints (Rules #9, #10, #13, #15)

18. **Split God Endpoints into Focused Top-Level REST APIs:** Remove the monolithic `GET /api/dashboard` payload, strip embedded analytics from `GET /api/expenses` `meta`, and strip embedded `members`, `lockStatus`, `peerBalances`, `simplifiedDebts`, `auditLogs`, `meta.archivedGroups`, and `meta.reminderCooldowns` from `GET /api/groups`. Canonical focused endpoints:
    - `GET /api/groups?status=ACTIVE|ARCHIVED` (flat `GroupResource[]`)
    - `GET /api/group-members?groupId=...`
    - `GET /api/billing-cycles?groupId=...`
    - `GET /api/expenses`, `GET/POST /api/expense-adjustments`, `GET /api/settlements`, `GET /api/audit-logs`, `GET /api/reminders`
    - `GET /api/balances`, `GET /api/debts`, `GET /api/cycle-summaries`
    - `GET /api/settlement-handles` (user payout handles fetched separately, never nested two levels deep inside debts)
    - `GET /api/expenses/report` (single canonical expense export endpoint; `GET /api/settings/report` deleted)
    - `POST /api/cron/reports`
    - **Lightweight `meta` Only:** `ApiResponse<T, M>` `meta` may contain only `{ pagination, truncated, totalCount, limit, groupId, cycleSlug, lastSyncedAt }`.
    - **SSR Composition:** SSR pages (`dashboard`, `expenses`, `split-groups`, `settings`) call the focused controllers in parallel via `Promise.all([...])` (preserving ADR-0010 zero-HTTP-loopback parity), while client filter/pagination updates call the focused `/api/*` endpoints directly.
19. **Max 1 Sub-Level Payload Nesting & Flat Reusable `UserResource`:**
    - Object payloads may contain at most **1 nested sub-level**; array items may contain at most **1 nested sub-level**.
    - Replace ad-hoc denormalized user label strings (`payerName`, `recipientName`, `actorName`) with a single concrete, flat, reusable `UserResource` (`{ id, fullName, email, avatarUrl }` — scalar fields only) nested as a 1-level sub-object (`payer: UserResource`, `recipient: UserResource`, `actor: UserResource`, `user: UserResource`). Controllers batch-hydrate `UserResource` in a single `.in("id", userIds)` lookup (zero N+1).
    - Because `UserResource` is strictly flat, parent resources remain at depth 1 (e.g., settlement handles are never nested inside `recipient` on `SimplifiedDebtResource`).
20. **No Raw Untyped DB JSONB Leaks:** `*Resource` DTOs expose explicit typed fields only — never raw `Record<string, unknown>`, `Json`, or `unknown` columns (e.g., remove raw `metadata?: Record<string, unknown>` from `GroupAuditLogResource`).
21. **Single Canonical Wire Enum Values & Client-Owned UI Presentation:**
    - Never remap canonical domain enum values between server and client (e.g., no `"FORMER_MEMBER"` → `"MEMBER_MARKED_FORMER"` translation layer).
    - Human-readable prose, display labels, and currency/date formatting belong strictly on the client. Server modules (`src/services/**`, `src/controllers/**`) must never import `@/utils/money` or `@/utils/formatters` to generate UI strings (e.g., `formattedBalance`, `nextSettlementDateLabel`).

### 6. Canonical Domain Constants in `src/types/`, Controller-Owned Validation & Code Hygiene (Rules #8, #14, #18, #24, #25, #26)

22. **Canonical Domain `as const` Constants Inside `src/types/` (Amends ADR-0010 Section 1):**
    - Define canonical `as const` domain constant objects directly inside each owning entity file `src/types/<domain>.ts` (and `src/types/common.ts` for cross-domain constants), deriving each union type directly from its constant object:
      ```ts
      export const GROUP_STATUS = {
        ACTIVE: "ACTIVE",
        NEEDS_RATIO_UPDATE: "NEEDS_RATIO_UPDATE",
        ARCHIVED: "ARCHIVED",
      } as const;

      export type GroupStatus =
        (typeof GROUP_STATUS)[keyof typeof GROUP_STATUS];
      ```
    - Services and controllers reference these constants everywhere instead of raw magic strings (`GROUP_STATUS.ACTIVE`, `MEMBER_ROLE.ADMIN`, `SPLIT_METHOD.EQUAL`, `GROUP_AUDIT_EVENT_TYPE.MEMBER_JOINED`, etc.).
    - **Strict Client Isolation Preserved:** ADR-0010's `no-client-to-entities-or-controllers` rule remains **unchanged**. Client components (`src/components/**`, `src/app/**/components/**`) NEVER import `src/types/**`. Client-side UI option lists and option utilities are authored separately on the client side using the exact same canonical wire string values, type-checked against `src/dto/*` contracts.
23. **Single Controller-Owned Zod Validation Boundary (No Shared Schema Layer, No Fake DTOs):**
    - Each controller defines its endpoint Zod validation inline using the canonical `as const` constants from `src/types/`, validating input **once** at the controller entry boundary (providing identical validation for both Hono HTTP routes and in-process SSR calls). There is no separate `src/schemas/` folder.
    - Endpoints taking no payload omit `parseInput(...)` and define no unused `*Request` DTO or `_request` parameter.
    - Services perform **zero** hand-rolled `validate*` / `normalize*` input validation helpers.
24. **No HTTP Rate-Limiting in Services or Controllers:** `@/lib/security/rate-limit` is imported strictly in HTTP route middleware (`src/app/api/[[...route]]/route.ts`), never in `src/services/**` or `src/controllers/**`.
25. **No Ad-Hoc ("Mutant") Types Outside `src/types/` and `src/dto/`:** Declaring local domain `type` or `interface` structs inside `src/services/**`, `src/controllers/**`, or `src/routes/**` is forbidden (with an explicit exemption only for minimal internal session cache plumbing in `src/services/session.service.ts` if needed).
26. **Zero Comments in `src/**`:** Code in `src/**` must be self-explanatory with zero inline `//` or block `/* ... */` comments.

### 7. Hard Schema Cutover — Single Source of Truth & Zero Backward-Compatibility Residue (Rule #29)

27. **Single Source of Truth & Hard Destructive Cutover (No Legacy Columns, Views, or Shims):**
    - `docs/domain-model.md` and this ADR are the **sole source of truth** for the database schema, TypeScript entities (`src/types/`), DTOs (`src/dto/`), services, controllers, and HTTP endpoints.
    - **Hard Update Mandate:** Migrations MUST perform a clean hard cutover — backfill/move existing data into the target tables and immediately **rename or drop** every superseded table, column, index, trigger, constraint, and SQL function. Keeping legacy columns, compatibility SQL views, dual-write sync triggers, fallback query branches, deprecated route aliases, or backward-compatibility shims is **strictly forbidden**.
    - Concrete hard-cutover requirements:
      - `users`: migrate `auto_include_in_expenses` and `notification_prefs` into `user_settings`, then `DROP COLUMN` both from `users`.
      - `groups`: `RENAME COLUMN default_split_mode TO split_mode`; migrate `auto_settle_on_reset`, `allow_any_member_add_expense`, `require_receipt_over_100`, and `send_cycle_close_reminders` into `group_settings`, then `DROP COLUMN` all four from `groups`.
      - `expenses`: migrate existing rows where `adjustment_for_expense_id IS NOT NULL` into `expense_adjustments` and delete them from `expenses`; `DROP COLUMN adjustment_for_expense_id` (with its FK/index) and enforce `CHECK (amount_cents > 0)` on `expenses`.
      - `expense_revisions`: add `is_latest` (`BOOLEAN NOT NULL DEFAULT FALSE`), backfill latest row per `expense_id` to `TRUE`, and add a partial unique index `WHERE is_latest = TRUE`.
      - Create and backfill new target tables (`user_settings`, `group_settings`, `expense_adjustments`, `group_balances`, `group_debts`, `group_cycle_summaries`, `expense_reports`, `report_outbox`) and drop any superseded triggers/RPCs replaced by the new atomic RPCs.
      - Delete removed endpoints, files, and DTOs outright with zero aliases or redirects: `GET /api/dashboard`, `GET /api/settings/report`, `src/controllers/pagination.ts`, `src/services/engines/`, and all obsolete DTOs/types referencing dropped columns (`defaultSplitMode`, `adjustmentForExpenseId`, `netBalanceCents`, `payerName`, `recipientName`, `actorName`).

## Deterministic Tier 1 Guard

Enforced deterministically (zero LLM, TypeScript Compiler API AST) by `verifications/tier1/arch/verify-architecture-patterns.mjs` directly inside Tier 1's **`architecture`** gate alongside `verifications/tier1/arch/verify-layer-boundaries.mjs` and `verifications/tier1/arch/.dependency-cruiser.mjs` — run under `npm run verify:tier1`, `npm run verify:tier1:all`, and the hard-blocking `tier1-architecture` CI job in `.github/workflows/tier1-aspect-router.yml`:

```bash
npm run verify:tier1
npm run verify:tier1:all
```

Enforced rule IDs:

- `controller-namespace-export` (#1), `service-namespace-export` (#2, #23)
- `no-session-null-boilerplate` (#3, #4, #21)
- `no-raw-supabase-error-checks` (#5)
- `no-empty-fallback-return` (#6 — paired with Supabase wrapper unit tests verifying `RecordNotFoundError` on empty and explicit controller handling for valid-empty cases)
- `single-table-service-ownership` (#7 — strict 1:1 table ownership map: `users.service.ts` owns `users` exclusively; `user-settings.service.ts` owns `user_settings`; `group-settings.service.ts` owns `group_settings`; `auth`, `account`, and `security-sessions` hold zero DB table queries; plus `expense_revisions`, `expense_adjustments`, `group_balances`, `group_debts`, `group_cycle_summaries`, `expense_reports`, `report_outbox`, and zero DB queries in `session.service.ts`)
- `no-unused-request-param` (#8)
- `no-raw-jsonb-in-resource` (#9)
- `max-one-sublevel-resource` (#10 — enforces depth `<= 1` sub-level, allowing flat `UserResource` sub-objects)
- `standard-crud-verbs` (#11)
- `no-silent-catch` (#12 — allows explicit `err instanceof RecordNotFoundError` handling that re-throws non-`RecordNotFoundError` errors)
- `lightweight-meta-and-no-god-resource` (#13 — `ALLOWED_META_KEYS` includes `lastSyncedAt`)
- `no-magic-domain-strings` (#14)
- `no-server-ui-formatters` (#15)
- `no-controller-pagination-or-engines` (#16, #17)
- `no-mutant-types` (#18 — exempts internal session cache plumbing in `src/services/session.service.ts` only)
- `no-n-plus-one-queries` (#20)
- `no-comments` (#24)
- `no-service-rate-limit` (#25)
- `no-duplicate-service-validation` (#26)
- `max-module-lines` (#27)
- `no-inline-errors-or-http-in-domain` (#28 — forbids `throw new Error(...)`, inline string/template message arguments on `throw new *Error(...)`, and HTTP status code definitions/imports inside `src/services/**`, `src/lib/supabase/**`, and business logic in `src/controllers/**`; all thrown errors must instantiate canonical domain error cases from `src/lib/errors.ts`, with HTTP status + message mapping confined to HTTP middleware / boundary error translation)

Tier 1 boundary rule alignment (`verify-layer-boundaries.mjs` / `.dependency-cruiser.mjs`):

- Update `no-types-to-runtime` to permit pure `as const` domain constant objects inside `src/types/<domain>.ts` and `src/types/common.ts` while continuing to forbid any runtime imports or function declarations inside `src/types/`.
- Keep `no-client-to-entities-or-controllers` strictly blocking all client imports from `src/types/**`.
- **Hard-cutover residue check (#29):** Add dropped legacy schema/DTO field names (`default_split_mode`, `defaultSplitMode`, `adjustment_for_expense_id`, `adjustmentForExpenseId`, `net_balance_cents`, `netBalanceCents`, `payerName`, `recipientName`, `actorName`) to the forbidden-field static audit in `verify-layer-boundaries.mjs` so no backward-compatibility residue can survive in `src/**`.
- Rules #19 (write-time ACID read-model updates + async `report_outbox` worker) and #22 (atomic Postgres RPC transactions) are verified via Postgres migration/RPC integration tests alongside the static AST checks above.

## Consequences

- **Positive:**
  - Every controller and service follows one predictable namespaced structure (`<domain>Controller` / `<domain>Service`), single-table ownership, standard CRUD naming, and a hard 350-line ceiling.
  - Wrapped Supabase queries, fail-fast `sessionService`, and transport-agnostic domain errors in `src/lib/errors.ts` eliminate repetitive null/auth/error/empty checks and keep HTTP status codes and response messages strictly inside HTTP middleware rather than business logic.
  - Synchronous ACID write-time read models (`group_balances`, `group_debts`, `group_cycle_summaries`) eliminate race conditions and heavy read-time ledger replay, while the async `POST /api/cron/reports` worker keeps `GET /api/expenses/report` fast and flat.
  - Flat focused endpoints with reusable `UserResource` sub-objects eliminate god endpoints, duplicate enrichment logic, and N+1 loops.
  - Canonical `as const` constants in `src/types/` eliminate magic strings on the server while keeping strict client isolation from `src/types/**`.
  - Hard schema cutover (`DROP COLUMN` / `RENAME COLUMN` / outright deletion of superseded endpoints and code) guarantees zero drift between `docs/domain-model.md`, Postgres migrations, and TypeScript contracts — no legacy residue or dual-write maintenance tax.
- **Negative:**
  - Splitting god endpoints (`GET /api/dashboard`, `GET /api/expenses` `meta`, `GET /api/groups`) requires updating SSR pages (`Promise.all` controller composition), client hooks/views (including client-side `All Groups` FX rollup and client-side UI option lists), API tests, and OpenAPI docs.
  - Introducing persisted read-model tables (`group_balances`, `group_debts`, `group_cycle_summaries`), the `expense_reports` table, and atomic Postgres RPCs requires new SQL migrations, backfill of existing data, and thorough Postgres integration tests.
  - Because `expense_reports` is provisioned asynchronously via `POST /api/cron/reports`, `GET /api/expenses/report` responses are eventually consistent between cron runs (surfaced via `meta.lastSyncedAt`).
