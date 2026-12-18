# ADR-0014: Multi-Table Ledger Atomicity & Concurrency via Postgres RPCs

- **Status:** Proposed (Extends [ADR-0001](./0001-tech-stack-and-supabase-architecture.md), [ADR-0003](./0003-hybrid-expense-locking-and-settlements.md), and [ADR-0011](./0011-controller-and-service-structure.md))
- **Date:** 2026-12-12

## Context

LedgerSplit enforces strict financial invariants across multi-table operational state—integer minor-unit split conservation (`expenses`, `expense_revisions`, `expense_adjustments`), settlement recording and lock watermarks (`settlements`, `billing_cycles`), group/member lifecycle guards (`groups`, `group_members`, `group_invites`, `group_audit_logs`), and notifications/reminders (`notifications`, `reminder_logs`).

An audit of `src/services/*.ts`, `src/controllers/*.controller.ts`, and `supabase/migrations/` surfaces two structural gaps:

- **`transactions.service.ts` already delegates 13 methods to `supabase.rpc()`** backed by existing migrations `20261208000003_atomic_expense_and_adjustment_rpcs.sql` and `20261208000004_atomic_settlement_cycle_group_outbox_account_rpcs.sql` (plus `20261211000002_run_expense_report_query_rpc.sql`). However, all 12 write RPCs in `20261208000003`/`000004` are currently declared `SECURITY DEFINER` with `SET search_path = public` (not `SET search_path = ''`), serialize writes via `SELECT ... FROM public.groups FOR UPDATE`, and lack an audited classification separating eligible `SECURITY INVOKER` RPCs from intentional `SECURITY DEFINER` exceptions.
- Per [ADR-0011](./0011-controller-and-service-structure.md), every non-transaction service in `src/services/*.ts` is single-table and executes at most **1** Supabase mutation per exported method (0 multi-mutation service methods; `fxService.getRate` only calls in-memory `Map.delete()`). Instead, **5 multi-mutation write sequences** remain orchestrated sequentially across PostgREST HTTP requests in `src/controllers/*.controller.ts`:
  - `group-invites.controller.ts` → `groupInvitesController.accept` (2 mutations: `groupMembersService.add`, `groupInvitesService.accept`)
  - `group-settings.controller.ts` → `groupSettingsController.update` (2 mutations: `transactionsService.setDefaultSettlementHandle`, `groupSettingsService.upsert`)
  - `settlement-handles.controller.ts` → `settlementHandlesController.create` (2 mutations: `settlementHandlesService.create`, `transactionsService.setDefaultSettlementHandle`)
  - `settlement-handles.controller.ts` → `settlementHandlesController.update` (2 mutations: `settlementHandlesService.update`, `transactionsService.setDefaultSettlementHandle`)
  - `report-outbox.controller.ts` → `reportOutboxController.runCron` (6 mutations across lease-claimed `claimReportOutboxBatch`, `expenseReportsService` projection flushes, and `reportOutboxService.markProcessed`/`markFailed`—intentionally lease-based async worker per [ADR-0011](./0011-controller-and-service-structure.md))
- Because PostgREST executes each sequential `supabase.from(...)` / `supabase.rpc(...)` call in its own HTTP request and standalone database transaction, partial failures (network resets, constraint errors mid-sequence, serverless timeouts) in those multi-mutation controller flows can leave half-written state, and concurrent requests can race under `READ COMMITTED`.

## Decision Drivers

1. **All-or-nothing atomicity** across multi-table financial writes so partial failures never corrupt ledger state.
2. **True concurrency safety** under PostgreSQL's default `READ COMMITTED` isolation level (preventing lost updates, write skew, and duplicate settlements).
3. **RLS defense-in-depth:** Preserve Supabase Row-Level Security on every table rather than bypassing it across the entire write layer.
4. **Supabase/PostgREST compatibility:** Work cleanly with Supavisor transaction pooling (port `6543`) and [ADR-0001](./0001-tech-stack-and-supabase-architecture.md)'s Supabase-native architecture without introducing a parallel ORM/connection-pool stack.
5. **Incremental, non-blocking migration:** Block _new_ multi-mutation service/controller methods immediately via a deterministic Tier 1 ratchet while keeping legacy RPC and controller remediation decoupled into separate implementation issues.

## Considered Options

1. **`SECURITY INVOKER` Postgres RPCs via `supabase.rpc()` + explicit concurrency locking (Chosen)**
   - _Good_, because PostgREST automatically wraps each RPC call in a single Postgres transaction while enforcing existing table RLS policies for the calling user.
   - _Good_, because transaction-scoped advisory locking (`pg_advisory_xact_lock`) works cleanly with Supavisor transaction pooling and does not require loosening parent table `UPDATE` RLS policies.
   - _Neutral_, because multi-table write logic moves into versioned SQL migrations under `supabase/migrations/`, requiring SQL review and live `test:rls` coverage.
2. **`SECURITY DEFINER` Postgres RPCs by default (Rejected)**
   - _Bad_, because `SECURITY DEFINER` bypasses table RLS completely and executes with the function owner's privileges.
   - _Bad_, because PostgreSQL grants `EXECUTE` on new functions to `PUBLIC` by default and Supabase grants `EXECUTE` to `anon` and `authenticated` in `public`, triggering Splinter lints `0011`, `0028`, and `0029` unless manually locked down on every function.
3. **Direct Postgres driver / ORM (`pg` / Drizzle / Kysely) with client-managed transactions (Rejected)**
   - _Bad_, because it duplicates Supabase auth/JWT/RLS session-context plumbing, bypasses PostgREST conventions established in [ADR-0001](./0001-tech-stack-and-supabase-architecture.md), and adds connection-pool complexity in serverless Next.js runtimes.
4. **Sequential `supabase-js` calls with compensating rollbacks (Rejected)**
   - _Bad_, because compensating rollbacks fail on process crashes/timeouts and provide zero isolation against concurrent readers/writers.

## Decision

### 1. Default to `SECURITY INVOKER` Postgres RPCs for Multi-Table Writes

- All new multi-table write operations (and the remaining multi-mutation controller flows plus migrated/hardened legacy RPCs from `20261208000003`/`000004`) MUST execute inside a single PostgreSQL function invoked via `supabase.rpc()`.
- Postgres RPCs MUST default to **`SECURITY INVOKER`** so every table read and write inside the transaction continues to enforce existing RLS policies for the authenticated caller. Existing `20261208000003`/`000004` RPCs MUST be classified individually before writing forward-only migrations (never editing existing migrations in place), with full schema qualification (`public.<table>`, `auth.uid()`, `pg_catalog.pg_advisory_xact_lock`, `extensions.*`) wherever `SET search_path = ''` is applied.

### 2. Explicit Concurrency Contract Under `READ COMMITTED`

A single Postgres transaction under default `READ COMMITTED` isolation guarantees **atomicity**, **NOT mutual exclusion**. Two concurrent requests (e.g., simultaneous expense edits, double-click settlements, or concurrent cycle closes) still read the same committed snapshot before either commits, causing lost updates and write skew unless serialized explicitly.

Every financial ledger RPC MUST implement the following concurrency contract:

1. **Per-group / per-cycle serialization via `pg_advisory_xact_lock(...)`:**
   - Do **NOT** use `SELECT ... FOR UPDATE` on parent `groups` or `billing_cycles` inside `SECURITY INVOKER` RPCs. PostgreSQL evaluates both SQL `UPDATE` privileges and the table's `FOR UPDATE` RLS `USING` policy on `SELECT ... FOR UPDATE`, which silently returns 0 rows or raises `permission denied` for non-admin members (and loosening `groups` `UPDATE` RLS would allow regular members to mutate group settings).
   - Instead, serialize concurrent ledger mutations per group/cycle using transaction-scoped advisory locks keyed deterministically (e.g., `PERFORM pg_advisory_xact_lock(hashtextextended('group:' || p_group_id::text, 0));`), acquired in deterministic sorted key order whenever locking multiple anchors to prevent deadlocks.
   - **Session-scoped `pg_advisory_lock()` is strictly forbidden**, as session-level locks leak across clients under Supabase's Supavisor transaction pooling (port `6543`). `pg_advisory_xact_lock()` releases automatically on `COMMIT`/`ROLLBACK`.
   - **Boundary note:** `pg_advisory_xact_lock()` guards only the PostgreSQL transaction itself, not out-of-band external or Supabase Storage calls performed before/after the RPC returns.
2. **Row-level `SELECT ... FOR UPDATE` only on caller-updatable targets:**
   - Reserve `SELECT ... FOR UPDATE` strictly for target rows the caller is genuinely authorized to update under RLS (such as the caller's own unlocked `expenses` row) or use atomic conditional `UPDATE ... WHERE` predicates.
3. **Database-enforced invariants & idempotency:**
   - Pair RPC serialization with idempotency keys (preventing duplicate submissions on retry) and DB-level `CHECK` constraints or `DEFERRABLE INITIALLY DEFERRED` constraint triggers to enforce ledger-balance invariants at commit time.

### 3. `INSERT ... RETURNING` & Soft-Delete RLS Chicken-and-Egg Resolution

In PostgreSQL, `INSERT ... RETURNING` (including Supabase's `.insert().select()`), `ON CONFLICT DO UPDATE`, and `UPDATE ... RETURNING` evaluate the table's **`FOR SELECT` RLS policy** against the newly written row—and `AFTER INSERT` triggers fire _after_ `RETURNING`.

- **Group creation trap:** If a `SECURITY INVOKER` RPC executes `INSERT INTO groups ... RETURNING id` _before_ inserting the creator into `group_members`, and `groups`'s `FOR SELECT` policy checks `group_members`, PostgreSQL rejects the statement with `42501: new row violates row-level security policy`.
- **Soft-delete trap:** Similarly, on any table whose `FOR SELECT` RLS policy filters `deleted_at IS NULL`, a soft-delete `UPDATE ... SET deleted_at = now() ... RETURNING` (or `UPDATE ... WHERE`) evaluates the `FOR SELECT` policy against the _new_ row and triggers the exact same `42501` error.

Creation and soft-delete RPCs MUST resolve this explicitly using one of these approved patterns:

1. Include `created_by = (select auth.uid())` in `groups`'s `FOR SELECT` policy so the creator can read the row during `INSERT ... RETURNING`; or
2. Pre-generate the UUID (`v_group_id := gen_random_uuid()`) inside the RPC and avoid `RETURNING` until after the `group_members` row is inserted; or
3. Classify atomic group-creation-with-owner (or soft-delete where `FOR SELECT` must exclude deleted rows) as an explicit, narrowly scoped `SECURITY DEFINER` exception hardened per Section 4.

### 4. Strict `SECURITY DEFINER` Exception Hardening & `LANGUAGE SQL` Inlining Caveat

`SECURITY DEFINER` is reserved strictly for flows that legitimately require cross-row elevation (such as redeeming a signed group invite before the caller is a member, or narrow atomic creation/soft-delete exceptions documented above).

Every `SECURITY DEFINER` function MUST satisfy all four requirements (enforced deterministically by `migration-audit` and CI Splinter lints `0011`, `0028`, `0029`):

1. Explicit `SET search_path = ''` on the function definition (using schema-qualified table/function references inside the body).
2. Explicit caller authentication (`auth.uid() IS NOT NULL`) and domain authorization / membership checks inside the function body.
3. Full privilege revocation across **all three** default grantee scopes, followed by minimal explicit `GRANT`:
   ```sql
   REVOKE EXECUTE ON FUNCTION public.<fn_name>(<arg_types>) FROM PUBLIC, anon, authenticated;
   -- Grant strictly to the required role:
   --   service_role for admin/cron RPCs,
   --   authenticated ONLY for user RPCs with internal auth.uid() checks,
   --   NO grant for trigger functions.
   GRANT EXECUTE ON FUNCTION public.<fn_name>(<arg_types>) TO authenticated;
   ```
4. **Lock down future functions by default** via a two-statement `ALTER DEFAULT PRIVILEGES` migration scoped explicitly with `FOR ROLE postgres` (noting that `ALTER DEFAULT PRIVILEGES` affects only _newly created_ functions—pre-existing functions still require explicit `REVOKE EXECUTE`, and `supabase_admin` defaults cannot be modified):
   ```sql
   ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
   ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
   ```

**`LANGUAGE SQL` Inlining Caveat:** For PL/pgSQL write RPCs, `SET search_path = ''` carries no planner penalty. However, on read-only `LANGUAGE SQL` helper functions, adding `SET search_path = ''` prevents PostgreSQL from inlining the function and can disable index pushdown. Any `LANGUAGE SQL` helper refactored to satisfy Splinter `0011` MUST be verified with `EXPLAIN (ANALYZE, BUFFERS)` against the scaled dataset (see [ADR-0015](./0015-verification-harness-ephemeral-supabase-ci-and-two-speed-loop.md)).

### 5. Zero-Infra Static Atomicity Ratchet (Shipped in Wave 1)

To stop new multi-mutation debt immediately without blocking unrelated PRs:

- Introduce a deterministic Tier 1 AST gate (`verifications/tier1/arch/verify-ledger-atomicity.mjs`) that traverses each exported method's **local call graph** across both `src/services/*.ts` (catching >1 mutating `supabase-js` call `.insert`/`.update`/`.upsert`/`.delete`) and `src/controllers/*.controller.ts` (catching >1 mutating service/RPC call in a single controller action, closing the bypass where sequential writes are split across private helpers or single-table services).
- Existing multi-mutation flows (the 5 audited controller methods above) are tracked in a `CODEOWNERS`-protected **ratchet-only allowlist**: CI fails if the allowlist grows or gains any new entry, and entries are removed in separate remediation PRs (with lease-based async workers such as `reportOutboxController.runCron` either consolidated or explicitly audited with lease-recovery invariants).
- Extend `verifications/tier1/db/check-migrations.mjs` in Wave 1 to enforce the `SECURITY DEFINER` hardening rules (`SET search_path = ''` + `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`).

## Consequences

- **Positive:** Eliminates partial-write ledger corruption and `READ COMMITTED` double-submit race conditions; preserves RLS defense-in-depth by default; closes `PUBLIC`/`anon`/`authenticated` `SECURITY DEFINER` privilege leaks before Splinter/production; stops new multi-mutation service debt immediately in Wave 1.
- **Negative:** Moves multi-table write orchestration from TypeScript services into PostgreSQL PL/pgSQL migrations, increasing SQL review rigor and requiring live Supabase RLS/RPC integration testing (addressed by [ADR-0015](./0015-verification-harness-ephemeral-supabase-ci-and-two-speed-loop.md) Wave 2).
- **Risks & Mitigations:**
  - _Deadlocks from inconsistent lock ordering:_ Mitigated by mandating deterministic sorted lock keys for `pg_advisory_xact_lock(...)`.
  - _Hidden `42501` RLS errors on `RETURNING`:_ Mitigated by requiring live `test:rls` + authenticated E2E execution against the ephemeral Supabase CI stack before any future RPC remediation PRs land.
