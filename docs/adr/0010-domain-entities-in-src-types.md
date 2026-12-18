# ADR-0010: Domain-First Entities, 5-Tier Contracts, Shared Controllers, Flattened APIs & Hard-Blocking Tier 1 Gates

- **Status:** Accepted (Supersedes [ADR-0009](./0009-modular-layered-architecture-and-dto-contract.md); Amends [ADR-0006](./0006-deterministic-architecture-documentation.md) for OpenAPI & module-map sources; Amended by [ADR-0011](./0011-controller-and-service-structure.md))
- **Date:** 2026-12-08

## Context

[ADR-0009](./0009-modular-layered-architecture-and-dto-contract.md) aimed to isolate Supabase on the server and clean up `src/` into layered modules, but an end-to-end post-migration audit revealed both **architectural flaws in ADR-0009's design** and **6 guardrail loopholes** that let shortcuts merge green:

### Architectural Flaws

1. **Entities Trapped Inside `src/dto/` & Backward Dependency Direction:** `src/types/database.ts` (913 lines, hand-maintained) defined every table struct while `src/dto/<domain>.ts` re-aliased them with noisy `*Entity` suffixes (`ExpenseEntity` + `Expense`, `ShellUserEntity`, `ShellGroupEntity`).
2. **Tier 4 / Tier 5 Layer Inversion & SSR Parity Gap:** Because SSR `page.tsx` called `src/services/*` directly instead of sharing the API response layer, services were forced to return `*Resource` shapes and perform `PaginationMeta` slicing—inverting `*Output` and `*Resource` and breaking separation of concerns.
3. **Fragmented Request/Filter Types & Redundant `*Input` Wrappers:** `src/dto/` exported standalone UI filter helpers (`ExpenseOwnershipFilter`, `ExpenseStatusFilter`, `ExpenseSortOption`, `PaginationParams`) plus `*Input` wrappers that only existed to tack `actorUserId` onto `*Request`.
4. **Coarse-Grained Bundles, God-Files & Deeply Nested API Folders:** `expenses.ts` bundled `settlements` and `billing_cycles`; `src/services/groups/` ballooned to ~10,000 lines across 13 files (including a 2,173-line `service.ts` and 1,957-line `ledger-guards.ts`); and `src/app/api/groups/[groupId]/...` buried top-level resources under deep subfolders while hand-rolling primitive validation (`UUID_REGEX`, `typeof` checks, 4x copy-pasted query parsers).
5. **Server-Side Export Serialization:** `GET /api/expenses/export` and `GET /api/settings/export` generated CSV/JSON attachments on the server instead of returning JSON reports for client-side conversion.
6. **Dead v1 Legacy Baggage & Domain-in-Utils Smuggling:** Columns/tables dropped in `20261128000002_v2_schema_migration.sql` (`exchangeRateSource`, `originalAmountCents`, `originalCurrency`, `exchangeRate`, `isRecurringGenerated`, `recurringRuleId`, `recurring_rules` + `/api/groups/[groupId]/recurring-rules`, `receiptStorageUsedBytes`, `instantSettlementTag`, `simplifyDebts`, `leaseEndDate`), unused orphan exports (`ExpenseCategoryName`), legacy `src/lib/{expenses,groups,settings}/` directories (21 files), and 1-line `export * from "@/utils/..."` shims (hiding `debt-simplification.ts`, `expense-ledger.ts`, and `split-engine.ts` inside `src/utils/`) all lingered in the repo.

### Guardrail Loopholes That Let Shortcuts Slip Through

1. **CI Tier 1 in Shadow Mode:** Every job in `.github/workflows/tier1-aspect-router.yml` ran with `continue-on-error: true`, and `verify-layer-boundaries.mjs` was not wired into CI at all.
2. **Gate Self-Weakening:** `verifications/tier1/arch/verify-layer-boundaries.mjs` whitelisted `src/app/api/` and `src/lib/`, hiding 7 API routes still executing direct `.from()` / `.storage.from()` queries and 21 abandoned `src/lib/` domain files.
3. **ESLint Blind Spot:** `eslint.config.mjs` only covered `src/components/**` and `src/utils/**`, missing all colocated `src/app/**/components/**` client files.
4. **No `src/utils/` Purity Allowlist:** Gates blocked `client → src/services/` but not `client → src/utils/`, letting domain math hide in `src/utils/`.
5. **Duplicate `dependency-cruiser` Configs:** Root `.dependency-cruiser.cjs` drifted from protected `verifications/tier1/arch/.dependency-cruiser.mjs`.
6. **Windows Local Runner Bug:** `verifications/tier1/run-tier1-local.mjs` invoked `.cmd` binaries without `shell: true` under Node 22 (`EINVAL`).

## Decision

We supersede ADR-0009 with a strict, domain-first **5-Tier Contract**, paired **Shared Controllers + Domain Services**, **Manual Hono API Routing (`src/app/api/[[...route]]/route.ts` + `@hono/zod-openapi`) with Flattened Top-Level URLs**, **Client-Side Report Exports**, and **Hard-Blocking Tier 1 Gates**.

### 1. Domain-First Entities in `src/types/<domain>.ts` (Unsuffixed)

- **Domain Owns Structs; `database.ts` Consumes Them:** Each domain file `src/types/<domain>.ts` directly defines its entity interfaces, domain enums, and derived `<Domain>Insert` / `<Domain>Update` types with **zero dependency on `src/types/database.ts`**. `src/types/database.ts` is reduced to a thin Supabase schema registry importing those entities (`Row`, `Insert`, `Update`, `Relationships`, `Functions`) for `SupabaseClient<Database>`.
- **No `Entity` or `Row` Suffix:** Use clean singular domain nouns (`Expense`, `ExpenseRevision`, `Settlement`, `BillingCycle`, `Group`, `GroupMember`, `GroupInvite`, `GroupAuditLog`, `ReminderLog`, `User`, `SettlementHandle`, `Notification`, `FxRate`, `ReceiptObject`). Never use `*Entity` suffixes or cross-domain table re-aliases (`ShellUserEntity`, `ShellGroupEntity`).
- **One Table/Resource, One File:** Independent tables with their own API resources (`expenses`, `settlements`, `billing-cycles`, `groups`, `group-members`, `group-invites`, `audit-logs`, `reminders`, `settings`, `notifications`, `receipts`, `fx`) each own a dedicated `src/types/<domain>.ts` and `src/dto/<domain>.ts`.
- **Zero Runtime Code:** `src/types/*.ts` contains `import type` and type/interface declarations only.

```ts
// src/types/billing-cycles.ts — Domain owns the struct
export type BillingCycleStatus = "OPEN" | "CLOSED";

export interface BillingCycle {
  id: string;
  group_id: string;
  period_start: string;
  period_end: string;
  status: BillingCycleStatus;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
}

export type BillingCycleInsert = Omit<
  BillingCycle,
  "id" | "status" | "closed_by" | "closed_at" | "created_at"
> &
  Partial<
    Pick<
      BillingCycle,
      "id" | "status" | "closed_by" | "closed_at" | "created_at"
    >
  >;

export type BillingCycleUpdate = Partial<BillingCycle>;
```

```ts
// src/types/database.ts — Thin Supabase schema registry consuming domain entities
import type { BillingCycle, BillingCycleInsert, BillingCycleUpdate } from "./billing-cycles";

export interface Database {
  public: {
    Tables: {
      billing_cycles: {
        Row: BillingCycle;
        Insert: BillingCycleInsert;
        Update: BillingCycleUpdate;
        Relationships: [...];
      };
    };
  };
}
```

### 2. Target `src/` Directory Layout

```text
src/
├── app/
│   ├── api/
│   │   └── [[...route]]/
│   │       └── route.ts            # ONLY file in src/app/api/ — mounts Hono app via handle(app)
│   ├── auth/                       # /auth/callback, /auth/signout (delegates to src/controllers/auth.controller.ts)
│   ├── login/                      # page.tsx -> src/controllers/ + components/
│   ├── join/[slug]/                # page.tsx -> src/controllers/ + components/
│   └── (app)/                      # Thin SSR layout/pages -> src/controllers/ + colocated components/
├── components/                     # STRICTLY cross-page shared UI: {ui, shell, onboarding, shared}
├── routes/                         # Manual Hono (@hono/zod-openapi) API route registry & middleware
│   ├── index.ts                    # Root OpenAPIHono app (basePath "/api"), global onError & route mounting
│   ├── middleware.ts               # Rate-limit middleware (via session.service), Zod validation hook, error formatter
│   ├── account.routes.ts
│   ├── audit-logs.routes.ts
│   ├── auth.routes.ts
│   ├── billing-cycles.routes.ts
│   ├── cron.routes.ts
│   ├── dashboard.routes.ts
│   ├── expenses.routes.ts
│   ├── fx.routes.ts
│   ├── group-invites.routes.ts
│   ├── group-members.routes.ts
│   ├── groups.routes.ts
│   ├── health.routes.ts
│   ├── notifications.routes.ts
│   ├── realtime.routes.ts          # SSE via hono/streaming
│   ├── receipts.routes.ts
│   ├── reminders.routes.ts
│   ├── search.routes.ts
│   ├── settings.routes.ts
│   └── settlements.routes.ts
├── controllers/                    # Shared in-process controllers (called by BOTH Hono routes & SSR page.tsx)
│   ├── pagination.ts               # Centralized PaginationMeta builder & slicing helper
│   ├── account.controller.ts
│   ├── audit-logs.controller.ts
│   ├── auth.controller.ts
│   ├── billing-cycles.controller.ts
│   ├── cron.controller.ts
│   ├── dashboard.controller.ts
│   ├── expenses.controller.ts
│   ├── fx.controller.ts
│   ├── group-invites.controller.ts
│   ├── group-members.controller.ts
│   ├── groups.controller.ts
│   ├── notifications.controller.ts
│   ├── realtime.controller.ts
│   ├── receipts.controller.ts
│   ├── reminders.controller.ts
│   ├── search.controller.ts
│   ├── settings.controller.ts
│   ├── settlements.controller.ts
│   └── shell.controller.ts
├── dto/                            # Transfer Objects ONLY (5-tier minus Entity: *Request, *Output, *Resource, *Response)
│   ├── common.ts                   # ApiResponse, ApiErrorResponse, ActionResult, PaginationRequest, PaginationMeta, ExportFormat, primitives
│   ├── account.ts
│   ├── audit-logs.ts
│   ├── auth.ts
│   ├── billing-cycles.ts
│   ├── dashboard.ts
│   ├── expenses.ts
│   ├── fx.ts
│   ├── group-invites.ts
│   ├── group-members.ts
│   ├── groups.ts
│   ├── notifications.ts
│   ├── receipts.ts
│   ├── reminders.ts
│   ├── search.ts
│   ├── settings.ts
│   ├── settlements.ts
│   ├── shell.ts
│   └── index.ts                    # Type-only barrel
├── services/                       # Server-only domain services (owns createClient, session/auth, DB/storage queries)
│   ├── engines/                    # Pure server-only domain algorithms (debt-simplification.ts, split-engine.ts, expense-ledger.ts)
│   ├── session.service.ts          # Request-cached createClient + authenticated user/membership resolver
│   ├── account.service.ts
│   ├── audit-logs.service.ts
│   ├── auth.service.ts
│   ├── billing-cycles.service.ts
│   ├── cron.service.ts
│   ├── dashboard.service.ts
│   ├── expenses.service.ts
│   ├── fx.service.ts
│   ├── group-invites.service.ts
│   ├── group-members.service.ts
│   ├── groups.service.ts
│   ├── notifications.service.ts
│   ├── realtime.service.ts
│   ├── receipts.service.ts
│   ├── reminders.service.ts
│   ├── search.service.ts
│   ├── settings.service.ts
│   ├── settlements.service.ts
│   └── shell.service.ts
├── types/                          # Canonical unsuffixed domain entities (zero runtime code, zero database.ts imports)
│   ├── database.ts                 # Thin Supabase Database registry (imported ONLY by src/lib/supabase/*)
│   ├── audit-logs.ts               # GroupAuditLog, GroupAuditLogInsert
│   ├── billing-cycles.ts           # BillingCycle, BillingCycleInsert, BillingCycleUpdate
│   ├── expenses.ts                 # Expense, ExpenseInsert, ExpenseUpdate, ExpenseRevision
│   ├── fx.ts                       # FxRate
│   ├── group-invites.ts            # GroupInvite, GroupInviteInsert, GroupInviteUpdate
│   ├── group-members.ts            # GroupMember, GroupMemberInsert, GroupMemberUpdate
│   ├── groups.ts                   # Group, GroupInsert, GroupUpdate
│   ├── notifications.ts            # Notification, NotificationInsert
│   ├── receipts.ts                 # ReceiptObject
│   ├── reminders.ts                # ReminderLog, ReminderLogInsert
│   ├── settings.ts                 # User, UserUpdate, SettlementHandle, SettlementHandleInsert, SettlementHandleUpdate
│   ├── settlements.ts              # Settlement, SettlementInsert, SettlementUpdate
│   └── index.ts                    # Type-only barrel
├── lib/                            # Platform infrastructure ONLY (ZERO domain directories)
│   ├── api/                        # envelope.ts (okResponse/errorResponse helpers)
│   ├── auth/                       # redirects.ts (pure redirect sanitizer)
│   ├── security/                   # rate-limit.ts, idempotency.ts
│   └── supabase/                   # server.ts, admin.ts, middleware.ts, env.ts (FORBIDDEN in app/routes/controllers/client)
└── utils/                          # STRICTLY allowlisted pure stateless client-safe helpers (ZERO @/dto or @/types imports)
    ├── cn.ts
    ├── cycles.ts
    ├── design-tokens.ts
    ├── export.ts                   # Client CSV/JSON serialization, formula-injection escaping & Blob download
    ├── formatters.ts
    ├── money.ts
    ├── split-preview.ts
    └── url-state.ts
```

### 3. Clean 5-Tier Unidirectional Contract (Supersedes ADR-0009's 6-Tier Contract)

Removing redundant `*Input` wrappers yields a crisp **5-tier contract** with strict one-way data flow (`*Request` → `Entity` → `*Output` → `*Resource` → `*Response`):

| Tier                  | Naming Pattern          | Canonical Location      | Allowed Consumers                                                                                              |
| :-------------------- | :---------------------- | :---------------------- | :------------------------------------------------------------------------------------------------------------- |
| **1. API Request**    | `<Op><Domain>Request`   | `src/dto/<domain>.ts`   | Client UI, `src/routes/**`, `src/controllers/**`, `src/services/**`                                            |
| **2. Domain Entity**  | `<Domain>` (unsuffixed) | `src/types/<domain>.ts` | `src/services/**`, `src/types/database.ts` (never Client UI or API responses)                                  |
| **3. Service Output** | `<Op><Domain>Output`    | `src/dto/<domain>.ts`   | `src/services/**` → `src/controllers/**` ONLY (**never references `*Resource` or `*Response`**)                |
| **4. API Resource**   | `<Domain>Resource`      | `src/dto/<domain>.ts`   | `src/routes/**`, `src/controllers/**`, SSR props, Client UI                                                    |
| **5. API Response**   | `<Op><Domain>Response`  | `src/dto/<domain>.ts`   | `src/routes/**`, `src/controllers/**`, SSR `page.tsx`/`layout.tsx`, Client UI (**never references `*Output`**) |

### 4. One `*Request` DTO per API Endpoint & View-Layer State Splitting

- **`*Request` Suffix Mandatory Everywhere:** Every API request contract in `src/dto/**`—including shared base interfaces such as `PaginationRequest` in `src/dto/common.ts` (replacing `PaginationParams`)—MUST end with `Request` (never `*Params`, `*Payload`, `*Body`, or `*Query`).
- **Path Params Merged Into `*Request` (Zero `*Input` Wrappers):** Route path parameters (such as `groupId`, `expenseId`, `settlementId`, `handleId`, `userId`) are merged directly into the endpoint's single `*Request` DTO (validated alongside body/query via `@hono/zod-openapi` in `src/routes/`). Services accept that single `*Request` directly—eliminating Tier 2 `*Input` wrappers completely.
- **Inline Literal Enum Unions on `*Request`:** Define literal unions directly on the `*Request` interface fields instead of exporting standalone `*Filter` / `*Option` / `*Tab` helper types from `src/dto/`:
  ```ts
  // src/dto/expenses.ts — ONE Request DTO for GET /api/expenses
  export interface ListExpensesRequest extends PaginationRequest {
    groupId?: string;
    cycleSlug?: string;
    category?: string;
    ownership?: "all" | "paid-by-me" | "split-with-me";
    status?: "all" | "settled" | "pending";
    searchQuery?: string;
    sortBy?:
      "date-desc" | "date-asc" | "amount-desc" | "amount-asc" | "share-desc";
  }
  ```
- **Client Consumes ONE `*Request`; Spread Locally Only if Needed:** Client views import and assemble the single `*Request` interface for API calls. Local UI state slices or dropdown props are derived inside the colocated view layer (`src/app/<route>/components/use<Name>.ts`), **never** fragmented in `src/dto/`.

### 5. Client-Side Exports & `report` API Naming

- **Export Serialization Strictly on the Client:** Server routes and services NEVER generate CSV strings or stream `Content-Disposition: attachment` downloads.
- **Use the `report` Suffix for Exportable Data Endpoints:**
  - `GET /api/expenses/report` (replaces `GET /api/expenses/export`) → `ExpensesReportRequest`, `ExpensesReportResource`, `ExpensesReportResponse`
  - `GET /api/settings/report` (replaces `GET /api/settings/export`) → `SettingsReportResource`, `SettingsReportResponse`
  - Neither request nor resource carries a `format` field or pre-serialized `csv`/`json` strings.
- **Unpaginated Capped JSON Contract & CSV Security:** Report endpoints return unpaginated filtered JSON capped at **10,000 rows** with `meta: { truncated: boolean, totalCount: number, ... }` inside `ApiResponse<T>`. Client conversion lives in `src/utils/export.ts`, which preserves **CSV formula-injection neutralization** (`=`, `+`, `-`, `@` cell prefix escaping) and triggers browser Blob downloads.
- **Export Format Options:** Feature-specific export formats stay in the colocated client view layer; shared formats reused across multiple features (e.g., `ExportFormat = "csv" | "json"`) live once in common (`src/dto/common.ts` / `src/utils/export.ts`).

### 6. Service-Owned Supabase & Authentication Boundary (Zero Supabase in `src/app/**`, `src/routes/**` & `src/controllers/**`)

- **All Supabase Access & Auth Live in `src/services/`:** Neither SSR pages/layouts, `src/app/api/[[...route]]/route.ts`, `src/routes/**`, nor `src/controllers/**` may import `@/lib/supabase/*` or `@supabase/*`. Even special routes (`auth/*`, `auth/callback`, `realtime/events`, `cron/cycle-reset`) delegate all Supabase operations to dedicated services (`auth.service.ts`, `realtime.service.ts`, `cron.service.ts`).
- **Single-Step Entry Flow (`entry → controller → service`):**
  - **SSR Pages / Layouts:** Invoke the shared in-process controller directly (`const result = await expensesController.list()`). On `401` / `UNAUTHORIZED`, call `redirect("/login")`; otherwise pass the `*Response` data to the client view. No `page → check user → load service` pre-check dance.
  - **HTTP API (`src/app/api/[[...route]]/route.ts` → `src/routes/`):** Single Hono catch-all entrypoint dispatches to declarative `src/routes/*.routes.ts` handlers, which validate via Zod and invoke `src/controllers/<domain>.controller.ts`.
- **Session & User-Derived Context Resolved Inside Services:** `src/services/session.service.ts` resolves the server Supabase client, authenticated `user.id`, profile, and memberships (memoized per request via React `cache()`).
- **Zero User-Derived Fields in Payloads:** Strip `actorUserId`, caller `userId`, caller profile, and caller membership lists from all service payloads. Only explicit caller-chosen target selectors (`groupId`, `expenseId`, `settlementId`, counterparty `recipientId`/`paidBy`) appear in `*Request`.

### 7. Shared In-Process Controllers, Paired Services & Flattened Top-Level API URLs

- **Shared In-Process Controllers for SSR & HTTP Parity (Zero HTTP Loopback):**
  - `src/services/<domain>.service.ts` returns pure domain `*Output` (never `*Resource`, never `PaginationMeta`).
  - `src/controllers/<domain>.controller.ts` maps `*Output` → `*Resource` + `PaginationMeta` → `*Response`.
  - Both `src/routes/<domain>.routes.ts` (HTTP via Hono) and SSR `src/app/**/page.tsx` / `layout.tsx` (in-process) invoke the **same controller**, guaranteeing 100% identical pagination, `*Resource` shape, and `401` handling without HTTP self-call overhead.
- **Single-Table Service Discipline & Controller Orchestration:**
  - Each `src/services/<domain>.service.ts` owns **only its own table** (atomic, focused single-table reads/writes). Domain services MUST NOT mutate foreign tables or import sibling `<other>.service.ts` modules (only `session.service.ts` and pure `src/services/engines/*`).
  - **Controllers Orchestrate Multi-Table Workflows:** Whenever one user action spans multiple tables (e.g., creating an expense + emitting notifications + appending an audit log), the controller (`src/controllers/<domain>.controller.ts`) composes the separate single-table services (`expensesService` + `notificationsService` + `auditLogsService`).
  - **Atomic Transactions & Row Locks via Postgres RPC (Invoked by Controllers):** Because `@supabase/supabase-js` uses stateless PostgREST HTTP requests and cannot span `BEGIN`/`COMMIT` or `SELECT ... FOR UPDATE` locks across separate JS calls, any multi-table write requiring true ACID atomicity or row locking (e.g., cycle close + `AUTO_SETTLED` settlements, or atomic group + initial admin member creation) executes inside a **Postgres SQL RPC function** (real Postgres transaction + `FOR UPDATE` locks), coordinated at the controller boundary through a thin RPC service wrapper (`src/services/transactions.service.ts`).
- **Cohesive Domain-Paired `<domain>.routes.ts` + `<domain>.controller.ts` + `<domain>.service.ts`:**
  - Merge CRUD (`list`, `create`, `update`, `delete`, `report`) per domain resource so each service stays ~150–400 lines.
  - Separate independent tables with their own APIs (`groups`, `group-members`, `group-invites`, `audit-logs`, `reminders`, `expenses`, `settlements`, `billing-cycles`) into their own route+controller+service sets so `groups.service.ts` cannot bloat back into a 2,000-line god-file.
  - Ban redundant `src/services/**/service.ts`, `queries.ts`, and `types.ts` files. Extract pure algorithms shared across services into `src/services/engines/`.
- **Manual Hono Routing (`src/app/api/[[...route]]/route.ts`) & Flattened Top-Level API URLs:**
  Replace Next.js's nested file-system API folders with **one single catch-all file** (`src/app/api/[[...route]]/route.ts` exporting `GET`, `POST`, `PUT`, `PATCH`, `DELETE` via `handle(app)` from `hono/vercel`), while flattening nested sub-resources to clean top-level REST paths in `src/routes/*.routes.ts`:

| Legacy Nested URL                                            | Flattened Canonical URL                                        |
| :----------------------------------------------------------- | :------------------------------------------------------------- |
| `/api/groups/[groupId]/expenses`                             | `/api/expenses` (`GET`, `POST`)                                |
| `/api/groups/[groupId]/expenses/[expenseId]`                 | `/api/expenses/[expenseId]` (`PATCH`, `DELETE`)                |
| `/api/expenses/export`                                       | `/api/expenses/report` (`GET`)                                 |
| `/api/groups/[groupId]/settlements`                          | `/api/settlements` (`GET`, `POST`)                             |
| `/api/groups/[groupId]/settlements/[settlementId]`           | `/api/settlements/[settlementId]` (`PATCH`, `DELETE`)          |
| `/api/groups/[groupId]/billing-cycles/close`                 | `/api/billing-cycles/close` (`POST`)                           |
| `/api/groups/[groupId]/audit-log`                            | `/api/audit-logs` (`GET`)                                      |
| `/api/groups/[groupId]/reminders`                            | `/api/reminders` (`POST`)                                      |
| `/api/groups/[groupId]/members/[userId]`                     | `/api/group-members/[userId]` (`DELETE` / `PATCH`)             |
| `/api/groups/[groupId]/guests`, `.../guests/claim`           | `/api/group-members/guests`, `/api/group-members/guests/claim` |
| `/api/groups/[groupId]/invite`, `.../invite/regenerate`      | `/api/group-invites`, `/api/group-invites/regenerate`          |
| `/api/groups/join`                                           | `/api/group-invites/join` (`POST`)                             |
| `/api/settings/export`                                       | `/api/settings/report` (`GET`)                                 |
| `/api/groups/[groupId]/recurring-rules`                      | **DELETED** (dead v1 table)                                    |
| `/api/groups/[groupId]/{route,archive,restore,leave,ratios}` | Kept under `/api/groups/[groupId]/` (group-entity actions)     |

### 8. Manual Hono Routing (`hono` + `@hono/zod-openapi`), Middleware & Deterministic OpenAPI

- **Install & Standardize on `hono`, `@hono/zod-openapi`, and `zod`:** Replace all hand-rolled `UUID_REGEX.test(...)`, `typeof` checks, duplicated query parsers, and 44 nested Next.js `route.ts` files with declarative `@hono/zod-openapi` routes in `src/routes/*.routes.ts` mounted onto a single `OpenAPIHono` instance at `src/app/api/[[...route]]/route.ts`.
- **Centralized Hono Middleware (`src/routes/middleware.ts` & `src/routes/index.ts`):**
  1. Path, query, and JSON body parsing + `zod` schema validation (returning standardized `400 VALIDATION_ERROR` with structured field details via `@hono/zod-openapi`'s `defaultHook`).
  2. Per-user rate-limiting middleware (`429 RATE_LIMITED` + `Retry-After`) resolving the caller key via `src/services/session.service.ts` (so routes have zero Supabase imports).
  3. Global `app.onError(...)` and response helper translating controller/service errors (`400`, `401`, `403`, `404`, `409`, `429`, `500`, `503`) into canonical `{ error, code, details }` JSON envelopes (`src/lib/api/envelope.ts`), plus `hono/streaming` (`streamSSE`) for `/api/realtime/events`.
  4. Centralized pagination formatting via `src/controllers/pagination.ts`.
- **Amends ADR-0006 (`npm run docs:api`):** Update `scripts/docs-api.mjs` to emit `docs/architecture/openapi.json` (OpenAPI 3.1.0) and `docs/architecture/api-routes.md` deterministically from `app.getOpenAPIDocument(...)` on `src/routes/index.ts` (replacing static AST scraping of `src/app/api/**/route.ts`), while `scripts/docs-module-map.mjs` reads `verifications/tier1/arch/.dependency-cruiser.mjs`.

### 9. Zero Dead v1 Baggage, Zero Shims & Strict `src/utils/` Allowlist

- **Purge Dropped v1 Schema Fields & Tables:** Delete every DTO field, type, `null` stub, and route referencing v2-dropped schema items (`exchangeRateSource`, `originalAmountCents`, `originalCurrency`, `exchangeRate`, `isRecurringGenerated`, `recurringRuleId`, `recurringOccurrenceDate`, `recurring_rules`, `receiptStorageUsedBytes`, `instantSettlementTag`, `simplifyDebts`, `leaseEndDate`).
- **Delete Unused / Orphan DTOs & Unnecessary Comments:** Zero unreferenced exports in `src/dto/**` (remove `ExpenseCategoryName`, etc.); strip ASCII banner dividers (`// -------`), redundant tier header comments, and obvious comments.
- **Zero Backward-Compatibility Shims:** Delete `?tab=` query-param fallbacks, `ExpenseLedgerTab` / `*Entity` aliases, superseded `src/lib/{expenses,groups,settings}/` directories (21 files), and 1-line `export * from "@/utils/..."` shims.
- **Strict `src/utils/` Allowlist & Client `use*` Hooks:** Move `debt-simplification.ts`, `expense-ledger.ts`, and `split-engine.ts` into `src/services/engines/`. `src/utils/` may contain **only** `{cn, cycles, design-tokens, export, formatters, money, split-preview, url-state}.ts` and MUST NEVER import `@/dto/**` or `@/types/**`. Client feature tools/state live in colocated `use<Name>.ts` hooks (`src/app/<route>/components/` or `src/components/shared/`). Service engines reuse canonical entities from `src/types/<domain>.ts` (or `Pick<Entity, ...>`) instead of re-declaring ad-hoc duplicate structs.

### 10. Updated Layer Dependency Graph

```mermaid
flowchart TD
  Client["Client UI (src/components/**, src/app/**/components/**)"]
  Utils["Allowlisted Pure Utils (src/utils/*)"]
  SSR["SSR Pages & Layouts (src/app/**/page.tsx, layout.tsx)"]
  CatchAll["Single Hono Catch-All (src/app/api/[[...route]]/route.ts)"]
  Routes["Manual Hono + Zod-OpenAPI Routes & Middleware (src/routes/*.routes.ts)"]
  Controllers["Shared Controllers & Mappers (src/controllers/<domain>.controller.ts)"]
  DTO["5-Tier Transfer Objects (src/dto/*)"]
  Services["Domain Services & Engines — owns auth & Supabase (src/services/*)"]
  Entities["Canonical Domain Entities (src/types/<domain>.ts)"]
  DBTypes["Supabase Schema Registry (src/types/database.ts)"]
  SupaServer["Supabase Server Infra (src/lib/supabase/*)"]

  Client -->|"Single *Request, *Resource, *Response"| DTO
  Client --> Utils
  Client -->|"fetch /api/*"| CatchAll
  CatchAll -->|"handle(app)"| Routes
  SSR -->|"In-process call (zero HTTP loopback); handles 401 redirect"| Controllers
  Routes -->|"Zod validation + rate limit + error envelope"| Controllers
  Controllers -->|"Maps *Output → *Resource + PaginationMeta → *Response"| DTO
  Controllers -->|"Calls service with *Request"| Services
  Services -->|"Accepts *Request, returns *Output (never *Resource)"| DTO
  Services -->|"Canonical unsuffixed entities"| Entities
  Services --> SupaServer
  DBTypes -->|"Consumes domain entities"| Entities
  SupaServer --> DBTypes
```

### 11. Hard-Blocking Deterministic Tier 1 Gates (Closing All 6 Loopholes)

All rules below MUST be enforced deterministically across `verifications/tier1/arch/.dependency-cruiser.mjs`, `verifications/tier1/arch/verify-layer-boundaries.mjs`, `eslint.config.mjs`, and `.github/workflows/tier1-aspect-router.yml`:

1. **`database-types-boundary`:** ONLY `src/lib/supabase/` may import `src/types/database.ts`.
2. **`no-client-to-entities-or-controllers`:** Client components (`src/components/**`, `src/app/**/components/**`, and any `"use client"` file) MUST NOT import `src/types/**`, `src/routes/**`, `src/controllers/**`, `src/services/**`, `src/lib/supabase/**`, or `@supabase/*`.
3. **`no-app-to-supabase` & `supabase-from-boundary`:** Zero `@/lib/supabase/*` or `@supabase/*` imports and zero `.from(` / `.rpc(` / `.storage.from(` calls anywhere in `src/app/**`, `src/routes/**`, or `src/controllers/**` (only `src/services/**` and `src/lib/security/**`).
4. **`no-app-direct-services` & `single-api-catchall`:** `src/app/**` and `src/routes/**` call `src/controllers/**`, never `src/services/**` directly (except `src/routes/middleware.ts` calling `session.service.ts` for per-user rate-limit keys). `src/app/api/` MUST contain ONLY `src/app/api/[[...route]]/route.ts` (zero nested API subfolders).
5. **`no-types-to-runtime`:** Domain files in `src/types/<domain>.ts` may only `import type` from sibling domain `src/types/` files—never `database.ts`, `src/dto/`, `src/controllers/`, `src/services/`, `src/app/`, `src/components/`, or `src/lib/`.
6. **Strict `src/dto/**` Static Audit (in `verify-layer-boundaries.mjs`):**
   - Zero imports from `@/types/database`.
   - Zero `*Entity` or `*Input` exported types; every API request type ends with `Request` (zero `*Params`/`*Payload`/`*Body`/`*Query`).
   - Zero `*Output` types referencing `*Resource` or `*Response`; zero `*Response` types referencing `*Output`; zero `*Resource`/`*Response` imports inside `src/services/**`.
   - Zero unreferenced/orphan exported DTO types across `src/`.
   - Zero dropped v1 field names (`exchangeRateSource`, `originalAmountCents`, `originalCurrency`, `exchangeRate`, `isRecurringGenerated`, `recurringRuleId`, `receiptStorageUsedBytes`, `instantSettlementTag`, `simplifyDebts`, `leaseEndDate`).
7. **Strict `src/utils/` Allowlist & Purity (`no-utils-to-dto-or-types`):** `src/utils/` may contain ONLY `{cn, cycles, design-tokens, export, formatters, money, split-preview, url-state}.ts` and MUST NOT import `@/dto/**`, `@/types/**`, `@/services/**`, `@/lib/**`, `@/components/**`, or `@/app/**`.
8. **Service & Lib Hygiene (`no-cross-service-imports`):** Zero `src/lib/{expenses,groups,settings}/` directories; zero `src/services/**/service.ts`, `queries.ts`, or `types.ts`; zero 1-line `export * from "@/utils/..."` shims; domain services (`src/services/<domain>.service.ts`) MUST NOT import sibling domain services (only `session.service.ts` and `src/services/engines/*`—multi-table orchestration lives in `src/controllers/**`); zero `/api/*/export` routes or server `Content-Disposition: attachment` CSV/JSON downloads.
9. **ESLint Alignment & Strict Boundary Typing:**
   - Extend `eslint.config.mjs` `no-restricted-imports` to include `"src/app/**/components/**/*.{ts,tsx}"` alongside `src/components/**` and `src/utils/**`, adding bans on `@/types/**`, `@/controllers/**`, and (in `src/utils/**`) `@/dto/**`.
   - Enforce **strict explicit parameter and return types** (`@typescript-eslint/explicit-module-boundary-types: "error"`, `@typescript-eslint/explicit-function-return-type: "error"`, and `@typescript-eslint/no-explicit-any: "error"`) across `src/services/**/*.ts`, `src/controllers/**/*.ts`, and `src/routes/**/*.ts` so no exported service, controller, or route handler can omit typed `*Request` / `*Output` / `*Response` signatures or silently leak `any` / inferred shapes.
10. **CI Hard-Blocking Graduation:** Wire `node verifications/tier1/arch/verify-layer-boundaries.mjs` into `.github/workflows/tier1-aspect-router.yml` alongside `depcruise --config verifications/tier1/arch/.dependency-cruiser.mjs src`, and flip the `architecture` CI job from `continue-on-error: true` to **hard-blocking (`continue-on-error: false`)** once the migration passes green. Single `dependency-cruiser` config lives strictly at `verifications/tier1/arch/.dependency-cruiser.mjs`.

### 12. Phased Migration Roadmap

1. **Wave 1 — Domain Entities, 5-Tier DTOs & Hono / Zod Infrastructure:** Create domain-first `src/types/<domain>.ts` structs and thin `src/types/database.ts`; split & clean all `src/dto/<domain>.ts` files (removing `*Entity`, `*Input`, standalone filter types, unused exports, dropped v1 fields, and banner comments; renaming `PaginationParams` → `PaginationRequest`); install `hono`, `@hono/zod-openapi`, and `zod`, and scaffold `src/routes/index.ts`, `src/routes/middleware.ts`, `src/app/api/[[...route]]/route.ts`, `src/services/session.service.ts`, and `src/controllers/pagination.ts`.
2. **Wave 2 — Domain Services, Engines & Purging Legacy `src/lib/` / `src/utils/`:** Move `debt-simplification.ts`, `expense-ledger.ts`, and `split-engine.ts` into `src/services/engines/` (reusing canonical `src/types/` entities); consolidate all domain logic (including the 7 non-compliant API routes and `auth`/`realtime`/`cron`) into flat `<domain>.service.ts` files owning Supabase + session resolution and returning pure `*Output`; delete legacy `src/lib/{expenses,groups,settings}/`.
3. **Wave 3 — Shared In-Process Controllers, Manual Hono Routes & Client-Side Reports:** Build flat `src/controllers/<domain>.controller.ts` mappers (`*Output → *Resource + PaginationMeta → *Response`) and `src/routes/<domain>.routes.ts` with flattened top-level REST URLs; delete all legacy nested `src/app/api/**/route.ts` folders (leaving only `src/app/api/[[...route]]/route.ts`); replace `/api/*/export` with `/api/*/report` (10,000-row cap + `meta.truncated`) and move CSV/JSON serialization + formula-injection escaping to `src/utils/export.ts`; rewire SSR `page.tsx`/`layout.tsx` and client hooks to call controllers / flattened URLs and drop all client `@/utils/expense-ledger` imports.
4. **Wave 4 — Hard-Blocking Tier 1 Gates & Deterministic Docs Sync:** Activate all strict checks in `verify-layer-boundaries.mjs`, `.dependency-cruiser.mjs`, and `eslint.config.mjs` (including `@typescript-eslint/explicit-module-boundary-types`, `explicit-function-return-type`, and `no-explicit-any` on `src/services/**`, `src/controllers/**`, and `src/routes/**`); update `scripts/docs-api.mjs` to emit OpenAPI 3.1.0 and `api-routes.md` from `@hono/zod-openapi` (`src/routes/index.ts`); wire `verify-layer-boundaries.mjs` into `.github/workflows/tier1-aspect-router.yml` and flip `architecture` to `continue-on-error: false`; regenerate `npm run docs:all`; verify `npm run typecheck`, `npm run lint`, `npm run verify:tier1:all`, `npm test`, and `npm run build` all exit `0`.

## Consequences

- **Positive:** Single domain-first source of truth for entities in `src/types/<domain>.ts`; clean 5-tier unidirectional flow with zero `*Output` / `*Resource` inversion; 100% identical SSR and client API responses via shared in-process controllers without HTTP loopbacks; literally one file in `src/app/api/` (`[[...route]]/route.ts`) with flat code-based Hono routing, Zod validation, and schema-accurate OpenAPI generation; zero dead v1 baggage; and hard-blocking Tier 1 CI gates that close every loophole exposed in ADR-0009.
- **Negative:** Replacing Next.js file-based API routes with a Hono catch-all router, flattening nested URLs, and removing client-side `@/utils/expense-ledger` imports touches client hooks, SSR pages, API tests, `scripts/docs-api.mjs`, and OpenAPI specs across all 4 waves.
