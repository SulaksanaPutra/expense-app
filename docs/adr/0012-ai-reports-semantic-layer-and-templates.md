# ADR-0012: AI Reports Semantic Layer, Personal Templates & Structured Execution Contract

- **Status:** Accepted (Extends [ADR-0011](./0011-controller-and-service-structure.md))
- **Date:** 2026-12-11

## Context

LedgerSplit's existing reporting surface (`GET /api/expenses/report` backed by the async `report_outbox` → `expense_reports` projection from [ADR-0011](./0011-controller-and-service-structure.md)) supports static CSV/JSON ledger export, while Dashboard and Expenses provide fixed KPI views. Users now need a dedicated **Reports** workspace (`/reports`, `/reports/[id]`) with an interactive AI chat experience (**Quick Report Chat** drawer and side-by-side **AI Report Builder** modal; visual/UX references in `.stitch/ledgersplit_reports/`, `.stitch/ledgersplit_reports_monthly_food_spend_by_member/`, `.stitch/ledgersplit_reports_new_report_template_modal_standalone/`, and `.stitch/ledgersplit_reports_quick_report_chat_drawer_standalone/`) that allows each user to converse with Google Gemini to create, preview, run, and save reusable personal report templates.

Designing this feature for a multi-tenant PostgreSQL/Supabase ledger surfaces five critical architectural tensions:

1. **LLM-Generated Raw SQL & Per-User Postgres `VIEW`s vs. Multi-Tenant Security:** Executing AI-authored raw SQL or issuing `CREATE VIEW` per saved template requires elevated DB privileges, risks bypassing Row-Level Security (`is_group_member(group_id)`) via view-owner execution semantics, causes schema/migration bloat across users, and makes query monitoring and schema evolution brittle.
2. **Rigid Single-Projection Coupling vs. Future Flexibility:** Coupling AI Reports permanently to `expense_reports` limits future analytical questions (e.g., cycle summaries, balances, debts, settlements, or split shares), yet duplicating every operational table into a separate async outbox projection introduces unnecessary maintenance overhead—and letting an LLM invent cross-table SQL `JOIN`s introduces silent fan-out double-counting bugs across mismatched table grains.
3. **Mutable Entity Names vs. Template Durability & LLM Context Scale:** Filtering saved templates by mutable names (`groups.name`, `users.full_name`) breaks historical and future matching whenever a group or user is renamed, while denormalizing names into fact tables triggers massive async backfill storms on every rename. Conversely, dumping every group and co-member list into the LLM system prompt does not scale for users in many groups.
4. **Global App-Shell State vs. Report Filters & Multi-Currency Accuracy:** Duplicating Group and Cycle dropdowns inside every report toolbar creates duality with the global Sidebar `Active Group` and TopBar `Cycle` (`< YYYY-MM >`). Meanwhile, rolling historical cross-group report totals into `User.display_currency` using spot `/api/fx` rates causes saved historical reports to drift daily.
5. **Dynamic UI Rendering vs. ADR-0011 Strict Contract Hygiene:** Custom reports return variable column sets and active filter controls, yet [ADR-0011](./0011-controller-and-service-structure.md) prohibits raw untyped JSONB leaks (`Record<string, unknown>`), server-side currency string formatting, cross-table service ownership, and service-layer rate limiting.

## Decision

We introduce **AI Reports** as a **dataset-extensible semantic reporting layer** governed by the following architectural decisions:

### 1. Declarative Report Spec & Dataset Registry (Zero Raw SQL, Zero Per-User `VIEW`s)

1. **Structured `ReportSpec` Instead of Raw SQL or `VIEW`s:**
   - The system NEVER generates or executes arbitrary LLM-authored SQL and NEVER runs DDL (`CREATE VIEW`) for user templates.
   - Instead, Gemini produces a strictly typed, versioned JSON **`ReportSpec`** (`schema_version: 1`) validated at the controller boundary with inline Zod schemas using canonical `as const` domain constants in `src/types/report-templates.ts`.
   - Saved templates persist as normal rows in `public.report_templates`, protected by strict per-user RLS (`user_id = auth.uid()`).

2. **Dataset Registry Pattern (`1 Template = 1 Dataset`, No AI-Invented SQL Joins):**
   - AI Reports sits above a server-side **Dataset Registry** where each registered dataset declares its allowlisted columns, `groupBy` dimensions, aggregation metrics, inline filters, supported KPI cards, execution RPC, and entity-ID hydration keys.
   - Every saved template binds strictly to **one registered dataset** (`1 Template = 1 Dataset`), defining an unambiguous table grain so monetary aggregations and pagination can never suffer SQL fan-out double-counting.
   - **Data-Source Strategy (No Mandatory Async Copy per Dataset):** AI Reports may register *any* read-safe, RLS-protected table—whether async-projected (`expense_reports`), write-time materialized (`group_cycle_summaries`, `group_balances`, `group_debts`), or naturally flat and indexed (`settlements`). New async projections (e.g., `expense_report_splits` for per-expense JSONB `split_breakdown` unnesting) are introduced *only* when direct indexed reads are genuinely expensive or require derived indexed keys (such as `cycle_slug`). As scale grows, operational isolation is achieved through composite indexing, short-TTL caching, time-based table partitioning, and routing read-only report queries to a read replica.
   - **v1 Registered Dataset (`EXPENSE_REPORTS`):** Queries `public.expense_reports` directly (base expenses only; post-lock `expense_adjustments` are excluded in v1 and `meta.lastSyncedAt` surfaces async projection freshness), supporting:
     - **Modes & Grouping Cardinality:** Itemized (`groupBy: []`) and multi-dimensional grouped (`groupBy: ReportGroupBy[]` with `0..3` allowlisted dimensions from `group_id`, `paid_by`, `category`, `cycle_slug`, `split_method`, `is_locked`, always partitioned by ISO `currency`; `week` bucketing is omitted in v1).
     - **Metrics:** `SUM(amount_cents)`, `COUNT(*)`, `AVG(amount_cents)`, `MAX(expense_date)`.
     - **Inline Filters:** `category` (`multi_select`), `paid_by` (`member_select`), `split_method` (`select`), `is_locked` (`boolean`), and `description` (`search`).
     - **KPI Summary Registry:** 0–3 deterministic dataset-supported KPI cards (e.g., total spend by currency + count, top group/member leader per currency, lock coverage %) computed inside the same read RPC—never arbitrary AI-invented SQL formulas.
   - **Cross-Dataset Quick Chat (Future Extensibility):** Once 2+ datasets are registered, Quick Report Chat may orchestrate parallel read-only tool calls across independent datasets without performing SQL joins across mismatched grains.

### 2. Immutable UUID Storage, Tool-Based Entity Resolution & API-Layer Hydration

3. **Filter & Store by Immutable UUIDs Only:**
   - `ReportSpec` stores entity references (`paidByIds`, and ad-hoc Quick Chat `groupIds`) strictly as immutable UUIDs—never mutable display names—so renaming a group or user never breaks saved templates or creates historical/future count gaps.
   - `expense_reports` remains lean and UUID-only (no denormalized `group_name` / `paid_by_name` columns and zero async rename backfills).

4. **Scalable Gemini Entity Resolution (`resolve_entities` Tool):**
   - The server NEVER dumps unbounded group or co-member lists into the Gemini prompt.
   - Gemini (`@google/genai`, Gemini Flash model) runs strictly server-side with function calling (`resolve_entities({ groupQuery?, memberQuery?, categoryQuery? })`).
   - Each tool invocation executes an indexed, RLS-scoped search (`LIMIT 10`) on the calling user's accessible groups/members/categories and returns only matching `{ id, name }` candidates. When multiple candidates match or a referenced name cannot be found, Gemini asks the user a clarifying question before finalizing the spec.

5. **Pure Report RPC + Controller/API-Layer Hydration + All-Groups Tenant Scope:**
   - Report execution runs through a single **`SECURITY INVOKER`** Postgres RPC (`run_expense_report_query`) invoked via `transactionsService` that queries strictly `public.expense_reports` (zero SQL joins to OLTP `groups` or `users` tables) using explicit allowlisted `CASE` branches over the `0..3` `groupBy` dimensions (zero dynamic `EXECUTE` SQL).
   - Because the RPC is `SECURITY INVOKER`, PostgreSQL automatically enforces `expense_reports_select_members` (`public.is_group_member(group_id)`) for the authenticated caller's JWT.
   - **All-Groups vs. Specific-Group Visibility:** Matching Dashboard and Expenses semantics, when `Active Group = All Groups`, the controller resolves the caller's `ACTIVE` memberships in `ACTIVE` groups (`groupMembersService` + `groupsService`) and passes those explicit `group_id`s into the RPC—excluding `ARCHIVED` groups and `FORMER_MEMBER` memberships by default. `ARCHIVED` or `FORMER_MEMBER` groups are queried only when explicitly selected as the `Active Group` (where RLS still permits historical reads).
   - The owning controller batch-hydrates the fixed set of entity ID keys (`group_id`, `paid_by`, and future `member_user_id`) via `groupsService.listByIds` and `usersService.listByIds` (zero N+1), enabling straightforward future caching (in-memory/Redis TTL) at the API layer. Missing/deactivated entities fall back cleanly to safe client-rendered fallback labels rather than failing report execution.

### 3. Global App-Shell Scope, Anchor-Cycle Time Windows & Zero FX Drift

6. **Global Sidebar & TopBar Govern Saved Templates (Anchor-Cycle Model):**
   - To eliminate dual-filter confusion, saved report templates do **not** duplicate Group or Cycle dropdowns in their inline filter bar.
   - **Group Scope:** Always governed by the global Sidebar `Active Group` (`All Groups` or a specific `group_id`).
   - **Time Scope (TopBar as Anchor Month):** The global TopBar cycle stepper (`< YYYY-MM >`) always acts as the **anchor cycle**, while each template's `ReportSpec` declares a `timeWindow`:
     - `SINGLE_CYCLE` *(default)*: exact TopBar cycle (`cycle_slug = anchor`).
     - `TRAILING_3_CYCLES`: 3-month window ending at the anchor cycle.
     - `TRAILING_6_CYCLES`: 6-month window ending at the anchor cycle.
     - `YEAR_TO_DATE`: `YYYY-01` through the anchor cycle of that year.
   - Inline filters on `/reports/[id]` (`category`, `paid_by`, `split_method`, `is_locked`, `description`) allow ephemeral local/URL overrides without mutating the saved template; `Reset` restores the template's saved defaults.
   - **Quick Chat Ad-Hoc Overrides:** In the ephemeral Quick Report Chat drawer, if the user explicitly names a specific group or month in natural language (e.g., *"Utilities across all groups last month"*), Quick Chat may apply an ad-hoc scope override for that immediate answer; promoting the result via **Save as Template** normalizes the saved spec to the global `Active Group` + anchor `timeWindow` contract.

7. **Native Per-Currency Aggregation, Sorting & Leader KPIs (Zero FX Drift):**
   - Consistent with Domain Invariant #4, every monetary aggregation in Postgres MUST partition by ISO-4217 `currency` (`GROUP BY ..., currency`). Mixed currencies are NEVER summed into a single integer.
   - Server responses return raw `BIGINT` minor units paired with ISO `currency` codes (no server-side currency formatting and no spot `/api/fx` mutation on historical report totals). Clients format native per-currency totals side-by-side (e.g., `$1,492.40` + `€298.50 EUR`) via `src/utils/money.ts`.
   - **Multi-Currency Ordering & Leader KPIs:** Monetary sorts order deterministically with `currency ASC, SUM(amount_cents) DESC` (or metric value with `currency ASC` tie-breaker so cross-currency minor units are never falsely equated). Leader KPI cards (such as `TOP_SPENDER`) report native per-currency leader rows (or highlight the primary currency leader with a `"+ N other currencies"` indicator) rather than summing or comparing disparate currencies.
   - Grouped boolean status fields (such as `is_locked` when aggregating multiple expenses without grouping by `is_locked`) compute a deterministic 3-state wire enum: `ALL_LOCKED`, `PARTIAL`, or `OPEN` via `BOOL_AND(is_locked)` / `BOOL_OR(is_locked)`.

### 4. Controlled Structured Report Response Contract & UI Execution Modes

8. **Flat Typed `columns + rows + filters + summary + lookups` Contract (ADR-0011 AST Compliant):**
   - Rather than returning untyped dynamic JSON, repeating `{ label, type }` on every cell, or exceeding ADR-0011's `max-one-sublevel-resource` nesting cap (`depth <= 2`), all report executions (Sample Preview, Live Saved Report, and Quick Chat inline cards) share one strictly flat typed wire contract defined in `src/dto/reports.ts`:
     - `columns: ReportColumnResource[]` — flat scalar descriptors `{ key, label, type, currencyKey?, align?, sortable }` where `type` is restricted to the canonical 6-value union: `"STRING" | "MONEY" | "NUMBER" | "DATE" | "BOOLEAN" | "BADGE"`.
     - `rows: ReportRowResource[]` — strictly flat scalar objects (whitelisted column values + raw UUID keys such as `groupId`, `paidById`; zero nested sub-objects inside rows and zero raw `Record<string, unknown>`).
     - `filters: ReportFilterResource[]` — flat active interactive controls constrained to the canonical control enum: `"CATEGORY_MULTI_SELECT" | "MEMBER_SELECT" | "SPLIT_METHOD_SELECT" | "BOOLEAN" | "SEARCH"`.
     - `summary: ReportKpiResource[]` — flat 0–3 deterministic typed KPI entries (one flat row per KPI-currency entry carrying scalar `kpiKey`, `currency`, `amountCents`, `count`, `percentage`, `entityId`, `otherCurrencyCount`) so nesting never exceeds depth 1.
     - `entities: ReportEntityLookupResource[]` (or top-level flat lookup arrays `users` / `groups`) — flat hydrated `{ entityType, id, label, secondaryLabel, avatarUrl }` entries batch-hydrated once per response so the UI renders avatars and group/member names while keeping every `*Resource` strictly within `depth <= 2` and same-domain AST rules.
     - `meta` — lightweight `ApiResponse` metadata (`{ pagination, isMock, lastSyncedAt, truncated, totalCount, limit }`); this ADR amends ADR-0011's `ALLOWED_META_KEYS` to include `isMock`.
   - **Builder Preview vs. Quick Chat Execution & Export CSV Rules:**
     - **AI Report Builder Modal:** Iterating in chat updates `ReportSpec` and renders deterministic **Sample Data Preview** (`isMock: true`, zero DB queries per chat turn) derived from the spec's `columns`. **`Export CSV` is disabled while `isMock: true`** so mock preview data can never be exported as financial records. Live queries execute only when the user clicks **`Test with Live Data`** or **`Save & Build Report`** (which saves the template and runs page 1 against live `expense_reports`).
     - **Quick Report Chat Drawer:** Runs a live, read-only, capped preview (`<= 10` rows + summary) immediately and offers **`Save as Template`**, **`Open in AI Builder`**, and client-side **`Export CSV`**.
     - **Live Report Export (`<= 10,000` rows):** Clicking **`Export CSV`** on a live saved report (`/reports/[id]`) exports up to `10,000` rows matching the active filters (not just the current UI page) using a dedicated capped read query and client-side serialization in `src/utils/export.ts`.

### 5. Persistence, Lifecycle, Module Layout & Safety Guardrails

9. **Template Persistence, Read-Only `GET` Semantics & Ephemeral Chat:**
   - Persist only `public.report_templates`: `id`, `user_id`, `name`, `description`, `dataset`, `schema_version`, `spec_json`, `is_pinned`, `last_run_at`, `last_run_row_count`, `created_at`, `updated_at`.
   - Supported template actions: `Create`, `Open`, `Edit with AI`, `Rename`, `Pin/Unpin`, `Duplicate`, and **Hard Delete** (with `ConfirmDialog`).
   - **Strict Read-Only `GET`/SSR vs. Explicit Run Metadata:** `GET` report views, SSR page loads, pagination changes, and ephemeral inline filter overrides remain strictly read-only (zero writes to `report_templates`). `last_run_at` and `last_run_row_count` update only on an explicit live run (`POST /api/report-templates/:id/run` executing the template's saved defaults, or initial live execution upon `Save & Build Report`).
   - Quick Chat and AI Builder conversations are **ephemeral per browser session** (no chat transcript table in Postgres; the API accepts at most the `10` most recent chat turns per request).

10. **Operational Guardrails, AI Bounds, Degraded Mode & Rate Limits:**
    - **Atomic per-user template quota:** Maximum `50` saved templates per user, enforced atomically in Postgres via a `BEFORE INSERT` trigger using `pg_advisory_xact_lock` on `user_id` (raising canonical `P0001` conflict error so concurrent `create`/`duplicate` requests cannot exceed `50`).
    - **Database bounds:** `statement_timeout = 5000ms` inside the report RPC, `pageSize <= 100`, maximum `500` grouped buckets per query, and `<= 10,000` rows for client-side CSV export (`src/utils/export.ts`, matching [ADR-0011](./0011-controller-and-service-structure.md)).
    - **AI Provider Bounds, Degraded Mode & Middleware Rate Limiting:**
      - `@google/genai` is isolated in a non-table platform service (`src/services/ai-reports.service.ts`, zero direct `.from(...)` queries) using server-only credentials (`GEMINI_API_KEY`) and an env-configurable model (default `gemini-2.5-flash` via `GEMINI_MODEL`).
      - Each AI chat request enforces hard execution bounds: maximum `3` `resolve_entities` tool-call rounds and a `15s` request timeout.
      - **Graceful Degradation:** When `GEMINI_API_KEY` is unset or Gemini is unavailable, AI chat endpoints fail fast with a canonical domain error (`AiServiceUnavailableError` in `src/lib/errors.ts`, mapped to HTTP `503` in middleware), while saved templates, manual inline filtering, live report execution, and CSV export remain fully operational.
      - AI chat endpoints are rate-limited strictly in Hono route middleware (`src/app/api/[[...route]]/route.ts`) backed by `distributed_rate_limits` via stacked hourly (`20`/hr) and daily (`100`/day) buckets.

11. **ADR-0011 Layered Module & Tier 1 AST Alignment:**
    - `src/types/report-templates.ts`: canonical `ReportTemplate` entity, `ReportSpec`, dataset registry interfaces, and `as const` domain enums (`REPORT_DATASET`, `REPORT_TIME_WINDOW`, `REPORT_COLUMN_TYPE`, `REPORT_FILTER_CONTROL`, `REPORT_LOCK_AGGREGATE_STATE`, `REPORT_METRIC`, `REPORT_GROUP_BY`, `REPORT_KPI_KEY`, `REPORT_SORT_FIELD`, `REPORT_SORT_DIRECTION`).
    - `src/lib/reports/`: pure stateless server modules holding the Dataset Registry declarations and deterministic sample-data preview generator (outside `src/services/` per ADR-0011 Rules #4 and #25, avoiding `no-mutant-types` violations).
    - `src/dto/report-templates.ts` & `src/dto/reports.ts`: 5-tier `*Request` / `*Output` / `*Resource` / `*Response` contracts adhering strictly to `depth <= 2` (`max-one-sublevel-resource`) and zero raw `Record<string, unknown>`.
    - `src/services/report-templates.service.ts`: strict single-table service owning `public.report_templates` using standard CRUD verbs (`list`, `get`, `create`, `update`, `delete`).
    - `src/services/ai-reports.service.ts`: non-table platform service encapsulating `@google/genai` structured output + bounded tool-call loop.
    - `src/services/transactions.service.ts`: invokes the `SECURITY INVOKER` report aggregation RPC (`run_expense_report_query`).
    - `src/controllers/report-templates.controller.ts` & `src/controllers/ai-reports.controller.ts`: thin namespaced controllers (`<= 350` lines each, avoiding banned verb prefixes such as `build*`) owning inline Zod validation, `resolve_entities` execution, `All Groups` active-membership resolution, API-layer label hydration via `groupsService` + `usersService`, and canonical domain error propagation (`src/lib/errors.ts`).
    - **Tier 1 AST Gate Update (`verifications/tier1/arch/verify-architecture-patterns.mjs`):** Add `isMock` to `ALLOWED_META_KEYS`; all other ADR-0011 rules (`max-one-sublevel-resource`, `single-table-service-ownership`, `no-raw-jsonb-in-resource`, `no-mutant-types`, `no-service-rate-limit`, `max-module-lines`, `no-inline-errors-or-http-in-domain`) remain strictly enforced with zero relaxations.

## Consequences

- **Positive:**
  - **Strong Multi-Tenant Security:** Zero dynamic SQL execution and zero per-user `VIEW`s; `SECURITY INVOKER` RPCs inherit existing Postgres RLS automatically, and `report_templates` is strictly owner-isolated (`user_id = auth.uid()`).
  - **Extensible Without Over-Engineering:** The Dataset Registry starts lean on existing `expense_reports` while allowing future registration of `group_cycle_summaries`, `group_balances`, `group_debts`, `settlements`, or specialized projections with zero frontend table rewrites.
  - **Immune to Rename Drift & FX Drift:** Immutable UUID specs + API-layer hydration survive group/user renames with zero async backfill storms, and per-currency partitioning guarantees exact historical monetary totals.
  - **Predictable Performance & Observability:** Whitelisted query shapes map cleanly to composite indexes, bounded timeouts/limits protect the database, sample-data previews avoid DB hits during chat iteration, and API-layer hydration is ready for caching and future read-replica routing.
  - **Zero Shell Filter Duality:** Sidebar `Active Group` and TopBar anchor `Cycle` govern saved reports consistently alongside Dashboard and Expenses while still supporting multi-month windows.
- **Negative:**
  - **Bounded Expressiveness vs. Ad-Hoc SQL:** Users cannot ask for arbitrary multi-table joins or custom formulas outside the registered dataset capabilities; expanding analytical dimensions requires registering new datasets or allowlisted fields.
  - **No Cross-Session AI Chat History:** Refreshing or closing the browser clears chat conversation turns (only saved `report_templates` persist).
  - **External AI Dependency & Latency:** Chat-driven template generation and Quick Chat depend on Gemini API availability and latency, requiring clear degraded-state error handling and server-side rate limiting.
