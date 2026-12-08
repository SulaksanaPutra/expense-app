# ADR-0011: Controller-Owned Validation, Direct API-to-Controller Dispatch & Mandatory Legacy Cleanup

- **Status:** Draft (Amends [ADR-0010](./0010-domain-entities-in-src-types.md) and [ADR-0006](./0006-deterministic-architecture-documentation.md))
- **Date:** 2026-12-08

## Context

Implementing [ADR-0010](./0010-domain-entities-in-src-types.md) introduced two major design flaws and left a large amount of legacy code behind:

1. **Validation Placed in Routes Instead of Controllers:** Runtime validation (`zod`) was implemented inside `src/routes/*.routes.ts` via `@hono/zod-openapi` (`createRoute`, `zodValidationDefaultHook`, `c.req.valid(...)`), while `src/controllers/*.controller.ts` performed zero runtime validation. Any SSR or in-process caller invoking controllers directly bypassed runtime validation completely.
2. **Bloated `src/routes/*.routes.ts` Acting as Duplicate Controllers:** To satisfy `@hono/zod-openapi`, 18 separate route files (~300–500 lines each) were created, duplicating DTO shapes, query-alias fallbacks (`query.groupId ?? query.group`), manual `if (!groupId)` guards, and HTTP error mapping. Because `src/app/api/[[...route]]/route.ts` already exists as a dynamic catch-all, this entire intermediate route layer is redundant.
3. **Incomplete Legacy Cleanup (Shadowing & Dead Files):** ADR-0010 explicitly mandated removing legacy files, yet the migration stopped mid-way and left behind:
   - **41 legacy `src/app/api/**/route.ts` files** that actively shadow `src/app/api/[[...route]]/route.ts` under Next.js App Router precedence.
   - **29 legacy files** under `src/services/{expenses,groups,notifications,settings,shell}/` sitting alongside the new flat `src/services/*.service.ts` files.
   - **5 banned files** in `src/utils/` (`debt-simplification.ts`, `expense-ledger.ts`, `group-helpers.ts`, `redirects.ts`, `split-engine.ts`).
   - **3 empty legacy folders** under `src/lib/{expenses,groups,settings}/`.

## Decision

We amend ADR-0010 with three binding rules: **controller-owned Zod validation**, **direct API-to-controller dispatch (eliminating `src/routes/`)**, and **mandatory, gate-enforced cleanup of all legacy files**.

### 1. Validation Lives in `src/controllers/`

- **Single Runtime Validation Boundary:** Every controller function in `src/controllers/<domain>.controller.ts` validates its incoming input at runtime using `zod` (`safeParse`) before calling any service or engine.
- **Identical HTTP & SSR Enforcement:** Because both `src/app/api/[[...route]]/route.ts` (HTTP) and `src/app/**/page.tsx` / `layout.tsx` (SSR in-process) call the same controller, all callers share identical validation rules and standardized error results:
  ```ts
  { ok: false, status: 400, code: "VALIDATION_ERROR", error: "...", details: parsed.error.flatten() }
  ```
- **Zero Validation in the API Entrypoint:** The HTTP catch-all never defines Zod schemas, never runs `zodValidationDefaultHook`, and never performs manual field checks (`if (!groupId)`).

### 2. Delete `src/routes/` — Direct API-to-Controller Dispatch

- **Remove the Intermediate `src/routes/` Layer:** Delete all 18 `src/routes/*.routes.ts` files and drop `@hono/zod-openapi` from runtime routing.
- **Single Dynamic Catch-All (`src/app/api/[[...route]]/route.ts`):** Uses plain `Hono` (`basePath("/api")`) with:
  1. Global middleware (per-user rate limiting via `src/services/session.service.ts` and global `onError` JSON envelope).
  2. One generic `dispatch(controllerFn, successStatus = 200)` adapter that extracts raw `{ ...params, ...query, ...body }`, invokes the controller directly, and maps `ActionResult` to `c.json(result.data, successStatus)` or `{ error, code, details }`.
  3. One compact route table mapping `(METHOD, /path)` directly to controller functions (plus `streamSSE` for `/api/realtime/events` and `/api/health` / `/api/ready`):

```ts
// src/app/api/[[...route]]/route.ts
app.get("/expenses", dispatch(listExpensesController));
app.get("/expenses/report", dispatch(getExpensesReportController));
app.post("/expenses", dispatch(createExpenseController, 201));
app.patch("/expenses/:expenseId", dispatch(updateExpenseController));
app.delete("/expenses/:expenseId", dispatch(deleteExpenseController));
```

- **No Duplicate Controller Logic:** All query normalization, default values, pagination, multi-table service orchestration, and `*Output → *Resource → *Response` mapping live exclusively in `src/controllers/<domain>.controller.ts`.

### 3. Mandatory Full Deletion & Zero Leftovers (Hard-Blocking Requirement)

All legacy files, empty folders, and replaced layers **MUST be physically deleted** as part of this migration — **zero leftovers, zero empty directories, zero compatibility shims, and zero deferred cleanup**. The migration is strictly **REJECTED / INCOMPLETE** if even a single legacy file or empty folder remains:

| Target | Mandatory Deletion Rule (Zero Leftovers Allowed) |
| :--- | :--- |
| `src/app/api/**` | **MUST DELETE** all **41 legacy `route.ts` files** and every legacy subfolder (`account`, `auth`, `cron`, `dashboard`, `dev`, `expenses`, `fx`, `groups`, `health`, `notifications`, `ready`, `realtime`, `receipts`, `reminders`, `search`, `settings`). **ONLY** `src/app/api/[[...route]]/route.ts` may exist under `src/app/api/`. |
| `src/routes/**` | **MUST DELETE** the **entire `src/routes/` directory** and every file inside it (all 18 `*.routes.ts` files, `index.ts`, `middleware.ts`). The `src/routes/` folder itself must not exist. |
| `src/services/{expenses,groups,notifications,settings,shell}/` | **MUST DELETE** all **29 legacy files** and all **5 legacy subfolders** completely. Only flat `src/services/*.service.ts` files and `src/services/engines/*` may exist under `src/services/`. |
| `src/utils/` | **MUST DELETE** the **5 banned files** (`debt-simplification.ts`, `expense-ledger.ts`, `group-helpers.ts`, `redirects.ts`, `split-engine.ts`). Only the 8 allowlisted files (`cn.ts`, `cycles.ts`, `design-tokens.ts`, `export.ts`, `formatters.ts`, `money.ts`, `split-preview.ts`, `url-state.ts`) may exist. |
| `src/lib/{expenses,groups,settings}/` | **MUST DELETE** the **3 leftover empty folders** completely. No domain folders (empty or non-empty) may exist under `src/lib/`. |
| `package.json` | **MUST REMOVE** `@hono/zod-openapi` from dependencies and regenerate `package-lock.json`. |

**Verification Requirement:** Before completing the migration, run a filesystem check confirming **0 leftover files and 0 empty legacy directories** across `src/app/api/`, `src/routes/`, `src/services/`, `src/utils/`, and `src/lib/`, alongside passing Tier 1 hard-blocking gates.

### 4. Updated Layer Dependency Graph

```mermaid
flowchart TD
  Client["Client UI (src/components/**, src/app/**/components/**)"]
  Utils["Allowlisted Pure Utils (src/utils/*)"]
  SSR["SSR Pages & Layouts (src/app/**/page.tsx, layout.tsx)"]
  CatchAll["Single Hono Catch-All + dispatch() (src/app/api/[[...route]]/route.ts)"]
  Controllers["Shared Controllers — Zod Validation + Orchestration + Mapping (src/controllers/*.controller.ts)"]
  DTO["5-Tier Transfer Objects (src/dto/*)"]
  Services["Single-Table Domain Services & Engines — owns Auth & Supabase (src/services/*)"]
  Entities["Canonical Domain Entities (src/types/<domain>.ts)"]
  SupaServer["Supabase Server Infra (src/lib/supabase/*)"]

  Client --> DTO
  Client --> Utils
  Client -->|"fetch /api/*"| CatchAll
  CatchAll -->|"dispatch(controllerFn)"| Controllers
  SSR -->|"In-process call"| Controllers
  Controllers -->|"Zod validate + map *Output -> *Response"| DTO
  Controllers -->|"Validated *Request"| Services
  Services --> DTO
  Services --> Entities
  Services --> SupaServer
```

### 5. Deterministic Tier 1 Gate & Docs Updates

- **`verifications/tier1/arch/verify-layer-boundaries.mjs` & `.dependency-cruiser.mjs`:**
  - Fail if `src/routes/` exists.
  - Fail if any file other than `src/app/api/[[...route]]/route.ts` exists under `src/app/api/`.
  - Fail if any legacy subfolder exists under `src/services/` (other than `engines/`) or `src/lib/{expenses,groups,settings}/`.
  - Fail if `src/utils/` contains any file outside the 8-file allowlist.
  - Fail if any `src/controllers/*.controller.ts` accepts input without Zod validation.
- **Amends ADR-0006 (`scripts/docs-api.mjs`):** Generate `docs/architecture/api-routes.md` (and `openapi.json` if retained) directly from the route table in `src/app/api/[[...route]]/route.ts` and controller Zod schemas, without requiring `src/routes/*.routes.ts`.

## Consequences

- **Positive:** Eliminates ~4,000+ lines of duplicated route/OpenAPI boilerplate; guarantees identical runtime validation for both HTTP and SSR callers inside `src/controllers/`; removes all 41 shadowing legacy API routes and 34+ stale legacy files; keeps the server architecture to 3 crisp layers (`[[...route]]/route.ts` → `controllers` → `services`).
- **Negative:** Requires moving Zod schemas from the deleted `src/routes/*.routes.ts` files into `src/controllers/*.controller.ts`, updating `scripts/docs-api.mjs` away from `@hono/zod-openapi`, and updating any client/test references still hitting legacy nested URLs before deleting the 41 old `route.ts` files.
