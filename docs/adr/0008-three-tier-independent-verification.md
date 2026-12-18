# ADR-0008: Aspect-Routed Three-Tier Independent Verification System

- **Status:** Accepted
- **Date:** 2026-12-06

## Context

LedgerSplit handles integer minor-unit financial splits, debt simplification, hybrid expense locking, and multi-tenant Supabase RLS boundaries across a Next.js 16 / React 19 / PostgreSQL 17 stack. Standard unit tests (`tests/`) and E2E tests (`e2e/`) are necessary but insufficient on their own:

- Feature PRs—whether human- or AI-authored—routinely edit `src/`, `tests/`, and `package.json` in the same branch, creating a self-grading risk where assertions, mocks, or lint checks can be weakened to force a green build.
- Mock-heavy unit tests do not prove assertion strength or uncover subtle edge cases across random financial inputs, SQL migration locks, client/server secret leaks, visual mobile clipping, or query-plan regressions.
- Running slow, secret-dependent, or AI-based checks on every PR would inflate CI latency, expose API keys to untrusted PR branches, and introduce non-deterministic merge blocks.

## Decision

1. **Trust-Zone Separation & Tamper Resistance:**
   - Verification rules, checklists, and harnesses live outside application source under `verifications/` and protected specs under `docs/specs/`, governed by `.github/CODEOWNERS` and `.github/ruleset-main-verification-perimeter.json`.
   - In GitHub Actions, verification scripts are checked out from `base.sha` (Tier 1) or `main` (Tier 2/3) into `_trusted_verifications/` with `persist-credentials: false`, so a PR branch cannot modify its own grading logic.
   - Local `npm` convenience scripts in `package.json` (`verify:tier1`, `verify:tier1:all`, `test:mutation`, `test:a11y`) are strictly developer ergonomics; CI invokes the protected scripts directly.

2. **Three-Tier Verification Architecture:**
   - **Tier 1 — Aspect-Routed Deterministic PR Gates (`.github/workflows/tier1-aspect-router.yml`, `verifications/tier1/run-tier1-local.mjs`):** Zero-LLM, deterministic checks routed by changed file paths across 6 orthogonal aspects (`ui-ux`, `database`, `backend-api`, `business-logic`, `architecture`, `security`) and aggregated by `verification-gate-summary`. Orchestrates existing Vitest/Playwright/lint/typecheck/build checks alongside `fast-check` property tests, StrykerJS incremental mutation testing (`>= 70%` on core ledger math), `dependency-cruiser`, Semgrep taint analysis, Squawk PG17 lock-safety linting, OpenAPI/Schemathesis contract checks, `@axe-core/playwright` a11y + mobile geometry (`375x812`, `390x844`), and anti-mocking audits.
   - **Tier 2 — Post-Merge Grounded Advisory Audits (`.github/workflows/tier2-grounded-ai.yml`):** Non-blocking (`continue-on-error: true`) audits triggered on `push` to `main`/`release/*` or `workflow_dispatch`, isolating secrets (`GEMINI_API_KEY`, `STAGING_DB_RO_URI`) from PR branches. Covers multimodal mobile visual audits (`visual-audit.mjs`), read-only Postgres `EXPLAIN (ANALYZE, BUFFERS)` + `hypopg` index benchmarks (`db-explain-hypopg.py`), and call-graph-anchored Semgrep diff triage (`security-triage.mjs`). Outputs downloadable JSON/screenshot artifacts and degrades gracefully to capture-only/dry-run mode when optional keys are absent.
   - **Tier 3 — Isolated Exploratory Evaluator (`.github/workflows/tier3-evaluator.yml`):** Sandboxed read-only Playwright MCP evaluator with hard cost/runtime caps (`maxTurns = 45`, `timeout-minutes: 25`), deterministic 3-state verdict scoring (`PASS` / `FAIL` / `UNKNOWN_FLAG_HUMAN`), SHA-256 evidence bundles, automatic GitHub Issue creation, and Tier 1 regression graduation (`graduate-ratchet.mjs`). Kept on manual `workflow_dispatch` only until the evaluator container is built and justified.

3. **Environment & Staging Strategy:**
   - `main` (the current Vercel + Supabase deployment) is designated as the **staging environment** (`STAGING_PREVIEW_URL` and `STAGING_SUPABASE_*` secrets), while production will be isolated under a separate `release` / versioning deployment later.
   - Live RLS integration tests (`npm run test:rls`) and full read-write Tier 3 exploratory E2E flows run against the `main` staging Supabase project using ephemeral test fixtures (`[TIER3-E2E]` / temporary RLS test users) with deterministic `finally` cleanup.

4. **Shadow-to-Blocking Rollout:**
   - All Tier 1 gates launch in non-blocking shadow mode (`continue-on-error: true`, ruleset `enforcement: "evaluate"` with admin bypass) and track false positives in `verifications/shadow-audit-ledger.json`. Gates graduate from `shadow` to `blocking` only once observed false-positive rates stay `<= 10%` and baseline checklists are owner-approved.

## Consequences

- **Positive:** Prevents AI or human PRs from silently weakening verification gates; keeps local pre-flight checks (`npm run verify:tier1`) fast and pure Node.js while offloading heavier Docker/Python/Stryker checks to PR CI; isolates API keys and DB credentials from PRs; establishes an Explore -> Confirm -> Graduate ratchet so confirmed defects become permanent Tier 1 regression tests.
- **Negative:** Adds maintenance overhead across `verifications/` and `.github/workflows/`; requires GitHub Secrets/Variables (`STAGING_SUPABASE_*`, `GEMINI_API_KEY`, `STAGING_PREVIEW_URL`) to activate live RLS and Tier 2 AI/visual audits; requires provisioning a separate production Vercel + Supabase environment once `release` versioning is introduced.
