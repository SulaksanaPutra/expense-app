# LedgerSplit

**LedgerSplit** is a multi-tenant shared expense ledger and group settlement web application built with **Next.js (App Router)**, **React**, **TypeScript**, **Hono**, **Tailwind CSS**, **TanStack React Query**, and **Supabase** (Postgres, Auth, Realtime, and Storage).

### Core Capabilities

- **Multi-Group Shared Ledger:** Manage active and archived expense groups with role-based permissions and billing cycle windows.
- **Deterministic Penny-Accurate Splits:** Integer minor-unit arithmetic with deterministic remainder allocation across multiple split methods.
- **Simplified Peer Balances:** Always-on per-group debt simplification and cross-group peer balance rollups into each user's display currency.
- **Settlement Handles & Manual Settlement Rails:** Configure payout handles across supported payment providers with a default rail, deep-link/tag display, and immutable settlement ledger events.
- **AI Reports & Floating Assistant:** Optional Google Gemini-powered semantic spending reports, scheduled report generation, and a page-context-aware floating AI helper.
- **Contextual Onboarding & Micro-Help:** First-visit spotlight tours, replayable help triggers, tooltips, and inline policy notes.
- **Unified Spring-Glide Motion System:** Consistent CSS spring-glide transitions and reduced-motion fallbacks.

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

- **Node.js** and **npm**
- A **Supabase** project (cloud or local via the Supabase CLI)

### Setup Steps

1. **Clone the repository and install dependencies:**

   ```bash
   git clone <your-repo-url>
   cd ledgersplit
   npm ci
   ```

2. **Configure environment variables:**

   Copy `.env.example` to `.env.local` and fill in your Supabase project, app URL, and secret values (see `.env.example` for all required and optional variables):

   ```bash
   cp .env.example .env.local
   ```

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

When enabled, `npm run dev:demo` idempotently seeds a populated demo workspace and launches Next.js in demo mode:

- **One-click local demo login:** `http://localhost:3000/api/dev/demo-login`
- **Reset demo data:** `node scripts/seed-demo.mjs --reset`
- **Security guard:** The `/api/dev/demo-login` endpoint is strictly disabled unless **both** `NODE_ENV=development` and `LEDGERSPLIT_DEMO_MODE=true` are set.

---

## Documentation (`docs/`)

- [`docs/specs/`](docs/specs/) — Domain invariants, tenant isolation, and UI/UX contracts.
- [`docs/architecture/`](docs/architecture/) — Generated ERD, API route reference, OpenAPI spec, and module map.
- [`docs/adr/`](docs/adr/) — Architecture Decision Records.
- [`docs/domain-model.md`](docs/domain-model.md), [`docs/ui-contract.md`](docs/ui-contract.md), and [`docs/glossary.md`](docs/glossary.md) — Core domain model, UI contract, and ubiquitous language.

---

## Running with Docker

LedgerSplit includes a multi-stage production `Dockerfile` and `docker-compose.yml`.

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

## Available Scripts

Common entrypoints (see `package.json` for the full list of scripts and `verifications/` for verification gates):

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run dev:demo` | Seed demo workspace and start Next.js in demo mode. |
| `npm run build` | Build the production Next.js bundle. |
| `npm run typecheck` | Run TypeScript type checking. |
| `npm run lint` | Run ESLint across the repository. |
| `npm run test` | Run unit and integration tests with Vitest. |
| `npm run db:push` | Push local Supabase migrations to the remote database. |
| `npm run db:seed` | Run idempotent seed SQL against the remote database. |
