# LedgerSplit

**LedgerSplit** is a shared expense ledger and group settlement web application built with **Next.js 16 (App Router)**, **React 19**, **Tailwind CSS 4**, and **Supabase** (Postgres, Auth, Realtime, and Storage).

### Core Capabilities

- **Multi-Group Shared Ledger:** Manage active and archived expense groups (`Home`, `Trip`, `Dining`, `Utilities`, `Other`) with role-based permissions (`Admin` / `Member`) and billing cycle windows.
- **Deterministic Penny-Accurate Splits:** Integer minor-unit (`*_cents`) arithmetic with deterministic remainder allocation across `Equal`, `Percentage`, `Exact`, and `Shares` split methods.
- **Simplified Peer Balances:** Always-on per-group debt simplification (`WHO OWES WHOM`) and cross-group `Peer Balances` rollups into each user's display currency.
- **Settlement Handles & Manual Settlement Rails:** Configure payout handles across 8 supported providers (`VENMO`, `ZELLE`, `CASH_APP`, `PAYPAL`, `WISE`, `REVOLUT`, `BANK_TRANSFER`, `CUSTOM`) with a `Default` rail, deep-link/tag display (`Log & Link`), and immutable `SETTLEMENT` ledger events.
- **Contextual Onboarding & Micro-Help:** First-visit per-page and per-modal spotlight tours (`TourSpotlightOverlay`, `ModalInlineGuide`), `?` replay triggers in the TopBar, modal headers, and Split Rules, plus hover `InfoTooltip`s and sparse persistent `InfoNote`s.
- **Unified Spring-Glide Motion System:** Consistent CSS spring-glide transitions and reduced-motion fallbacks defined in `src/app/globals.css`.

---

## Visual Preview

![LedgerSplit Interactive Walkthrough](docs/assets/ledgersplit-demo.gif)

| Dashboard Overview | Expenses Ledger |
| --- | --- |
| ![Dashboard Overview](docs/assets/dashboard.png) | ![Expenses Ledger](docs/assets/expenses.png) |

| Split Groups & Spotlight | Settings & Settlement Handles |
| --- | --- |
| ![Split Groups](docs/assets/split-groups.png) | ![Settings](docs/assets/settings.png) |

## Prerequisites & Installation

- **Node.js** `22+` and **npm**
- A **Supabase** project (cloud or local via the Supabase CLI)

### Setup Steps

1. **Clone the repository and install dependencies:**

   ```bash
   git clone <your-repo-url>
   cd ledgersplit
   npm ci
   ```

2. **Configure environment variables:**

   Copy `.env.example` to `.env.local` and fill in your Supabase project values:

   ```bash
   cp .env.example .env.local
   ```

   Required and production variables from `.env.example`:

   | Variable | Description |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL (`https://your-project-ref.supabase.co`). |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase project anonymous/public key. |
   | `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service role key (never expose to client bundles). |
   | `NEXT_PUBLIC_APP_URL` | Application base URL for auth callbacks and signed invite links (e.g. `http://localhost:3000`). |
   | `INVITE_TOKEN_SECRET` | Server-only HMAC secret used to sign and verify 14-day group invite tokens. |
   | `CRON_SECRET` | Server-only bearer secret required to authorize scheduled cron endpoints. |

3. **Push database migrations (and optionally seed):**

   ```bash
   npm run db:push
   npm run db:seed
   ```

4. **Start the development server:**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Quick Demo Mode (`npm run dev:demo`)


When enabled, `npm run dev:demo` idempotently seeds a realistic, fully populated demo workspace (`Jordan Doe` + 3 peers, 4 active groups + 1 archived group, multi-category expenses across split methods, settlements, settlement handles, and notifications) and launches Next.js in demo mode:

- **One-click local demo login:** `http://localhost:3000/api/dev/demo-login`
- **Reset demo data:** `npm run seed:demo -- --reset`
- **Security guard:** The `/api/dev/demo-login` endpoint is strictly disabled unless **both** `NODE_ENV=development` and `LEDGERSPLIT_DEMO_MODE=true` are set.

---

## How to Use the App (Core Workflows)

- **Dashboard (`/dashboard`):** View live balance KPIs (`NET SETTLEMENT BALANCE`, `TOTAL SPENT`, `YOU OWE`), monthly category breakdown, simplified `Peer Balances` with `Remind` and one-tap `Settle now` links, `Recent Shared Transactions`, and the TopBar billing cycle switcher (`< November 2026 >`).
- **Expenses Ledger (`/expenses`):** Track your `YOUR PERSONAL SHARE` monthly share cap meter, filter by category quick-pills, ownership, status, and sort order, inspect itemized splits, create or edit expenses in the `AddEditExpenseModal` (`Equal`, `Percentage`, `Exact`, `Shares`), and press `⌘K` (`Cmd+K`) for global search across expenses and groups.
- **Split Groups (`/split-groups`):** Browse `Active` and `Archived` group cards, inspect the `Members & Balances` spotlight (`GROUP MEMBERS` and `WHO OWES WHOM`), configure `Split Rules & Invite` (default split ratios, cycle reset day, automation policies, 14-day shareable signed invite links, and email invites), and review the filterable `Audit Log` modal.
- **Settings (`/settings`):** Manage `Profile & Identity`, `Display Currency`, `Personal Monthly Share Cap` and auto-include preferences, `Settlement Handles` (`VENMO`, `ZELLE`, `CASH_APP`, `PAYPAL`, `WISE`, `REVOLUT`, `BANK_TRANSFER`, `CUSTOM`), `Notifications`, and `Security & Active Sessions` (WebAuthn passkeys and device revocation).
- **Contextual Onboarding & Micro-Help:** Step through first-visit per-page and per-modal spotlight tours, replay any tour via the `?` buttons in the TopBar, modal headers, or Split Rules, and hover `InfoTooltip` icons or read inline `InfoNote` callouts for split math and policy context.

---

## Operations & SRE

- **Liveness Probe (`GET /api/health`):** Dynamic (`force-dynamic`, `Cache-Control: no-store`) endpoint returning HTTP `200` with `{ ok: true, status: "ok", timestamp, uptimeSeconds }`.
- **Readiness Probe (`GET /api/ready`):** Dynamic (`force-dynamic`, `Cache-Control: no-store`) endpoint that verifies required Supabase environment variables and checks `${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health` with a `2s` timeout, returning HTTP `200` (`status: "ready"`) when healthy or HTTP `503` (`status: "degraded"`) if configuration is missing or Supabase is unreachable.
- **API Rate Limiting:** Protected API routes enforce per-user/per-key rate limits via `checkRateLimit`, returning HTTP `429` with a `Retry-After` header when exceeded (for example, `GET /api/fx` is capped at `60` requests per `60s` window).
- **FX Rate Caching (`GET /api/fx`):** Validates 3-letter ISO-4217 currency codes, deduplicates concurrent in-flight lookups (`fxInFlight`), caches resolved rates in a bounded in-memory map (`500` max entries, `5`-minute TTL) backed by `api.frankfurter.app` (`2s` request timeout), and falls back to deterministic reference rates when upstream is unavailable.

---

## Design System & Stitch Mockups (Where to Look)

- **Design Tokens & 1:1 UI Contract:** [`.stitch/ledgersplit/DESIGN.md`](.stitch/ledgersplit/DESIGN.md)
- **UI Component Library Design Sheet:** [`.stitch/ledgersplit_ui_component_library_design_sheet/code.html`](.stitch/ledgersplit_ui_component_library_design_sheet/code.html) · [`screen.png`](.stitch/ledgersplit_ui_component_library_design_sheet/screen.png)

| Screen / Surface | Mockup Directory |
| --- | --- |
| Dashboard | [`.stitch/ledgersplit_dashboard_overview/`](.stitch/ledgersplit_dashboard_overview/screen.png) |
| Expenses | [`.stitch/ledgersplit_expenses_ledger/`](.stitch/ledgersplit_expenses_ledger/screen.png) |
| Split Groups (Active) | [`.stitch/ledgersplit_split_groups/`](.stitch/ledgersplit_split_groups/screen.png) |
| Split Groups (Archived) | [`.stitch/ledgersplit_split_groups_archived_view/`](.stitch/ledgersplit_split_groups_archived_view/screen.png) |
| Split Rules & Invite | [`.stitch/ledgersplit_split_groups_split_rules_invite/`](.stitch/ledgersplit_split_groups_split_rules_invite/screen.png) |
| Settings | [`.stitch/ledgersplit_settings/`](.stitch/ledgersplit_settings/screen.png) |
| Add Expense Modal | [`.stitch/ledgersplit_topbar_add_expense_modal_standalone/`](.stitch/ledgersplit_topbar_add_expense_modal_standalone/screen.png) |
| Create / Edit Group Modal | [`.stitch/ledgersplit_split_groups_create_edit_group_modal_standalone/`](.stitch/ledgersplit_split_groups_create_edit_group_modal_standalone/screen.png) |
| Audit Log Modal | [`.stitch/ledgersplit_split_groups_audit_log_modal_standalone/`](.stitch/ledgersplit_split_groups_audit_log_modal_standalone/screen.png) |
| Notifications Popover | [`.stitch/ledgersplit_topbar_notifications_popover_standalone/`](.stitch/ledgersplit_topbar_notifications_popover_standalone/screen.png) |
| User Account Menu | [`.stitch/ledgersplit_topbar_user_account_menu_standalone/`](.stitch/ledgersplit_topbar_user_account_menu_standalone/screen.png) |

---

## Architecture & App Flow Documentation (Where to Look in `docs/`)

- [`docs/domain-model.md`](docs/domain-model.md) — Core entities, state lifecycles, ledger invariants, split math, and role permission matrix.
- [`docs/ui-contract.md`](docs/ui-contract.md) — Screen parity checklists, shared UI primitive inventory, interaction flows, and responsive rules.
- [`docs/glossary.md`](docs/glossary.md) — Shared ubiquitous language for entities, locking, money, and notifications.
- [`docs/architecture/erd.md`](docs/architecture/erd.md) — Database entity-relationship diagram (generated from `supabase/migrations/*.sql`).
- [`docs/architecture/api-routes.md`](docs/architecture/api-routes.md) & [`docs/architecture/openapi.json`](docs/architecture/openapi.json) — API route reference and OpenAPI specification.
- [`docs/architecture/module-map.md`](docs/architecture/module-map.md) — Feature and domain module boundaries & dependency rules.
- [`docs/adr/`](docs/adr/) — Architecture Decision Records (`0001`–`0007`), covering stack selection, minor-unit math, locking & simplification, documentation tooling, and the v2 Stitch spec pivot.

---

## Running with Docker

LedgerSplit includes a multi-stage `node:22-alpine` production `Dockerfile` (using Next.js `output: "standalone"`) and `docker-compose.yml`.

```bash
# Build and start on http://localhost:3000 using .env.local
docker compose --env-file .env.local up --build
```

Or build and run the image directly:

```bash
docker build \
  --build-arg NEXT_PUBLIC_SUPABASE_URL="https://<your-project>.supabase.co" \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY="<your-anon-key>" \
  -t ledgersplit:latest .

docker run --rm -p 3000:3000 --env-file .env.local ledgersplit:latest
```

## Available Scripts & Quality Checks

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run dev:demo` | Seed demo workspace and start Next.js in demo mode. |
| `npm run seed:demo` | Seed or reset (`-- --reset`) demo workspace data. |
| `npm run db:seed` | Run idempotent seed SQL (`supabase/seed.sql`) against the remote database. |
| `npm run build` | Build the production Next.js bundle. |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`). |
| `npm run lint` | Run ESLint across the repository. |
| `npm run test` | Run unit and integration tests with Vitest (`vitest run`). |
| `npm run test:rls` | Runs live Postgres RLS & constraint integration tests against Supabase (creates & cleans up temporary users) |
| `npm run test:e2e` | Run end-to-end browser tests with Playwright. |
| `npm run db:status` | List remote Supabase migration status. |
| `npm run db:push` | Push local Supabase migrations to the remote database. |
| `npm run docs:all` | Regenerate `erd.md`, `api-routes.md`/`openapi.json`, and `module-map.md`. |
| `node verifications/tier1/a11y/audit-arbitrary-classes.mjs` | Enforce `0` arbitrary Tailwind classes in `src/`. |
| `node verifications/tier1/a11y/audit-a11y-dom-ids.mjs` | Audit accessibility DOM IDs (`aria-*`, `htmlFor`, `id`) across components. |
