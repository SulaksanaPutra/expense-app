# AGENTS.md

## Project overview

**LedgerSplit** is a multi-tenant expense-splitting and shared-ledger web app built with **Next.js 16**, **TypeScript 5.9**, **Hono** (single catch-all API router), **Supabase / PostgreSQL 17**, **Tailwind CSS**, **Vitest**, **StrykerJS**, and **Playwright**.

This file gives essential context for coding agents. For deep-dive specifications, read the source docs before changing a subsystem:

- Ledger math, locking, and lifecycle invariants (`INV-1`–`INV-7`): `docs/specs/ledger-invariants.md`

- Tenant isolation and auth rules (`ISO-1`–`ISO-3`): `docs/specs/tenant-isolation.md`

- UI geometry and accessibility contract: `docs/specs/ui-ux-contract.md`

- API contract (OpenAPI 3.1): `docs/architecture/openapi.json`

- Verification gate routing: `verifications/checklists/*.yaml`

## Setup, build & verification commands

Run the fast inner loop after every edit; run the full gate before finishing a task.

```
# Fast inner loop (routes changed files via verifications/checklists/*.yaml)
node verifications/tier1/run-tier1-local.mjs --aspect=changed

# Targeted aspect: architecture | backend-api | business-logic | database | security | ui-ux
node verifications/tier1/run-tier1-local.mjs --aspect=architecture

# Individual checks
npm run typecheck
npm run lint
npm run test
npx --no-install knip
npx depcruise --config verifications/tier1/arch/.dependency-cruiser.mjs src

# Pre-PR verification (mirrors CI: deterministic gates + build; run Stryker diff-scoped on changed mutable files)
node verifications/tier1/run-tier1-local.mjs --gate=typecheck,lint,knip,a11y-dom-ids,arbitrary-classes,design-tokens,dependency-cruiser,verify-layer-boundaries,verify-architecture-patterns,verify-error-contracts,verify-client-http-contracts,verify-typed-constants,verify-ledger-atomicity,migration-audit,schema-contracts,openapi-contract-audit,controller-auth-guards,suppression-gate,production-stub-scan --strict
npm run build
# Optional diff-scoped Stryker (same as CI tier1-mutation):
# npx --no-install stryker run verifications/tier1/business-logic/stryker.config.mjs --incremental --mutate <comma-separated-changed-files>

# Run when touching DB/RLS or UI routes/modals
npm run test:rls
npx playwright test --config=verifications/tier1/a11y/playwright.a11y.config.ts

```

## Project structure

Follow strict unidirectional flow: `UI` → `@/utils/http` → `Hono catch-all` → `Controllers` → `Services` → `Supabase / PostgreSQL 17`.

- `src/app/api/[[...route]]/route.ts` — Single Hono catch-all entrypoint (`app.onError` / `app.notFound` live here; no `src/routes/`, no shadow API routes, no `"use server"`, no `/export` routes—use `/report` JSON endpoints and serialize downloads on the client).

- `src/controllers/*.controller.ts` — Flat, single-domain controllers (namespace export). Declare Zod schemas **inline inside each function** via `parseInput(z.object(...), ...)` (never hoist schemas to top level), run awaited `authSession.getUserId()` + `groupMembersService.getByGroupAndUser(...)` guards, orchestrate services, and map outputs via `Resource.from(...)`.

- `src/services/*.service.ts` — Flat, single-table DB services (namespace export). Only layer allowed to call Supabase `.from()` / `.rpc()` / `.storage.from()`. Do not import `src/types/database.ts` directly (only `src/lib/supabase/` may import it), and do not manually destructure `{ error }` from Supabase queries (handle query errors centrally in the Supabase layer).

- `src/dto/*.ts` — Pure `*Request`, `*Output`, `*Resource`, and `*Response` types plus co-located `Resource.from(...)` / `fromMany(...)` transformers. Inline nested sub-objects on the parent interface (no `*Data`/`*Item`/`*Params` helper types) and never export unreferenced orphan DTOs.

- `src/types/` — 1:1 DB domain entities matching tables in `Database["public"]["Tables"]` (`src/types/<domain>.ts`), typed `enum` / `as const` constants (`src/types/<domain>.ts`, `src/types/common.ts`), and generated DB types (`src/types/database.ts`).

- `src/lib/{supabase,errors,security,auth,api,validation,transform}/` — Categorized infra only (zero root files in `src/lib/`). `src/lib/supabase/` is the sole importer of `src/types/database.ts`.

- `src/utils/` — Flat pure `.ts` helpers with zero mutable module state and zero imports from `@/dto` or `@/types`.

- `src/components/{ui,shell,shared}/` — Max depth 2. `ui/` primitives must stay pure (no hooks, routing, network I/O, or feature imports); `shared/` requires 2+ route consumers.

## Code style & patterns

Only non-obvious project rules enforced by Tier 1 AST verifiers:

- **Naming, types & size**: `kebab-case` filenames; no barrel `index.ts`; no untyped `.js/.jsx/.mjs/.cjs` in `src/`. No local `type`/`interface` declarations inside `src/services/**`, `src/controllers/**`, or `src/lib/**` (all types belong in `src/types/` or `src/dto/`). Inline single-use private helpers instead of extracting 1-caller functions. Hard line limits: **600 lines** for services/controllers (warn 350), **450 lines** and max **2 components** for UI files (warn 300). Banned method prefixes: `append*`, `fetch*`, `load*`, `build*`; deletions must be scoped (`deleteBy*`).

- **Explicit types**: All functions in `src/services/**`, `src/controllers/**`, and `src/app/api/**` require explicit parameter and return types with zero `any` and `noUncheckedIndexedAccess: true`.

- **3-layer errors & typed constants**: Never write raw error text or HTTP status codes in services/controllers, and never use raw string literals for domain values. Define transport-agnostic `AppError` classes in `src/lib/errors/index.ts`, map HTTP statuses exclusively in `src/lib/errors/http.ts`, and reference typed `enum` / `as const` constants from `src/types/`.

- **Ledger atomicity**: Max **1 mutating DB call** per exported service method and max **1 mutating service/RPC call** per exported controller action. Encapsulate multi-table writes in a single PostgreSQL RPC.

```
// Good: inline Zod schema, awaited authSession.getUserId() + group guard before service call, Resource.fromMany()
export const expensesController = {
  async listByGroup(rawInput: unknown): Promise<ExpenseListResponse> {
    const input = parseInput(z.object({ groupId: z.string().uuid() }), rawInput);
    const userId = await authSession.getUserId();
    const membership = await groupMembersService.getByGroupAndUser(input.groupId, userId);
    if (!membership) throw new ForbiddenError();
    const output = await expensesService.listByGroup(input.groupId);
    return ExpenseResource.fromMany(output);
  },
};

// Good: client collection GET honors 404-for-empty contract (never raw fetch() or res.ok ? json : null)
const expenses = await fetchJsonOrEmptyList<ExpenseResource>(`/api/expenses?groupId=${groupId}`);

```

- **UI & a11y**: Zero arbitrary Tailwind classes (`text-[13px]`, `bg-[#...]`), zero inline `style={{...}}`, zero raw CSS hex/rgb/hsl colors (keep `src/utils/design-tokens.ts`, `tailwind.config.ts`, and `src/app/globals.css` in sync). Every interactive element needs a deterministic `id` / `data-testid` (or `idPrefix`) AND an accessible name. Keep `375x812` and `390x844` viewports free of horizontal overflow or sticky-bar CTA overlap.

## Testing instructions

- Keep unit/integration tests strictly **layer-isolated** (never mix controller, service, API, and UI in one file). Tests importing UI components must use `.test.tsx`.

- Vitest enforces `allowOnly: false`, `passWithNoTests: false`, and `expect.requireAssertions: true`. Write property-based and state-machine tests directly against `docs/specs/ledger-invariants.md`.

- Core domain modules must reach **≥70% per-file mutation score** under StrykerJS (`verifications/tier1/business-logic/check-stryker-per-file.mjs`).

- Every Playwright spec in `tests/e2e/` must import `test` and `expect` from `./helpers/error-guard`. UI fetch mocks must return `404 RECORD_NOT_FOUND` for empty collections, not empty `200`s.

## Database & security considerations

- **Money & schema**: All `*_cents` columns must be `BIGINT` (zero floats, `MONEY`, or `SERIAL` PKs). Sync every new/changed SQL table and column into `Database["public"]["Tables"]` in `src/types/database.ts` and matching `src/types/*.ts` entities.

- **RLS & privileges**: Every `public` table must be logged (no `UNLOGGED`), enable RLS, and have non-permissive policies (no `USING (true)`, `1=1`, `TO anon`, or bare `auth.uid() IS NOT NULL`). `SECURITY DEFINER` functions must `SET search_path = ''` and revoke `EXECUTE` from `public`/`anon`. Foreign keys to `auth.users` / `public.users` need explicit `ON DELETE CASCADE` or `SET NULL`.

- **Lock safety**: Use `CREATE INDEX CONCURRENTLY`, never `ADD COLUMN ... NOT NULL` without a default, never `DROP SCHEMA ... CASCADE`, `TRUNCATE`, or unbounded `UPDATE`/`DELETE` without `WHERE`. No SQL views in `public`. Contract-phase drops must use the `drop_` prefix.

- **Tenant & taint safety**: `SUPABASE_SERVICE_ROLE_KEY` and admin Supabase clients are server-only (`ISO-3`). Cross-group IDOR requests must return `403`/`404` with zero leaked fields (`ISO-2`). Sanitize untrusted inputs before HTML sinks (`DOMPurify.sanitize` / `escapeHtml`).

## Boundaries

### Always

- Run `node verifications/tier1/run-tier1-local.mjs --aspect=changed` after edits and `--aspect=all` + `npm run build` before finishing.

- Update `docs/architecture/openapi.json` whenever adding or modifying routes in `src/app/api/[[...route]]/route.ts`, including explicit `security` requirements on every authenticated operation.

- Preserve `INV-1`–`INV-7` (integer minor-unit conservation, acyclic debt simplification, hybrid expense locking, pending settlement isolation, `Idempotency-Key` replay / `409` conflict, and group lifecycle guards).

### Ask first

- Adding a new unauthenticated route to `verifications/tier1/api/public-endpoints-allowlist.json`.

- Changing schema contracts, adding new npm dependencies, or modifying `verifications/` policies.

- Breaking changes to `docs/architecture/openapi.json` or `docs/specs/*.md`.

### Never

- Add inline suppressions (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `nosemgrep`, `stryker-disable`, `squawk-ignore`, `atlas:nolint`, `v8`/`c8`/`istanbul` ignore) or expand shrink-only allowlists.

- Ship stubs or markers under `src/` (`TODO`, `for now`, `for simplicity`, `simplified`, `as a fallback`, `placeholder` in comments/server code, nil UUIDs, or dev auth bypass flags).

- Create `src/lib/supabase/client.ts`, import `src/types/database.ts` outside `src/lib/supabase/`, import Supabase/services/controllers/`*Output` in client UI, or import across sibling services/controllers.

- Commit `.only`, `.skip`, `.todo`, blanket-mock core domain/auth modules under test, or swallow errors in empty `catch {}` blocks.

- Disable RLS, grant privileges to `anon`, or leak `err.message`/`err.stack`/SQL internals in HTTP responses.

## PR & review checklist

- \[ \] `node verifications/tier1/run-tier1-local.mjs --aspect=all` exits `0`

- \[ \] `npm run build` exits `0`

- \[ \] OpenAPI spec (`docs/architecture/openapi.json`) matches all Hono routes with explicit `security` and passes Redocly/Schemathesis contracts

- \[ \] DB migrations (if any) pass Squawk, `check-migrations.mjs`, `check-schema-contracts.mjs`, `check-migration-policy.py`, and `npm run test:rls`

- \[ \] UI changes (if any) pass Playwright a11y + `375x812`/`390x844` mobile geometry checks

<!-- BEGIN GENERATED:tier1-sync -->

### Auto-synced Tier 1 contract parameters

| Contract                        | Enforced Value                                                                   |
| :------------------------------ | :------------------------------------------------------------------------------- |
| Routed aspects (6)              | `ui-ux`, `database`, `backend-api`, `business-logic`, `architecture`, `security` |
| Tier 1 gate count               | 34 gates in `verifications/tier1/run-tier1-local.mjs`                            |
| Allowed `src/lib/` categories   | `supabase`, `errors`, `security`, `auth`, `api`, `validation`, `transform`       |
| Controller / service line limit | Warn `500`, hard max `750`                                                       |
| UI component limit              | Warn `450`, hard max `650`, max `2` components/file                              |
| Allowed DTO suffixes            | `/(?:Output                                                                      | Request | Resource | Response)$/`   |
| Banned method verb prefixes     | `/^(append                                                                       | fetch   | load     | build)(?:[A-Z] | $)/i` |
| Required controller auth call   | `await authSession.getUserId()`                                                  |
| Stryker per-file mutation floor | `>= 70%`                                                                         |

| Checklist Aspect | Spec Anchor                       | Criteria |
| :--------------- | :-------------------------------- | :------- |
| `architecture`   | `docs/specs/tenant-isolation.md`  | 13       |
| `backend-api`    | `docs/specs/tenant-isolation.md`  | 4        |
| `business-logic` | `docs/specs/ledger-invariants.md` | 7        |
| `database`       | `docs/specs/ledger-invariants.md` | 5        |
| `security`       | `docs/specs/tenant-isolation.md`  | 7        |
| `ui-ux`          | `docs/specs/ui-ux-contract.md`    | 9        |

<!-- END GENERATED:tier1-sync -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
