# ADR-0009: Modular Layered Architecture, 6-Tier Domain DTOs & Zero-Supabase Client Boundary

- **Status:** Superseded by [ADR-0010](./0010-domain-entities-in-src-types.md) (Originally amended [ADR-0001](./0001-tech-stack-and-supabase-architecture.md) for client-side Supabase access & Live Sync)
- **Date:** 2026-12-07

## Context

As LedgerSplit grew across Next.js 16 App Router, React 19, and Supabase, several structural boundary violations accumulated:

- `src/lib/` became a flat catch-all bucket mixing platform infrastructure (`supabase/`, `auth/`, `security/`), domain services & queries (`expenses/`, `groups/`, `settings/`), and pure UI utilities (`cn.ts`, `money.ts`, `design-tokens.ts`).
- Raw Supabase generated types (`src/types/database.ts`, 27 KB) and snake_case Postgres rows leaked out of API routes directly into client components (e.g., `ExpensesClient.tsx` typing API responses as `Database["public"]["Tables"]["expenses"]["Row"]` and running `evaluateExpenseLockAndSettlement` + `mapDbExpenseToLedgerRecord` in the browser).
- Client components imported server domain math and services directly (`computeExpensesKpiSummary`, `split-engine.ts`, `simplifyBipartiteGroupDebts`, `toShellGroupSummary`) as well as the browser Supabase client (`@/lib/supabase/client`).
- `src/app/(app)/layout.tsx` embedded ~250 lines of inline Supabase queries and even imported a DB mapper (`mapDbNotificationToShellItem`) from `src/components/shell/notifications.ts`, inverting the dependency direction.
- `src/components/` grouped page-specific components alongside cross-page shared components, leading to cross-feature imports (e.g., `ExpensesClient` importing hooks from `components/dashboard/`).

## Decision

We adopt a strictly layered, modular architecture enforced by deterministic static gates (integrating with [ADR-0008](./0008-three-tier-independent-verification.md)'s Tier 1 `architecture` aspect).

### 1. Layer Dependency Hierarchy

```mermaid
flowchart TD
  subgraph Client["Client Runtime (Browser — Zero Supabase)"]
    PageComp["Page Components (src/app/*/components)"]
    SharedComp["Shared Components (src/components/{ui,shell,onboarding,shared})"]
    Utils["Client-Safe Utils (src/lib/utils)"]
  end

  subgraph ServerEntry["Next.js Server Entry Points"]
    SSR["SSR Pages & Layouts (src/app/**/page.tsx, layout.tsx)"]
    BFF["Internal BFF Route Handlers (src/app/api/**/route.ts)"]
  end

  subgraph Core["Domain & Contract Core"]
    DTO["6-Tier Domain DTOs (src/dto/<domain>.ts)"]
    Services["Domain Services & Queries (src/services/<domain>)"]
  end

  subgraph Infra["Platform Infrastructure (Server-Only)"]
    SupaServer["Supabase Server & Admin (src/lib/supabase/{server,admin})"]
    AuthSec["Auth Guards & Security (src/lib/{auth,security})"]
    DBTypes["Generated Schema (src/types/database.ts)"]
  end

  PageComp --> SharedComp
  PageComp --> Utils
  SharedComp --> Utils
  PageComp -->|"All GET & mutations: fetch /api/*"| BFF
  SharedComp -->|"All GET & mutations: fetch /api/*"| BFF

  SSR --> Services
  SSR --> AuthSec
  SSR --> DTO
  BFF --> Services
  BFF --> AuthSec
  BFF --> DTO

  Services --> SupaServer
  Services --> DTO
  Services --> Utils
  DTO -->|"Row types only"| DBTypes
  SupaServer --> DBTypes
```

### 2. Target Directory Structure

```text
src/
├── app/
│   ├── api/                        # Internal BFF Route Handlers (HTTP, auth, rate-limit -> src/services/)
│   ├── auth/                       # /auth/callback, /auth/signout
│   ├── login/
│   │   ├── page.tsx                # SSR entry
│   │   └── components/             # LoginForm.tsx
│   ├── join/[slug]/
│   │   ├── page.tsx                # SSR entry -> src/services/groups
│   │   └── components/             # JoinGroupClient.tsx
│   └── (app)/
│       ├── layout.tsx              # Thin SSR layout -> src/services/shell
│       ├── dashboard/
│       │   ├── page.tsx            # SSR entry -> src/services/expenses
│       │   └── components/         # DashboardClient, cards, hooks
│       ├── expenses/
│       │   ├── page.tsx            # SSR entry -> src/services/expenses
│       │   └── components/         # ExpensesClient, table, filters, mobile list, modals
│       ├── split-groups/
│       │   ├── page.tsx            # SSR entry -> src/services/groups
│       │   └── components/         # SplitGroupsClient, cards, tabs, modals, hooks
│       └── settings/
│           ├── page.tsx            # SSR entry -> src/services/settings
│           └── components/         # SettingsClient, cards, danger zone, mobile view
├── components/                     # STRICTLY cross-page shared UI
│   ├── ui/                         # Design system primitives
│   ├── shell/                      # AppShell, Sidebar, TopBar, ActiveGroupContext
│   ├── onboarding/                 # TourSpotlightOverlay, OnboardingContext, ModalInlineGuide
│   └── shared/                     # AddEditExpenseModal, RecordSettlementModal, CreateGroupModal, useFxRates
├── dto/                            # 6-tier domain contracts (zero runtime code)
│   ├── common.ts                   # Shared envelopes (ApiErrorResponse, ActionResult, PaginationMeta)
│   ├── expenses.ts                 # Expenses, splits, settlements, billing cycles, KPIs, peer balances
│   ├── groups.ts                   # Groups, members, invites, ratios, archive, audit logs, reminders
│   ├── settings.ts                 # User profile, preferences, settlement handles, security sessions
│   ├── notifications.ts            # Notifications
│   ├── shell.ts                    # Authenticated shell context (user, groups, notifications)
│   ├── fx.ts                       # FX rates
│   └── receipts.ts                 # Receipt uploads / signed URLs
├── services/                       # Server-only domain business logic + Supabase queries
│   ├── expenses/                   # queries, ledger, split-engine, debt-simplification, export
│   ├── groups/                     # service, onboarding, archive, departure, cycle-reset, audit-log, reminders, invite-token, ledger-guards, ledger-metrics
│   ├── settings/                   # service, security, settlement-handles, export
│   ├── shell/                      # load-shell-context.ts
│   └── notifications/              # service.ts + DB-to-DTO mappers
├── lib/                            # Platform infrastructure & pure client-safe utilities ONLY
│   ├── supabase/                   # Server-only: server.ts, admin.ts, middleware.ts, env.ts (FORBIDDEN in client)
│   ├── auth/                       # guards.ts, redirects.ts
│   ├── security/                   # rate-limit.ts, idempotency.ts
│   └── utils/                      # Pure stateless helpers: cn.ts, money.ts, formatters.ts, cycles.ts, design-tokens.ts, url-state.ts, split-preview.ts
└── types/
    └── database.ts                 # Generated Supabase schema (imported ONLY by src/dto/* and src/lib/supabase/*)
```

### 3. 6-Tier Domain DTO Contract (`src/dto/<domain>.ts`)

Each domain owns one file in `src/dto/` with pure TypeScript types (zero runtime code) defining six explicit boundaries:

| Tier                  | Naming Pattern                | Boundary                             | Responsibility                                                                             |
| :-------------------- | :---------------------------- | :----------------------------------- | :----------------------------------------------------------------------------------------- |
| **1. API Request**    | `<Op><Domain>Request`         | Client → `src/app/api/**`            | Raw HTTP request payload (JSON body / query params)                                        |
| **2. Service Input**  | `<Op><Domain>Input`           | `src/app/api/**` → `src/services/**` | Normalized service payload enriched with server-trusted context (`actorUserId`, `groupId`) |
| **3. DB Entity**      | `<Domain>` (or `<Domain>Row`) | `src/services/**` only               | 1:1 map to `Database["public"]["Tables"]["..."]["Row"]`                                    |
| **4. Service Output** | `<Op><Domain>Output`          | `src/services/**` → SSR / BFF        | Domain result returned by a service (including computed KPIs, peer balances, metadata)     |
| **5. API Resource**   | `<Domain>Resource`            | `src/app/api/**` → Client UI         | Serialized per-row/item representation exposed by the BFF                                  |
| **6. API Response**   | `<Op><Domain>Response`        | `src/app/api/**` → Client UI         | Top-level HTTP envelope (e.g., `{ data: ExpenseResource[]; meta?: ... }`)                  |

- **Internal composition only**: Within a single `src/dto/<domain>.ts` file, tiers may `extends`, `Pick`, or `Omit` each other to avoid boilerplate duplication.
- **Strict external separation**: Outside `src/dto/`, every layer imports and treats its own tier distinctly (e.g., client code only touches `*Request`, `*Resource`, `*Response`; services never accept raw HTTP envelopes; API routes never return raw DB rows).
- **Zero runtime imports**: `src/dto/*` may only `import type` from `@/types/database` or sibling `@/dto/*`.
- **Canonical BFF Response Envelope**: Every endpoint under `src/app/api/**` standardizes on a single response contract:
  - Success: `{ data: T, meta?: Record<string, unknown> }` (e.g., `{ data: ExpenseResource[], meta: { summary, peerBalances } }`).
  - Error: `{ error: string, code?: string, details?: unknown }`.

### 4. Server Source of Truth & Zero-Supabase Client Boundary

| Concern                                                       | Authoritative Location                                                                                         | Client Allowed?                                                                           |
| :------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| Initial page & shell data loading                             | `src/services/*` called from SSR `page.tsx` / `(app)/layout.tsx`                                               | No (receives hydrated props)                                                              |
| Interactive filter / group / cycle reloads                    | BFF GET endpoints (`GET /api/dashboard`, `GET /api/expenses`, `GET /api/groups`) → `src/services/*`            | Calls `fetch("/api/...")` ONLY                                                            |
| All mutations (CRUD, join, settle, archive, settings)         | `src/app/api/**` → `src/services/*`                                                                            | Calls `fetch("/api/...")` ONLY                                                            |
| Auth initiation (Magic Link, Google OAuth, Passkeys)          | BFF endpoints (`/api/auth/magic-link`, `/api/auth/oauth/google`, `/api/auth/passkey/*`)                        | Calls `fetch("/api/auth/...")` + native `navigator.credentials` ONLY (zero `@supabase/*`) |
| Live Sync / real-time updates (amending ADR-0001)             | BFF SSE (`GET /api/realtime/events`) or interval/focus polling (`GET /api/notifications`)                      | Consumes BFF endpoint ONLY (zero `supabase.channel`)                                      |
| Supabase SDK / DB access                                      | Server-only (`src/services/*`, `src/lib/supabase/{server,admin}.ts`); `src/lib/supabase/client.ts` **DELETED** | **FORBIDDEN** (zero `@supabase/*`, `@/lib/supabase/*`, or `createBrowserClient` anywhere) |
| KPIs, category breakdowns, peer balances, debt simplification | `src/services/expenses/*`, `src/services/groups/*`                                                             | No (consumes server-computed DTOs)                                                        |
| Business validation & permissions                             | `src/services/*` & `src/app/api/**`                                                                            | Basic HTML/UX hints only; API is source of truth                                          |
| Currency/date formatting, class names, URL param parsing      | `src/lib/utils/{money,formatters,cn,cycles,url-state}.ts`                                                      | Yes (pure stateless utilities)                                                            |
| Live split typing preview (non-authoritative UI feedback)     | `src/lib/utils/split-preview.ts`                                                                               | Yes (visual preview only; server recalculates on save)                                    |

#### BFF Auth & Passkey Edge Cases

- **Google OAuth & Magic Link**: `POST /api/auth/oauth/google` and `POST /api/auth/magic-link` use the server Supabase client (`@/lib/supabase/server`), which sets the PKCE verifier cookie on the HTTP response and returns `{ data: { redirectUrl } }` or `{ data: { sent: true } }`. The callback continues to terminate at `src/app/auth/callback/route.ts`.
- **Passkeys (WebAuthn)**: `src/app/api/auth/passkey/*` proxies WebAuthn challenge/verification on the server while the browser invokes only native `navigator.credentials`. If the underlying Supabase Auth server does not expose server-side WebAuthn challenge endpoints, `/api/auth/passkey/*` returns `501 Not Implemented` with `{ error: "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.", code: "PASSKEY_UNSUPPORTED" }`, preserving zero `@supabase/*` imports in client bundles.

### 5. Page-Colocated Component Modularity

- **Route-Specific Components** live under `src/app/<route>/components/`:
  - `src/app/login/components/` (`LoginForm.tsx`)
  - `src/app/join/[slug]/components/` (`JoinGroupClient.tsx`)
  - `src/app/(app)/dashboard/components/` (`DashboardClient.tsx`, cards, hooks)
  - `src/app/(app)/expenses/components/` (`ExpensesClient.tsx`, table, filters, mobile list, modals)
  - `src/app/(app)/split-groups/components/` (`SplitGroupsClient.tsx`, cards, tabs, audit log drawer, modals, hooks)
  - `src/app/(app)/settings/components/` (`SettingsClient.tsx`, security/sessions, settlement handles, danger zone, mobile view)
- **Cross-Page Shared Components** live strictly under `src/components/{ui,shell,onboarding,shared}/` (`shared/` holds `AddEditExpenseModal`, `RecordSettlementModal`, `CreateGroupModal`, `useFxRates`).
- **No Cross-Route Imports**: Components in `src/app/<routeA>/components/` must never import from `src/app/<routeB>/components/`.

### 6. Mandatory Deterministic Verification of Architecture Layers

This ADR **MUST** introduce automated, deterministic verification gates (zero-LLM, reproducible, non-zero exit on any violation) wired into both local development (`npm run verify:tier1`) and CI (`verifications/tier1/architecture/` under [ADR-0008](./0008-three-tier-independent-verification.md)) to guarantee the codebase continuously follows the architecture layer hierarchy:

1. **Dependency-Cruiser Graph Enforcement (`.dependency-cruiser.cjs`)**:
   - `no-circular`: zero circular dependencies across `src/`.
   - `no-client-to-supabase`: `^src/components/` and `^src/app/.*/components/` cannot import `^src/lib/supabase/`, `@supabase/supabase-js`, or `@supabase/ssr`.
   - `no-client-to-services`: `^src/components/` and `^src/app/.*/components/` cannot import `^src/services/`.
   - `no-client-to-server-infra`: `^src/components/` and `^src/app/.*/components/` cannot import `^src/lib/(auth/guards|security)/`.
   - `no-ssr-direct-supabase`: SSR pages/layouts (`^src/app/(?!api/|auth/).*/(page|layout)\.tsx$`) cannot import `^src/lib/supabase/` directly — they must call `src/services/`.
   - `no-services-to-ui-or-app`: `^src/services/` cannot import `^src/(components|app)/`.
   - `no-dto-to-runtime`: `^src/dto/` cannot import `^src/(services|app|components|lib)/`.
   - `database-types-boundary`: nothing outside `src/dto/` and `src/lib/supabase/` may import `src/types/database.ts`.
   - `no-utils-to-domain`: `^src/lib/utils/` cannot import `^src/(services|app|components|lib/(supabase|auth|security))/`.
   - `no-page-component-cross-import`: route `components/` folders cannot import from sibling route `components/` folders.
2. **Deterministic Architecture Layer Audit (`verifications/tier1/architecture/verify-layer-boundaries.mjs` + ESLint `no-restricted-imports`)**:
   - **Client Isolation Check**: Deterministically scans every file containing `"use client"` (regardless of folder) and fails if it imports `@supabase/*`, `@/lib/supabase/*`, `@/services/*`, `@/types/database`, `@/lib/auth/guards`, or `@/lib/security/*`.
   - **Zero Browser Supabase Client Check**: Fails immediately if `src/lib/supabase/client.ts` exists or if any file in `src/` references `createBrowserClient`.
   - **No Raw DB Queries Outside Services**: Fails if any `supabase.from(...)` call exists outside `src/services/` (and `src/app/auth/callback/route.ts` profile bootstrap if applicable).
   - **DTO Contract & Anti-Leak Check**: Fails if any `src/dto/*.ts` file contains runtime imports/exports or if any `src/app/api/**` handler leaks raw `Database[...]["Row"]` types in responses.
   - **Colocation & Shared Boundary Check**: Verifies `src/components/` contains only `{ui,shell,onboarding,shared}` and zero route-specific feature folders.
3. **Required Deterministic Gate Sequence (Immediately Blocking in CI & Local Pre-flight upon Migration Completion)**:
   `npm run typecheck` → `npx depcruise src --config .dependency-cruiser.cjs` → `node verifications/tier1/architecture/verify-layer-boundaries.mjs` → `npm run lint` → `npm run build` (wired directly into `verifications/tier1/architecture/` and `npm run verify:tier1`).

### 7. Phased Migration Roadmap

- **Wave 1**: `src/dto/<domain>.ts` (6-tier contracts) + `src/lib/utils/` + baseline `.dependency-cruiser.cjs` rules.
- **Wave 2**: `src/services/` migration (`expenses`, `groups`, `settings`, `shell`, `notifications`) + SSR `page.tsx` and `(app)/layout.tsx` refactor.
- **Wave 3**: BFF `src/app/api/**` DTO alignment, route client auth/realtime through BFF, strip all client-side domain calculations & Supabase imports, activate strict deterministic gates.
- **Wave 4**: Component colocation into `src/app/**/components/` and `src/components/shared/`, activate `no-page-component-cross-import`, regenerate `npm run docs:all`, and run full Playwright E2E verification.

## Consequences

- **Positive:** Completely eliminates Supabase SDK and raw Postgres row leakage into browser bundles; keeps business logic, financial math, and validation strictly server-side; enforces clean one-way architecture deterministically in CI rather than relying on manual review; makes each route self-contained and easy to reason about.
- **Negative:** Interactive filter/group/cycle changes that previously recomputed KPIs in browser memory will incur a BFF round-trip (mitigated by lightweight `src/lib/utils/split-preview.ts` for typing feedback); routing auth/realtime away from `@/lib/supabase/client` requires dedicated BFF endpoints; migrating imports across 4 waves touches most files in `src/` and tests.
