# Coding Style & Architecture Guide

This document defines the exact coding standards, layer boundaries, and contracts enforced by the repository's Tier 1 deterministic verification gates. Read this before writing or refactoring code so changes pass on the first check without trial-and-error push/verify loops.

---

## 1. Directory Layout & Layer Ownership

```text
src/
├── app/
│   ├── api/[[...route]]/route.ts    # ONLY API route file (Hono catch-all dispatch)
│   └── <route>/                     # kebab-case filenames ONLY
│       ├── page.tsx / layout.tsx    # Next.js reserved files
│       ├── components/*.tsx         # Route-colocated UI components
│       ├── hooks/use-*.ts           # Route-colocated React hooks
│       └── utils/*.ts               # Route-colocated pure client helpers
├── components/                      # Global shared UI ONLY (subdirectories only, no loose files)
│   ├── ui/                          # Pure presentational primitives
│   ├── shared/                      # Cross-route shared components/hooks/utils
│   └── shell/                       # App shell & layout chrome
├── controllers/*.controller.ts      # Thin orchestration, Zod validation, auth guards, DTO mapping
├── services/*.service.ts            # Flat files only (no subdirs). Single-table DB ownership
├── dto/*.ts                         # Pure server-anchored API/domain contracts + transformers
├── types/*.ts                       # 1:1 DB row entities + `as const` domain enums/constants
├── lib/                             # Server/shared infrastructure (supabase, auth, security, errors, validation, transform)
└── utils/*.ts                       # Flat pure `.ts` helpers only (no subdirs, no runtime imports)
```

### Forbidden Locations & Files
- **No `src/routes/`** — dispatch directly from `src/app/api/[[...route]]/route.ts` to `src/controllers/`.
- **No extra files in `src/app/api/`** — `src/app/api/[[...route]]/route.ts` must be the ONLY file.
- **No top-level `src/hooks/`** — colocate hooks under `src/app/<route>/hooks/` or `src/components/<group>/hooks/`.
- **No barrel `index.ts` / `index.tsx`** under `src/app/` or `src/components/`. Import files directly.
- **No `src/controllers/pagination.ts`**, **no `src/services/engines/`**, **no nested `src/services/**/` subdirectories**, **no `src/utils/**/` subdirectories**.
- **No `src/lib/supabase/client.ts`** and **no `createBrowserClient`** anywhere in `src/`.
- **No route/controller domain folders inside global `src/components/`** (e.g. `src/components/expenses/` is forbidden; colocate under `src/app/(app)/expenses/components/`).
- **No `@hono/zod-openapi`** in `package.json` or imports.
- **No orphan/unused modules** in `src/` — delete files not imported anywhere in `src/`.

---

## 2. Universal Code Rules (`src/**`)

| Rule | Do | Don't |
| :--- | :--- | :--- |
| **Comments** | Write self-explanatory code & names. | **Zero comments** (`//` or `/* */`) anywhere inside `src/**`. |
| **Error handling** | Propagate errors or handle/report them explicitly. | Never write empty `catch {}`, `catch { return null/false/undefined }`, or `.catch(() => null)`. |
| **Types & `any`** | Use explicit parameter & return types in `src/services/`, `src/controllers/`, `src/utils/`, `src/lib/`, and `src/app/api/[[...route]]/route.ts`. | Never use explicit `any`. |
| **Filenames** | Use `kebab-case` for all files under `src/app/`. | Never use `camelCase` or `PascalCase` filenames under `src/app/`. |
| **Code duplication** | Extract logic shared across **2+ files** into `src/utils/` or `src/lib/`. | Never duplicate internal helpers or 3+ statement code blocks across files; never leave single-caller modules/exports in `src/utils/` or `src/lib/`; never keep single-use internal helper functions in controllers/services/lib/utils. |
| **Circular imports** | Keep dependencies strictly acyclic. | Never introduce circular dependencies or unresolvable imports. |

---

## 3. Where Types Must Live (Strict Type Placement Matrix)

| Location | Allowed Type Declarations | Forbidden |
| :--- | :--- | :--- |
| **`src/types/<table-slug>.ts`** | 1:1 DB table entity (`interface` matching a table in `src/types/database.ts`, unsuffixed name, optional `*Insert`/`*Update`) + pure `as const` domain enum/constant objects and derived union types (`typeof X[keyof typeof X]`). | No non-DB interfaces; no `*Entity`/`*Row`/`*DTO`/`*Output`/`*Resource`/`*Response` suffixes; no sub-object helper types (inline them on the primary entity); no runtime functions; no imports outside sibling `src/types/` (never `database.ts`). |
| **`src/dto/<domain>.ts`** | Pure **server-anchored** data contracts ending strictly in **`Request`**, **`Output`**, **`Resource`**, or **`Response`**, plus co-located `createTransformer(...)` exports. | **No `*Input`**, `*Params`, `*Payload`, `*Body`, `*Query`, `*Entity`, `*Item`, `*Data`, or unsuffixed types. **No client-only / UI DTO files** (e.g., `*-ui.ts`). **No client-only types smuggled into server DTO files** — every DTO file and every client-imported DTO symbol must be used on the server (`src/controllers/`, `src/services/`, or `src/app/api/`) directly or transitively via a server DTO. No function/callback/method signatures. No React/Next/UI/Zod imports. |
| **`src/controllers/` & `src/services/`** | None (only `AsyncLocalStorage` internal plumbing or `*Client` aliases). | No local `interface` or `type` declarations; import entities from `@/types` (services/DTOs only) and contracts from `@/dto/*`. |
| **`src/utils/` & `src/lib/`** | Local non-domain helper/option/result types (e.g. `PaginationRange`, `RateLimitResult`, `FormatOptions`) so explicit boundary types stay clean. | Never declare DTO- or entity-named types (`*Request`, `*Response`, `*Resource`, `*Output`, `*Dto`, `*DTO`, `*Entity`, `*Row`) here. |
| **`src/components/**/*.tsx` & `src/app/**/*.tsx`** | `interface *Props` and `interface *ContextValue` inside `.tsx` files only. | No other local `interface`/`type` declarations (no view-model wrappers like `DashboardExpenseItem`, `SplitGroupViewModel`, `DashboardFlatSnapshot`). Reuse server-anchored `*Request`/`*Resource`/`*Response` DTOs directly, indexed property types (`ExpenseResource["splitMethod"]`), primitives, or inline parameter types. |
| **`src/components/**/*.ts` & `src/app/**/*.ts`** (hooks & colocated utils) | Inline parameter/return types, primitives, and imported server-anchored DTOs. | No local `interface`/`type` declarations (do not move UI state types to `src/dto/` either). |

---

## 4. DTO & API Contract Rules (`src/dto/**` & `docs/architecture/openapi.json`)

- **Allowed imports in `src/dto/`:** Only sibling `src/dto/*`, canonical entities in `src/types/` (excluding `src/types/database.ts`), and `@/lib/transform`. Never import `zod`, `react`, `next/*`, `lucide-react`, `@/components/*`, `@/app/*`, `@/services/*`, `@/controllers/*`, or `@supabase/*`.
- **Tier separation:**
  - `*Output` (service layer) must **never** reference `*Resource` or `*Response`.
  - `*Response` (API layer) must **never** reference `*Output`.
  - Services must **never** import `*Resource` or `*Response`.
  - Client UI must **never** import `*Output`.
- **Server-anchored rule:**
  - Never create `src/dto/*-ui.ts` or client-only composite state DTOs (even if renamed to `*Response` or `*Resource`).
  - If client code imports a `*Request` type (e.g. `CreateExpenseRequest`), bind that type on the server controller too so client and server share the exact contract.
  - Zero unreferenced/orphan exported DTO symbols across `src/`.
- **Flat, strongly typed resources:**
  - No `unknown`, `Json`, or `Record<string, unknown>` inside `*Resource`.
  - Max 1 sub-level nesting inside `*Resource` (no `Record<...>` or deeply nested arrays of nested objects).
  - No god-resources embedding sibling domain `*Resource[]` arrays — split into focused endpoints.
  - `ApiResponse<T, M>` `meta` must contain only lightweight scalars or flat pagination metadata (no arrays, `*Resource`, `*Entity`, or deep objects).
- **Transformers (`createTransformer`):**
  - Co-locate `TargetResource = createTransformer(...)` in `src/dto/<domain>.ts`.
  - Never use silent fallbacks (`?? ""`, `?? 0`, `?? false`, `|| ""`, `|| 0`) inside `createTransformer(...)` — throw a typed `AppError` or map explicitly.
- **OpenAPI parity:** Every route registered in `src/app/api/[[...route]]/route.ts` must match `docs/architecture/openapi.json` (flattened URLs; no legacy `/api/groups/:id/expenses` or `/export` endpoints — use `/report` JSON endpoints and serialize CSV/JSON on the client).

---

## 5. Controllers (`src/controllers/*.controller.ts`)

- **Single namespaced export:** Export exactly one `export const <camelDomain>Controller = { ... }` object. Never export standalone functions or duplicate method aliases pointing to the same function.
- **Standard CRUD verbs:** Use `get`, `list`, `create`, `update`, `remove` (never `delete`, never `append*`/`fetch*`/`load*`/`build*`, never redundant domain nouns like `listExpenses` on `expensesController`).
- **Thin & focused (max 350 lines):**
  - Never import sibling controllers (`./*.controller` or `@/controllers/*`).
  - Never import `@/lib/supabase/*`, `@supabase/*`, `@/utils/money`, `@/utils/formatters`, or `@/lib/security/rate-limit`.
  - Never drive an orphan service that has no matching controller (except cross-cutting `session`, `users`, `transactions`).
  - No `for`/`while` loops, no in-memory `.find(x => x.id === ...)` / `.filter(x => x.id === ...)` lookups, no ternary query branching between service calls, no `await` DB/service calls inside loops or `.map(async ...)`.
  - Use `TargetResource.fromMany(...)` instead of calling `TargetResource.from(...)` inside `.map()` or loops. No ad-hoc `to*Resource` / `map*ToResource` helpers in controllers.
- **Zod validation:**
  - Every parameterized controller method must validate inputs inline using `zod` + `parseInput(...)` from `@/lib/validation` (or `.safeParse(...)`).
  - Never hoist module-level `const *Schema = z...`, never define a local `parseInput`/`validateInput` helper, never add alias fallbacks (`data.a ?? data.b`), never leave unused `_request` parameters.
- **Return types & errors:**
  - Return `*Resource` or `*Response` only (never `*Output` or raw entities from `@/types`).
  - Never swallow `RecordNotFoundError` to return `[]` — let `RecordNotFoundError` propagate.
  - Never throw `new Error(...)`, hand-written prose error strings/templates, or HTTP status codes (`400`, `401`, `403`, `404`, etc.) — throw canonical `AppError` subclasses from `@/lib/errors`.
  - Never use magic domain string literals (import `as const` constants from `@/types`). No `console.log(...)`.
  - Never set `Content-Disposition: attachment` on the server.
- **Mandatory auth & tenant guards:**
  - Every non-public controller method must authenticate via `sessionService.getUserId()` / `getOptionalUserId()` (or cron secret check).
  - Any method accepting `groupId`, calling a group-scoped service, or looking up a child resource must call an explicit guard (`assertActiveGroupMember`, `assertActiveGroupAdmin`, or `groupMembersService.getByGroupAndUser`).
  - Any method accepting `userId` in input must compare it to the authenticated session user or require `assertActiveGroupAdmin()`.

---

## 6. Services (`src/services/*.service.ts`) & API Entrypoint (`src/app/api/[[...route]]/route.ts`)

### Services
- **Single namespaced export:** Export exactly one `export const <camelDomain>Service = { ... }` object (max 350 lines; standard CRUD verbs; no duplicate aliases).
- **Single-table ownership:** Each service may query at most **one** Supabase table matching its domain name, and no two services may query the same table. Never import sibling `*.service.ts` (only `session.service.ts` is allowed).
- **I/O only:** Every exported service method (outside `session.service.ts`) must perform DB/external I/O. Move shared pure logic (2+ callers) to `src/utils/` or `src/lib/`, or inline single-caller pure logic at its call site.
- **No boilerplate / no raw errors:**
  - No `if (!supabase)` or `if (!userId)` guards (session helpers fail fast).
  - No `adminSupabase ?? supabase` fallback.
  - No manual `const { data, error } = await supabase.from(...)` error destructuring — centralize query error handling in the Supabase layer.
  - No manual empty-array fallback returns (`if (!rows || rows.length === 0) return []`).
  - No hand-rolled `validate*`/`normalize*` functions — validate once with Zod at the controller boundary.
  - No `NextResponse.json`, `new Response`, `{ ok: false, status }`, `{ error: ... }`, `throw new Error(...)`, HTTP status codes, magic domain strings, `console.log`, UI formatters, or rate-limit imports.
  - No `await` DB calls inside loops / `.map(async ...)`.
- **Supabase queries:** Direct `.from(...)` / `.rpc(...)` / `.storage.from(...)` calls are allowed ONLY in `src/services/**` and `src/lib/security/**`. `src/types/database.ts` may ONLY be imported in `src/lib/supabase/**`.

### API Catch-All (`src/app/api/[[...route]]/route.ts`)
- No `zod` imports or schema definitions (validation belongs in controllers).
- No manual `c.json({ error: ... })` outside `app.onError` / `app.notFound` — throw typed `AppError`.
- No raw `Database[...]["Row"]` references.
- Only `session.service.ts` may be imported from `src/services/`; dispatch all domain work to `src/controllers/`.

---

## 7. Frontend, Client Isolation, A11y & Design Tokens

- **Strict client import isolation (`'use client'`, `src/components/**`, `src/app/**/components/**`):**
  - Never import `@/types` or `@/types/*` (not even `as const` enums; use DTO types from `@/dto/*` or indexed properties like `ExpenseResource["splitMethod"]`).
  - Never import `@/controllers/*`, `@/services/*`, `@/lib/supabase/*`, `@/lib/auth/*`, `@/lib/security/*`, or `@supabase/*`.
  - Page components in `src/app/<route>/components/` must not import from sibling route `components/` folders — promote shared UI to `src/components/shared/`.
  - `src/components/ui/` primitives must never import `src/lib/supabase/*` or `src/app/*`.
- **Accessibility & DOM IDs (all `.tsx` under `src/app/` and `src/components/`, excluding `src/components/ui/` internals):**
  - Every interactive element (`Button`, `button`, `Input`, `DateInput`, `SearchInput`, `input`, `Select`, `select`, `Switch`, `SegmentedControl`, `Dropdown`, `Link`, `a`, `textarea`) must have:
    1. A unique deterministic DOM identifier (`id`, `data-testid`, or `idPrefix` for `SegmentedControl`) — zero duplicate static `id="..."` within a file.
    2. An accessible name (`aria-label`, `aria-labelledby`, `label`, `triggerAriaLabel`, `ariaLabel`, visible child text, or input placeholder).
- **Tailwind & Design Tokens:**
  - **Zero arbitrary Tailwind bracket classes** (`-[...]`, e.g. `text-[13px]`, `bg-[#...]`, `w-[248px]`) anywhere under `src/`.
  - Keep `src/utils/design-tokens.ts`, `tailwind.config.ts` (`extend.colors`, `extend.fontFamily`, `extend.borderRadius`, `extend.spacing["ds-*"]` without overriding built-in spacing keys), and `src/app/globals.css` (`@theme` block + `tabular-nums`) strictly in sync.
- **404-for-Empty Backend Contract & Error Handling (Client & SSR):**
  - **Backend contract:** The Supabase query wrapper (`src/lib/supabase/wrapper.ts`) throws `RecordNotFoundError` whenever a query returns zero rows, and controllers propagate it intentionally so empty collection/report/search endpoints return HTTP `404` with `code: "RECORD_NOT_FOUND"`.
  - **Client list, report & search fetches:** All client collection, list, report, and search endpoints MUST use `fetchJsonOrEmptyList` from `@/utils/http` (which treats HTTP `404` as `{ data: [] }` when `code !== "NOT_FOUND"`) and render clean empty states (or a `tone="info"` toast for empty exports), never error banners or error toasts.
  - **Optional singleton lookups:** Optional single-record endpoints (e.g. `/api/groups/:id/settings`) MUST use `fetchJsonOrNull` from `@/utils/http` — never `res.ok ? res.json() : null` or empty `catch` blocks that silently swallow `401`, `403`, or `500` errors.
  - **Specific entity lookups & mutations:** Entity-by-ID lookups and write mutations (`POST`, `PATCH`, `DELETE`) MUST NOT treat `404` as empty; surface clear, accessible error feedback (`role="alert"`, `AlertBanner`, or error toast).
  - **SSR loaders (`page.tsx`):** Server-side page loaders MUST use `loadOrEmptyList` / `loadOrFallback` from `@/lib/ssr-helpers.ts` to handle `RecordNotFoundError` without swallowing unexpected failures.
  - **Multi-active-group state isolation:** Transitions across active groups or scopes MUST key fetched state by active scope, clear stale data on scope change, empty/`404` results, and errors, and never leak optimistic items from one group into another.

---

## 8. Database & Migrations (`supabase/migrations/*.sql`)

- **No lint suppressions:** Never add `squawk-ignore` or `atlas:nolint`.
- **Money & precision:** Never use `FLOAT`, `FLOAT4`, `FLOAT8`, `DOUBLE`, or `REAL`. Every `*_cents` column (`CREATE TABLE` or `ALTER TABLE ADD COLUMN`) must be `BIGINT`.
- **Security:**
  - Every active `public.*` table must enable RLS (`ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY`).
  - Every new or changed `SECURITY DEFINER` function must explicitly set `SET search_path = ''` (empty search path, with all object references schema-qualified) and `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC, anon, authenticated` (granting `EXECUTE` only to the minimal intended role such as `service_role`).
- **Forbidden statements:** Zero `CREATE VIEW` / `CREATE MATERIALIZED VIEW` and zero `TRUNCATE` in migrations.
- **Lock safety:** Prefer `CREATE INDEX CONCURRENTLY` on existing tables and avoid unsafe destructive drops (`DROP TABLE` / `DROP COLUMN` without `IF EXISTS`, or `ADD COLUMN ... NOT NULL` without a default).

---

## 9. Tests (`tests/**/*.test.{ts,tsx}`)

- **Single-layer test isolation:** Never mix multiple architectural layers (`api-route`, `controller`, `service`, `ui`) in the same test file. Keep API route tests, controller tests, service tests, and `.test.tsx` UI tests in separate files.
- **API route tests:** Import only `@/app/api/[[...route]]/route` (never legacy per-route paths or `@/routes/*`).
- **Anti-tautology & anti-bypass:**
  - Never commit `.only`, `fit`, `fdescribe`, or `expect.assertions(0)`.
  - Never write tautological assertions (`expect(true).toBe(true)`).
  - Every test file with `test()`/`it()` blocks must contain real assertions (`expect`/`assert`).
  - Avoid `.skip` and excessive mocking (`vi.mock` / `vi.spyOn` >= 6 calls triggers warnings; prefer testing pure modules and contracts directly).

---

## 10. Pre-Push Verification Workflow

When using the remote verification API (`POST /sync` with `X-Action: verification`):

1. **Discover available options:**
   ```json
   { "list": true }
   ```
2. **Debug a single gate fast with full untruncated output:**
   ```json
   { "tier": 1, "gate": "verify-architecture-patterns" }
   ```
   ```json
   { "tier": 1, "gate": "verify-layer-boundaries" }
   ```
3. **Run an aspect or full Tier 1 check (defaults to errors-only with full failure logs + `passedGates` list):**
   ```json
   { "tier": 1, "aspect": "architecture" }
   ```
   ```json
   { "tier": 1, "aspect": "all" }
   ```
