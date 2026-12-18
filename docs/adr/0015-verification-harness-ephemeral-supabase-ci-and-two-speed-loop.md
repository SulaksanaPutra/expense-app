# ADR-0015: Verification Harness Hardening, Ephemeral Supabase CI & Two-Speed Loop

- **Status:** Proposed (Extends [ADR-0008](./0008-three-tier-independent-verification.md); pairs with [ADR-0014](./0014-ledger-atomicity-and-concurrency-via-postgres-rpcs.md))
- **Date:** 2026-12-12

## Context

[ADR-0008](./0008-three-tier-independent-verification.md) established LedgerSplit's three-tier verification perimeter. Production and refactor audits have since shown that breaking cross-layer regressions—such as client-backend API contract drift, unguarded runtime/UI errors, and subtle DB/RLS misconfigurations—can still pass every existing gate when isolated unit mocks diverge from real backend responses and CI skips live runtime verification. Specifically, five structural blind spots remain in the current harness:

1. **Suppression & stub escape hatches:** `eslint.config.mjs` does not set `reportUnusedDisableDirectives: "error"`, `npm run lint` lacks `--max-warnings=0`, and no Tier 1 gate blocks newly added `eslint-disable`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `nosemgrep`, Stryker disable, coverage ignores, or AI half-baked production stubs (`"for now"`, `"placeholder"`, `"simplified"`) or dead wiring (`knip`).
2. **Client-backend contract & E2E meta-test blind spots (retroactively baselined):** Prior to the recent Tier 1 patch, `check-anti-mocking.mjs` only counted `vi.mock`/`vi.spyOn` calls (`< 6`), ignored `e2e/*.spec.ts`, missed `globalThis.fetch = ...` stale-`200` mocks, and `stryker.config.mjs` only mutated 4 pure math files.
3. **Secret-gated / incomplete CI runtime stack:** In `.github/workflows/tier1-aspect-router.yml`, Playwright only visits `/login` (none of the 3 existing authenticated specs in `e2e/` run in CI), `test:rls` and Atlas are skipped unless staging/cloud secrets are configured, Schemathesis v4 is opt-in (`ENABLE_SCHEMATHESIS_LIVE=true`), and the DB job uses bare `postgres:17-alpine` without Supabase's `auth`/`storage` schemas, roles, or `hypopg`.
4. **Blind query-plan benchmarking:** `supabase/seed.sql` is only 399 lines, and `verifications/tier2/db-explain-hypopg.py` skips whenever `STAGING_DB_RO_URI` is unset. Without realistic table cardinality, `VACUUM ANALYZE`, and authenticated JWT impersonation, PostgreSQL selects `Seq Scan` on tiny tables or bypasses RLS as superuser.
5. **Local `.hook/server.mjs` inner-loop latency:** Measured full `npm run verify:tier1:all` takes ~1m33s (`lint` ~89s, `vitest` ~83s, `typecheck` ~16s, plus `stryker` 30–150s), whereas the 13 fast static gates finish in ~3–5s. Slow local hooks incentivize `--no-verify` bypasses or stalled agent loops.

## Decision Drivers

1. **Anti-bypass integrity:** Prevent AI workers or PR authors from silently weakening linters, type checks, coverage, or test contracts to force a green build.
2. **Secret-free PR verification:** Run `splinter.sql`, `test:rls`, Schemathesis, authenticated E2E, and realistic `EXPLAIN`/`hypopg` checks on every relevant PR without exposing staging credentials.
3. **Planner & tooling accuracy:** Avoid known pitfalls in Atlas (non-empty DB errors), Splinter (fresh-DB `INFO` false positives), HypoPG (`EXPLAIN ANALYZE` incompatibility), Supabase JWT impersonation (`request.jwt.claims`), and ESLint caching (type-aware staleness).
4. **Two-speed developer/agent ergonomics:** Deliver ~10–20s inner-loop feedback via `.hook/server.mjs` while enforcing the complete uncached matrix in CI.

## Considered Options

### Ephemeral CI Database Stack

1. **Pinned `supabase/setup-cli` + `supabase start -x` (with Atlas isolated on a separate clean PG 17 DB) (Chosen)**
   - _Good_, because one secret-free CI stack unlocks upstream `splinter.sql` (including lints beyond CLI v3.3.0's `0024` cap), live `test:rls`, the 3 existing authenticated Playwright specs, Schemathesis, and `hypopg`/`pg_stat_statements`.
   - _Good_, because isolating Atlas on a clean PG 17 DB avoids Atlas's `connected database is not clean: found schema "auth"` abort.
   - _Neutral_, because CI runners must budget Docker memory/startup time (mitigated by excluding unused services via `-x`).
2. **Bare `postgres:17-alpine` service container for everything (Rejected)**
   - _Bad_, because it lacks Supabase's `auth`/`storage` schemas, `anon`/`authenticated` roles, PostgREST, GoTrue (needed for authenticated E2E), and `hypopg`.
3. **Staging Supabase secrets on PRs (Rejected)**
   - _Bad_, because untrusted PRs cannot safely access staging secrets and shared staging state causes cross-PR flakiness.

### Scale Query-Plan Verification

1. **Post-E2E CI-only `generate_series()` (50k–100k rows) + `VACUUM ANALYZE` + authenticated `db-explain-hypopg.py` (Chosen)**
   - _Good_, because it keeps `supabase/seed.sql` small for local dev and E2E while giving PostgreSQL realistic table cardinality, populated visibility maps, and true RLS-enforced plans.
   - _Neutral_, because `pggate` can be evaluated later as a complement (`pggate check` is free under FSL-1.1-MIT; `--base` PR diff gating is a paid commercial `Guard` feature at \$19/repo/month).
2. **Expanding `supabase/seed.sql` to 100k rows (Rejected)**
   - _Bad_, because it slows local `supabase start` and breaks deterministic small-fixture E2E tests.

### Local Fast Loop vs. Full CI

1. **Two-speed harness + Wave 1 `TIMING=1` ESLint profiling (Chosen)**
   - _Good_, because workers get ~10–20s feedback from fast static gates + changed-file `eslint --cache` + `vitest related` while CI runs full uncached `eslint`, full `vitest`, `knip`, and `stryker`.
2. **Running full `lint` + full `vitest` + `stryker` on every `.hook/server.mjs` call (Rejected)**
   - _Bad_, because ~1.5–3m round-trips stall parallel workers and encourage bypasses.

## Decision

### 1. Retroactive Baseline (Already Shipped in Tier 1)

This ADR formally adopts the following Tier 1 gates already implemented in `verifications/tier1/` as permanent baseline controls:

- **`verifications/tier1/arch/verify-client-http-contracts.mjs`:** AST guard enforcing `fetchJsonOrEmptyList` / `fetchJsonOrNull` on 404-for-empty collection/report/search/optional-singleton GET endpoints and forbidding `res.ok ? res.json() : null` and silent `catch` blocks around `fetch`.
- **Expanded `verifications/tier1/semgrep/check-anti-mocking.mjs`:** Audits both `tests/**/*.test.{ts,tsx}` and `e2e/**/*.spec.ts`, detecting direct `globalThis.fetch =` / `window.fetch =` stale-`200` mocks without `404 RECORD_NOT_FOUND` coverage and requiring `./helpers/error-guard` in every E2E spec.
- **Expanded `verifications/tier1/business-logic/stryker.config.mjs`:** Mutates `src/utils/http.ts`, `src/lib/errors/http.ts`, and `src/lib/supabase/wrapper.ts` alongside the 4 core ledger math/cycle modules, with canonical host config resolution in `run-tier1-local.mjs`.

### 2. Anti-Bypass Suppression Controls, `src/` Stub Scanning & Knip Category Ratchet

1. **ESLint strictness:** Configure `linterOptions: { reportUnusedDisableDirectives: "error" }` in `eslint.config.mjs` and run `eslint --max-warnings=0` in CI.
2. **Suppression escape-hatch gate:** Add a deterministic Tier 1 diff/AST check rejecting newly added `eslint-disable`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `nosemgrep`, Stryker disable comments, and coverage ignores (`v8 ignore`, `c8 ignore`, `istanbul ignore`) unless accompanied by a reviewed justification or explicit allowlist entry.
3. **`src/` production-stub scanner:** Scan added lines in `src/` for known agent half-baked markers (`"for now"`, `"for simplicity"`, `"simplified"`, `"in a real implementation"`, `"as a fallback"`, mocks/stubs outside test directories, newly introduced `TODO`s). Restrict `"placeholder"` matching strictly to **comments and non-JSX files** (`src/services/`, `src/lib/`) to avoid false positives on React `<input placeholder="..." />` attributes.
4. **Knip dead-code ratchet:** Adopt `knip` with Next.js App Router and Playwright plugins configured in `knip.json`. Clean categories in cascade order (`--files` → `--dependencies` → `--exports`) and **lock cleaned categories (`files`, `dependencies`) to `"error"` (`0` allowed)** rather than relying long-term on `--max-issues <N>`, which permits silent "net-zero swaps" (removing 1 legacy dead export while adding 1 new one). Every `ignore` entry in `knip.json` requires a documented reason.
5. **`CODEOWNERS` perimeter expansion:** Extend `.github/CODEOWNERS` protection to `eslint.config.mjs`, `knip.json`, `verifications/tier1/business-logic/stryker.config.mjs`, and all ratchet baseline/allowlist files so PR authors/agents cannot loosen gate tolerances in the same PR.

### 3. Ephemeral Pinned Supabase CI Stack, Isolated Atlas DB & Severity-Gated Splinter

1. **Pinned CLI & PG 17 configuration:**
   - Pin an explicit `supabase/setup-cli` version `>= 3.4.0` (strictly `>= 3.1.0` so `supabase/config.jsonc` is never silently ignored; never `latest`, accounting for CLI v3 making DB commands local-by-default and requiring `--yes` for hosted actions) and keep `"major_version": 17` pinned in `supabase/config.jsonc` (verified sole config file—no shadowed `supabase/config.toml`).
   - Run `supabase config validate` (offline exit `0`/`1`) as a fast Tier 1 DB config check, and enforce an agent guardrail forbidding `--yes` / `SUPABASE_YES` on hosted Supabase targets without explicit user confirmation.
   - Start the ephemeral stack with unused services excluded:
     ```bash
     supabase start -x studio,imgproxy,logflare,vector,mailpit,postgres-meta,edge-runtime,supavisor
     ```
     _(CLI v3.0.0 removed `inbucket` in favor of `mailpit` / `[local_smtp]`; exact `-x` service names MUST be verified against `supabase start --help` for the pinned CLI version in Wave 2. Note also that standard GitHub Actions runners sit near Supabase's ~7 GB RAM recommendation, and services still enabled in `supabase/config.jsonc` may still pull images on clean CI volumes.)_
2. **Isolate Atlas `migrate lint` on a dedicated clean PG 17 DB:**
   - Never point `atlas migrate lint --dev-url` at the running `supabase start` database—Atlas aborts on non-empty databases with `connected database is not clean: found schema "auth"`. Keep Atlas pointed at its own dedicated clean PG 17 database (with a baseline SQL file if migrations reference `auth.users`).
3. **Severity-gated upstream `splinter.sql`:**
   - Run upstream Supabase `splinter.sql` via `psql` against the `supabase start` DB (running `SET pgrst.db_schemas = 'public';` or the configured exposed schemas first) so checks beyond CLI v3.3.0's `0024` cap (`0025`, `0028`, `0029`) are covered.
   - Apply an explicit CI severity gate backed by a **`CODEOWNERS`-protected exact `cache_key` allowlist**:
     - **Blocking (`FAIL`):** All `ERROR` lints, security/RLS `WARN` lints (`0003_auth_rls_initplan`, `0006_multiple_permissive_policies`, `0010_security_definer_view`, `0011_function_search_path_mutable`, `0013_rls_disabled_in_public`, `0016_materialized_view_in_api`, `0024_permissive_rls_policy`, `0028_anon_security_definer_function_executable`, `0029_authenticated_security_definer_function_executable`), plus explicitly opted-in `INFO` `0001_unindexed_foreign_keys`.
     - **Temporary legacy baseline:** Temporarily baseline pre-existing `20261208000003`/`000004` findings so PRs stay green while remediation is tracked separately.
     - **Audited permanent exceptions (`0029` only):** Maintain a separate audited permanent-exception section strictly for intentional `authenticated`-executable `SECURITY DEFINER` RPCs (`0029` fires on every `authenticated`-executable `SECURITY DEFINER` function even when `auth.uid()` is verified inside the body). **Zero allowlist entries are permitted for `0028` (`anon`).**
     - **Non-blocking / ignored in CI:** Runtime-usage `INFO` lints such as `0005_unused_index` (which always fire on a freshly booted DB with zero production scan stats).
4. **Un-gate live RLS, Schemathesis & Authenticated Playwright E2E on PRs:**
   - Run `npm run test:rls` against the ephemeral `supabase start` stack on every DB/security PR (zero staging secrets needed).
   - Enable Schemathesis v4 automatically whenever `src/app/api/**` or `docs/architecture/openapi.json` changes.
   - Run the **3 existing authenticated Playwright specs** (`e2e/app-shell.spec.ts`, `e2e/mobile-views.spec.ts`, `e2e/cross-spec-regression.spec.ts`) plus a new `e2e/empty-states.spec.ts` (all wired to `./helpers/error-guard`) against the ephemeral CI stack.

### 4. Post-E2E Synthetic Scale Seeding (`VACUUM ANALYZE`, `HypoPG` & Authenticated `EXPLAIN`)

1. **Isolated synthetic seed (50k–100k rows):** Add a deterministic CI-only SQL generator (`generate_series()`) strictly **outside `supabase/seed.sql`**, executed in a post-E2E step or dedicated job so local dev and E2E fixtures remain lightweight.
2. **Mandatory `VACUUM ANALYZE;`:** Always run `VACUUM ANALYZE;` (not `ANALYZE` alone) after bulk loading so PostgreSQL's Visibility Map is populated and `Index Only Scan` benchmarks do not trigger artificial heap fetches.
3. **Authenticated JWT impersonation with non-null assertion:** Never run `EXPLAIN` as `postgres` superuser (which bypasses RLS). Wrap every `verifications/tier2/db-explain-hypopg.py` query inside a rolled-back transaction impersonating a seeded user via JSON `request.jwt.claims`:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL request.jwt.claims = '{"sub":"<seeded-user-uuid>","role":"authenticated"}';
   -- Assert auth.uid() resolved (prevents silent 0-row null-claim plans):
   SELECT auth.uid() = '<seeded-user-uuid>'::uuid;
   -- ... EXPLAIN ...
   ROLLBACK;
   ```
4. **Two-step `EXPLAIN` vs. `HypoPG` protocol:**
   - Enable `CREATE EXTENSION IF NOT EXISTS hypopg;` and `pg_stat_statements` before running `db-explain-hypopg.py`.
   - Because PostgreSQL **ignores `HypoPG` hypothetical indexes during `EXPLAIN ANALYZE`** (falling back to `Seq Scan`), `db-explain-hypopg.py` MUST split measurement into two calls:
     1. Run `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` once for actual baseline execution time, buffer hits, and visibility-map validation.
     2. For candidate index simulation, compare plain **`EXPLAIN (FORMAT JSON)`** (without `ANALYZE`) before and after `hypopg_create_index(...)`, followed by `hypopg_reset()` (noting `HypoPG` is session-local and supports `btree`, `brin`, `hash`, and `bloom` indexes only—not `GIN`/`GiST`).

### 5. Two-Speed Verification Harness & ESLint Bottleneck Audit

1. **Diagnose the 89s `lint` bottleneck first (Wave 1):** Run `TIMING=1 npx eslint .` to identify why full `lint` (~89s) is 5.5x slower than `tsc` (~16s) (e.g., redundant `import/no-cycle` duplicating `dependency-cruiser`, formatting rules, or overly broad type-aware globs) and remove the root bottleneck before tuning caches.
2. **Fast Inner Loop (`.hook/server.mjs` & default local `verify:tier1`, target ~10–20s):**
   - Run all fast static Tier 1 gates (~3–5s in parallel, including anti-bypass, stub scanner, client HTTP contracts, anti-mocking, and static atomicity ratchet).
   - Run changed-files-only `eslint --cache --cache-strategy content` (**explicitly documented as a local best-effort heuristic only—NEVER cached in CI**, because ESLint's file hash misses cross-file type changes in `typescript-eslint` type-aware rules).
   - Run `vitest related <changed-files> --run --passWithNoTests`, with explicit fallback to full `vitest --run` whenever config files (`vitest.config.*`, `tsconfig.json`, `package.json`), test fixtures, or `supabase/migrations/**` change (compensating for `vitest related`'s static-import-only graph).
   - Run incremental `tsc --noEmit`.
   - Move `stryker` out of the default `.hook/server.mjs` loop into CI + explicit `--gate=stryker`.
3. **Full Matrix (CI & local `--aspect=all`):**
   - Uncached full `eslint --max-warnings=0`, full `vitest --run`, `dependency-cruiser`, `knip`, `stryker`, and the ephemeral Supabase CI suite (Section 3 & 4).

## 2-Wave Verification Harness Rollout Plan

| Wave       | Scope                                                                                                                                                                                                                                                                                                                                                                                                           | Immediate Value                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wave 1** | Anti-bypass suppression/stub gates, `eslint` strictness + `TIMING=1` audit, Knip category ratchet, `CODEOWNERS` expansion, two-speed local runner, **AND** zero-infra static atomicity ratchet (`verify-ledger-atomicity.mjs` + `migration-audit` `SECURITY DEFINER` rule from [ADR-0014](./0014-ledger-atomicity-and-concurrency-via-postgres-rpcs.md)).                                                       | Stops suppression bypasses, dead code, AI stubs, and new multi-mutation service/controller debt immediately while cutting local `.hook` latency to ~10–20s. |
| **Wave 2** | Pinned ephemeral Supabase CI stack (`supabase start -x ... mailpit`) isolated from Atlas's clean PG 17 DB, severity-gated upstream `splinter.sql` (with temporary legacy baseline + permanent `0029` allowlist), live `test:rls`, CI authenticated E2E (3 existing specs + `empty-states.spec.ts`), automatic Schemathesis, and post-E2E 50k–100k seed (`VACUUM ANALYZE` + `hypopg` + authenticated `EXPLAIN`). | Establishes the full secret-free DB + RLS + E2E + query-plan safety net on every PR without touching application or SQL RPC code.                           |

_(Remediating legacy allowlisted RPCs and controller flows is strictly out of scope for ADR-0015 and handled separately under [ADR-0014](./0014-ledger-atomicity-and-concurrency-via-postgres-rpcs.md).)_

## Consequences

- **Positive:** Closes agent self-grading loopholes (suppressions, stubs, dead code, stale mocks, unguarded E2E); brings real RLS, Splinter, E2E, and scale-accurate `EXPLAIN`/`HypoPG` checks into secret-free PR CI; keeps `.hook/server.mjs` inner loops fast (~10–20s) without weakening CI enforcement.
- **Negative:** Adds CI runner startup/memory overhead for `supabase start -x` and post-E2E synthetic seeding; requires maintaining a pinned Supabase CLI version and `CODEOWNERS`-governed ratchet baselines.
- **Risks & Mitigations:**
  - _Stale local ESLint cache masking cross-file type errors:_ Mitigated by restricting `--cache` strictly to the local fast loop and always running uncached `eslint --max-warnings=0` in CI.
  - _`vitest related` missing dynamic/fixture-driven tests:_ Mitigated by explicit fallback triggers to full `vitest --run` on config/fixture/migration edits and full `vitest --run` in CI.
