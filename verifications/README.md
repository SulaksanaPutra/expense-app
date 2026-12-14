# LedgerSplit Verification Operations Guide

LedgerSplit uses an **Aspect-Routed Three-Tier Independent Verification System** tailored to Next.js 16, React 19, TypeScript 5.9, Tailwind CSS 4, and Supabase / PostgreSQL 17. Verification artifacts live outside the application authoring boundary so feature PRs (human or AI-authored) cannot silently weaken their own gates.

---

## 1. Trust Zones & Control Plane

| Path | Trust Zone | Code Owners | Protection Mechanism |
| --- | --- | --- | --- |
| `src/`, `supabase/migrations/` | Untrusted (PR Author) | `@ledgersplit/app-eng`, `@ledgersplit/data-eng` | Routed through Tier 1 deterministic gates |
| `docs/specs/`, `docs/architecture/openapi.json` | Protected (Spec-Anchored) | `@ledgersplit/product-spec-owners`, `@ledgersplit/qa-verification-owners`, `@ledgersplit/appsec-owners` | CODEOWNER review required via Ruleset |
| `scripts/`, `verifications/checklists/`, `verifications/tier1/`, `verifications/tier2/`, `verifications/tier3/` | Protected (Read-Only to Agents) | `@ledgersplit/qa-verification-owners`, `@ledgersplit/dba-owners`, `@ledgersplit/appsec-owners`, `@ledgersplit/platform-sec` | Dual-checkout pinned to `base.sha` (Tier 1) or `main` (Tier 2/3) |
| `.github/CODEOWNERS`, `.github/workflows/`, `.github/ruleset-main-verification-perimeter.json` | Protected Control Plane | `@ledgersplit/pipeline-owners` | Self-owned in `CODEOWNERS`; `bypass_actors: []` in Ruleset |

The GitHub Repository Ruleset (`.github/ruleset-main-verification-perimeter.json`) enforces `require_code_owner_review: true`, `dismiss_stale_reviews_on_push: true`, `require_last_push_approval: true`, and a single required status check pinned to GitHub Actions (`integration_id: 15368`): **`verification-gate-summary`**. Because `verification-gate-summary` runs with `if: always()` over all path-routed aspect jobs (plus `tier1-verification-self-test`), skipped jobs on unrelated PRs never stall merges.

---

## 2. The 6 Orthogonal Verification Aspects

Each aspect has a machine-readable YAML checklist in `verifications/checklists/` anchored to a protected behavioral spec in `docs/specs/`:

| Aspect | Checklist | Spec Anchor | Primary Verifiers |
| --- | --- | --- | --- |
| **UI / UX** | `verifications/checklists/ui-ux.yaml` | `docs/specs/ui-ux-contract.md` | `@axe-core/playwright`, mobile geometry (`375x812`, `390x844`), `audit-a11y-dom-ids.mjs`, `audit-arbitrary-classes.mjs`, Tier 2 visual audit |
| **Database** | `verifications/checklists/database.yaml` | `docs/specs/ledger-invariants.md` | `check-migrations.mjs`, Squawk PG 17, optional Atlas lint, `npm run test:rls`, Tier 2 `EXPLAIN`/`hypopg` |
| **Backend API** | `verifications/checklists/backend-api.yaml` | `docs/specs/tenant-isolation.md` | `openapi-contract-check.mjs`, Schemathesis v4 + custom hooks, `typecheck` + `build` |
| **Business Logic** | `verifications/checklists/business-logic.yaml` | `docs/specs/ledger-invariants.md` | Vitest property-based & state-machine tests (`INV-1`–`INV-7`), StrykerJS incremental mutation (`>= 70%`), Tier 3 DB parity |
| **Architecture** | `verifications/checklists/architecture.yaml` | `docs/specs/tenant-isolation.md` | `dependency-cruiser` (cycles, domain purity, server-only isolation), `typecheck`, `lint`, `build` |
| **Security** | `verifications/checklists/security.yaml` | `docs/specs/tenant-isolation.md` | Semgrep taint SARIF (`tenant-taint-rules.yaml`), `check-anti-mocking.mjs`, cross-group IDOR checks, Tier 2 call-graph triage |

---

## 3. The 3 Verification Tiers

### Tier 1 — Blocking Per-PR Deterministic Gates (`.github/workflows/tier1-aspect-router.yml`)
- Zero LLM variance, deterministic exit codes (`0` pass, non-zero fail).
- Triggered per PR via `dorny/paths-filter@v4` so PRs only pay latency for modified aspects.
- Runs `npm ci --ignore-scripts` before checking out `_trusted_verifications/` from `github.event.pull_request.base.sha` with `persist-credentials: false` so a PR branch cannot tamper with its own verification configs.

### Tier 2 — Grounded AI Advisory Audits (`.github/workflows/tier2-grounded-ai.yml`)
- Runs on `main`, `release/*`, and `workflow_dispatch`—never blocks PR merges and never exposes API keys to untrusted PR branches.
- Models analyze **only** deterministically captured runtime evidence:
  - **Visual Audit (`verifications/tier2/visual-audit.mjs`)**: rendered `375x812` & `390x844` screenshots + DOM bounding boxes paired with directly injected clauses from `verifications/checklists/ui-ux.yaml`.
  - **DB Performance Audit (`verifications/tier2/db-explain-hypopg.py`)**: real PostgreSQL 17 `EXPLAIN (ANALYZE, BUFFERS)` plans via a read-only `verifier_ro` role, with candidate indexes validated in session memory via `hypopg` (never auto-applied).
  - **Security Triage (`verifications/tier2/security-triage.mjs`)**: call-graph-anchored triage of authorization, RLS, and invite-token diffs into `TRUE_POSITIVE`, `FALSE_POSITIVE`, or `UNKNOWN`.

### Tier 3 — Isolated Read-Only Exploratory Evaluator (`.github/workflows/tier3-evaluator.yml`)
- Runs nightly (`0 2 * * 1-5` UTC), on `rc-*` tags, and on `workflow_dispatch`.
- Dual-checkouts `target-app` and `trusted-harness` (pinned to `main`), boots an ephemeral seeded preview stack (`docker-compose.preview.yaml`), and runs a hardened container (`--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--user 10001:10001`, `--tmpfs /tmp:size=512m`) with Playwright MCP.
- Computes a deterministic three-state verdict (`PASS` = exit `0`, `FAIL` = exit `1`, `UNKNOWN_FLAG_HUMAN` = exit `2`), writes a SHA-256-manifested evidence bundle (`verdict.json`, `transcript.jsonl`, `trace.zip`, `session.webm`, `aria-snapshots/`, `db-outcome-diff.json`, `sha256sums.txt`), and auto-files a GitHub triage issue (`tier3-defect-candidate` or `needs-human-adjudication`).

---

## 4. Running Verifications Locally

All local runtime verifiers standardize on **`http://127.0.0.1:3000`** as the default preview server URL.

### Run Tier 1 Locally (Two-Speed Verification Loop)
Execute the unified local Tier 1 runner:

```bash
# Fast local inner loop (~10-20s on typical changed files):
# - Runs parallel fast static gates + incremental `tsc --noEmit --incremental`
# - Runs changed-files-only `eslint --max-warnings=0 --cache --cache-strategy content`
#   (LOCAL-ONLY heuristic; CI and `--aspect=all` always run strictly uncached ESLint)
# - Runs `vitest related <changed-files> --run --passWithNoTests`, automatically falling
#   back to full `vitest run` when vitest.config.*, tsconfig.json, package.json, test
#   fixtures, or supabase/migrations/** change
# - Excludes `stryker` from default local runs (kept in CI, `--aspect=all`, and `--gate=stryker`)
npm run verify:tier1

# Full uncached Tier 1 matrix (matches CI: uncached ESLint, full Vitest, Knip, depcruise, Stryker):
npm run verify:tier1:all

# Run a single gate directly (including Stryker mutation testing):
npm run verify:tier1 -- --gate=stryker
```

Individual LedgerSplit Tier 1 checks can also be run directly:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
node verifications/tier1/a11y/audit-a11y-dom-ids.mjs --fail-on-violation
node verifications/tier1/a11y/audit-arbitrary-classes.mjs --fail-on-match
node verifications/tier1/db/check-migrations.mjs
node verifications/tier1/api/openapi-contract-check.mjs
node verifications/tier1/semgrep/check-anti-mocking.mjs
npx --no-install depcruise --config verifications/tier1/arch/.dependency-cruiser.mjs src
npm run test:rls
```

#### Playwright Accessibility & Mobile Geometry (`http://127.0.0.1:3000`)
Start the app on `http://127.0.0.1:3000` (e.g., `npm run dev -- --hostname 127.0.0.1 --port 3000`), then run:

```bash
A11Y_BASE_URL=http://127.0.0.1:3000 npx playwright test \
  --config verifications/tier1/a11y/playwright.a11y.config.ts \
  --shuffle
```

#### StrykerJS Incremental Mutation Testing
```bash
npx stryker run verifications/tier1/stryker/stryker.config.mjs --incremental
```

#### Schemathesis v4 OpenAPI Contract & Fuzzing (`http://127.0.0.1:3000`)
```bash
API_TOKEN_USER_A="<ephemeral-jwt>" \
GROUP_B_ID="<cross-tenant-group-uuid>" \
SCHEMATHESIS_HOOKS=verifications/tier1/api/schemathesis_hooks.py \
schemathesis run docs/architecture/openapi.json \
  --url http://127.0.0.1:3000 \
  --config-file verifications/tier1/api/schemathesis.toml \
  --report junit,html,json \
  --report-dir reports/schemathesis
```

### Run Tier 2 Advisory Audits Locally
Ensure your preview server (`http://127.0.0.1:3000`) or read-only staging DB URI is available (`GEMINI_API_KEY` is optional when using `--capture-only`):

```bash
# Grounded mobile visual audit (deterministic screenshot + bounding-box capture without LLM call)
PREVIEW_URL=http://127.0.0.1:3000 node verifications/tier2/visual-audit.mjs --capture-only

# Grounded mobile visual audit with Gemini analysis
PREVIEW_URL=http://127.0.0.1:3000 GEMINI_API_KEY="<key>" \
  node verifications/tier2/visual-audit.mjs

# Grounded DB EXPLAIN + hypopg audit (read-only role)
STAGING_DB_RO_URI="postgresql://verifier_ro:***@127.0.0.1:5432/ledgersplit_staging" \
  python3 verifications/tier2/db-explain-hypopg.py \
  --output reports/tier2-db/explain-hypopg-report.json

# Call-graph-anchored security triage on local diff
node verifications/tier2/security-triage.mjs \
  --base-ref main \
  --output reports/tier2-security/security-triage-report.json
```

### Run Tier 3 Exploratory Evaluator Locally
Boot the ephemeral preview stack and execute the read-only evaluator harness against it (or trigger via GitHub Actions `workflow_dispatch`):

```bash
TARGET_APP_DIR="$(pwd)" docker compose \
  -f verifications/tier3/docker-compose.preview.yaml up -d --wait

node verifications/tier3/evaluator-harness.mjs \
  --scenario expense-split-settlement-e2e \
  --checklist verifications/checklists/ui-ux.yaml \
  --calibration verifications/tier3/calibration-examples.json \
  --artifact-dir artifacts/tier3

# Inspect verdict.json and replay Playwright traces locally:
npx playwright show-trace artifacts/tier3/mcp/traces/trace.zip

TARGET_APP_DIR="$(pwd)" docker compose \
  -f verifications/tier3/docker-compose.preview.yaml down -v
```

---

## 5. The Explore → Confirm → Graduate Ratchet

Exploratory AI verification delivers permanent leverage only when confirmed defects are compiled back into fast, zero-token Tier 1 gates:

1. **Explore (Tier 3 / Tier 2):** Nightly Tier 3 sweeps and Tier 2 advisory audits probe live rendered flows, multi-step ledger sequences, and query plans, emitting `FAIL` or `UNKNOWN_FLAG_HUMAN` issues backed by replayable traces and `db-outcome-diff.json`.
2. **Confirm (Human Adjudication):** An engineer replays `trace.zip` / `session.webm` and inspects `db-outcome-diff.json`:
   - Confirmed bug → mark true positive and identify the minimal counterexample or viewport geometry failure.
   - Spec ambiguity (`UNKNOWN_FLAG_HUMAN`) → resolve criteria drift by updating the governing contract in `docs/specs/` with Product & QA CODEOWNER approval.
3. **Graduate (Red → Green into Tier 1):**
   - Open a CODEOWNER-reviewed verification PR that adds the deterministic regression test (pinned property-based counterexample, Playwright bounding-box assertion, OpenAPI schema rule, or Semgrep rule) and observe it **fail** on the buggy commit.
   - Update `verifications/checklists/<aspect>.yaml` (and `verifications/tier3/calibration-examples.json` when relevant).
   - Ship the application fix PR so the graduated Tier 1 gate turns **green** on every future PR at sub-second latency and near-zero marginal cost.
