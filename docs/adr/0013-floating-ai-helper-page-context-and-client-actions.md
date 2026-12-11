# ADR-0013: Floating AI Helper — Page-Context Analysis, Client-Bridged Mutations & Ephemeral Navigation Boundaries

- **Status:** Accepted (Extends [ADR-0011](./0011-controller-and-service-structure.md) and [ADR-0012](./0012-ai-reports-semantic-layer-and-templates.md))
- **Date:** 2026-12-11

## Context

[ADR-0012](./0012-ai-reports-semantic-layer-and-templates.md) introduced Gemini-powered analytical reporting on `/reports` (`Quick Report Chat` and `AI Report Builder`). Users also need lightweight, in-context assistance across the primary operational workspace pages (`/dashboard`, `/expenses`, `/split-groups`, and `/settings`): a floating AI chatbox (**LedgerSplit Helper**; visual/UX references in `.stitch/ledgersplit_floating_helper_page_explanation_standalone/` and `.stitch/ledgersplit_floating_helper_trigger_page_action_standalone/`) that can:

1. **Explain the current page and analyze its live state** (answering *"What is this page for?"* and giving concise verdicts over what is currently visible on screen).
2. **Bridge natural-language intent to existing client-facing mutation APIs** (e.g., preparing a structured `Create Split Group` request on `/split-groups` and letting the user review, refine in chat, and confirm execution directly from an Action Preview Card).
3. **Enforce strict workspace boundaries:** Never generate analytical reports (redirecting report requests to `/reports`), never execute off-page mutations (e.g., asking to create an expense while on `/split-groups` redirects to `/expenses`), and never persist chat memory across page refreshes or navigation.

Designing a mutation-capable floating assistant inside LedgerSplit's multi-tenant, [ADR-0011](./0011-controller-and-service-structure.md)-governed architecture surfaces five core tensions:

1. **Server-Side AI Mutations vs. Client-Bridged Execution:** Letting the AI backend execute database writes directly duplicates authorization/idempotency plumbing, blurs audit attribution, and risks unconfirmed side effects. Conversely, letting an LLM emit arbitrary HTTP URLs, methods, or unvalidated JSON blobs for the client to `fetch` opens SSRF/CSRF-like internal endpoint abuse and fragile schema mismatches.
2. **Live Page Analysis vs. Unbounded DOM Scraping & Heavy Re-Queries:** Answering *"What does this page show?"* requires awareness of the user's current view (`Active Group`, `Cycle`, visible KPIs, lock/archive status, active filters), yet scraping arbitrary DOM text is brittle and leaks unintended UI noise, while re-querying every domain table server-side on every chat turn adds unnecessary database load and misses local client filter state.
3. **Destructive Blast Radius vs. Convenience:** Allowing a floating chatbox to trigger irreversible danger-zone endpoints (`DELETE /api/account`, hard-deleting groups/expenses, revoking sessions) introduces unacceptable accidental data-loss risk.
4. **Stale Context & Double-Submission Hazards:** If a user prepares an Action Preview Card for Group A and then switches the global Sidebar `Active Group` to Group B (or clicks Confirm twice), an unguarded card could mutate the wrong group or duplicate ledger entries.
5. **Surface Overlap & Quota Contention with ADR-0012:** `/reports` already renders dedicated AI reporting entry points (`Quick Report Chat` and `AI Report Builder`), and lightweight helper Q&A has a different usage cadence than report generation.

## Decision

We introduce the **Floating AI Helper (`LedgerSplit Helper`)** as a **page-scoped, client-bridged AI assistant** extending [ADR-0012](./0012-ai-reports-semantic-layer-and-templates.md)'s Gemini platform pattern under the following architectural decisions:

### 1. Client-Bridged Execution Model (Zero Server-Side Mutations in AI Backend)

1. **AI Backend Prepares & Validates; Client Executes Existing `/api/*` Endpoints:**
   - The helper endpoint (`POST /api/ai-helper/chat`) is **strictly read-only** with respect to operational domain tables. It NEVER creates, updates, or deletes ledger, group, settlement, or settings records.
   - When the user asks to perform an action allowlisted for the current page, Gemini produces a structured **`ActionProposal`** referencing a canonical `actionType` and typed input fields.
   - The server looks up `actionType` in a static **Page & Action Registry** (`src/lib/ai-helper/`), verifies that `actionType` is allowlisted for the caller's `currentPage`, validates the payload against the **exact same Zod/DTO contract** used by the target `/api/*` endpoint, and derives the target `method` and `endpoint` strictly from the registry (never from raw LLM output).
   - The client renders an **Action Preview Card** (`Ready` badge, human-readable summary fields, `Confirm` button, `Edit Details`, `Cancel`).
   - Clicking **Confirm** dispatches a standard client-side `fetch` directly to the existing `/api/*` endpoint using the user's normal authenticated session (preserving all existing controller validation, Postgres RLS, policy checks, and ledger invariants), transitions the card to `Executing` → `Completed` (or `Failed` with inline error + `Retry` / `Revise in Chat`), and triggers `router.refresh()` so the underlying page immediately reflects the mutation.

2. **In-Chat `Edit Details` Refinement (Decoupled from Native Modals):**
   - Clicking **`Edit Details`** on an Action Preview Card keeps refinement strictly inside the helper chat thread/card (e.g., focusing the composer to adjust fields in the next turn or editing the draft card state) rather than wiring the Floating Helper into every page's native modal internals.

### 2. Strict Page-Scoped Action Allowlist, Redirect Rules & Danger-Zone Exclusion

3. **Workspace Surface & `/reports` Separation:**
   - The Floating Helper launcher (`Ask Helper`) renders only inside authenticated operational `(app)` pages: `/dashboard`, `/expenses`, `/split-groups`, and `/settings`.
   - It is **hidden** on `/reports` and `/reports/[id]` (which own dedicated ADR-0012 AI reporting surfaces, avoiding competing AI launchers) and on public/unauthenticated routes (`/`, `/login`, `/join/[slug]`).

4. **Per-Page Allowlist & Excluded Danger-Zone Actions:**
   - Each supported page declares an explicit allowlist of safe create/update/operational `actionType`s in the server-side Page & Action Registry:
     - **`/dashboard`:** Record settlement (`POST /api/settlements`), confirm settlement (`POST /api/settlements/:id/confirm`), send settlement reminder (`POST /api/reminders`).
     - **`/expenses`:** Create expense (`POST /api/expenses`), edit unlocked expense (`PATCH /api/expenses/:id`), add offsetting adjustment (`POST /api/expenses/:id/adjustments`).
     - **`/split-groups`:** Create split group (`POST /api/groups`), update group settings/rules (`PATCH /api/groups/:id`, `PATCH /api/groups/:id/settings`), invite member (`POST /api/group-invites`), close billing cycle (`POST /api/billing-cycles/close`).
     - **`/settings`:** Update user profile/preferences (`PATCH /api/settings/user`), add/update settlement handle (`POST /api/settings/handles`, `PATCH /api/settings/handles/:id`, `POST /api/settings/handles/:id/default`).
   - **Excluded High-Risk / Irreversible Actions:** Destructive or security-critical endpoints—including `DELETE /api/account`, hard-deleting groups (`DELETE /api/groups/:id`), deleting expenses (`DELETE /api/expenses/:id`), removing members (`DELETE /api/group-members/:userId`), and revoking sessions (`POST /api/settings/sessions/revoke*`)—are **never** registered in the helper's action registry. When requested, the helper explains the restriction and directs the user to the native UI danger zone.

5. **Off-Page Action & Report Redirect Cards (No Silent Auto-Navigation):**
   - **No Report Generation:** The Floating Helper never generates analytical reports, tables, or `ReportSpec`s. Any report or cross-cycle analytical request returns a **`RedirectProposal`** card pointing to `/reports` (carrying the active `group` and `cycle` query parameters).
   - **Page-Scoped Mutation Boundary:** If a user requests a mutation that belongs to a different page (e.g., asking *"Add $45 dinner to Tokyo Trip"* while on `/split-groups`), the helper refuses to execute it in place and returns a **`RedirectProposal`** card with an explicit navigation button (e.g., `Go to Expenses →`) carrying the active `group`/`cycle` query parameters.
   - Footer quick-action chips remain scoped to the current page's capabilities so they reinforce the page boundary.
   - Navigation is always user-initiated via the Redirect Card button (never silent auto-redirect) so users are not unexpectedly pulled away while reading, especially because navigating clears the ephemeral chat.

### 3. Hybrid Page Context Grounding & Role/State Pre-Checks

6. **Hybrid Page Registry + Bounded Typed Client Snapshot + `resolve_entities`:**
   - **Static Page Metadata (Server-Side):** Each page's purpose, capabilities list, allowlisted actions, and redirect targets live in the server-side Page Registry (`src/lib/ai-helper/`).
   - **Bounded Live Page Snapshot (Client-Side):** On each chat turn, the client sends a small, strictly typed, Zod-validated `pageSnapshot` for the active page containing only structured summary signals—`pageId`, `activeGroupId`, `activeGroupStatus`, `currentUserRole`, `cycleSlug`, visible KPI totals/counts (in integer minor units + currency), lock status, and active filter summary. Raw DOM scraping or unbounded row lists are strictly prohibited.
   - **On-Demand Entity Resolution:** Just as in [ADR-0012](./0012-ai-reports-semantic-layer-and-templates.md), the helper never dumps unbounded group or co-member lists into the Gemini prompt; it reuses the RLS-scoped `resolve_entities` Gemini tool (`LIMIT 10`, max `3` rounds per turn) to resolve natural-language names (groups, members, categories) into immutable UUIDs/emails before constructing an `ActionProposal`.

7. **Proactive Role & Domain-State Pre-Checks:**
   - Using `currentUserRole`, `activeGroupStatus`, and page snapshot metadata, the helper proactively steers or declines invalid actions before proposing them (e.g., informing a non-`ADMIN` member that only Group Owners/Admins can close a billing cycle, rejecting new expenses on an `ARCHIVED` group, or suggesting an `ExpenseAdjustment` when the user asks to edit a `LOCKED` expense).
   - The target `/api/*` endpoint and Postgres RLS remain the authoritative enforcement layer when the user confirms execution.

### 4. Ephemeral Lifecycle, Single-Use Cards & Context-Change Reset

8. **Zero Persistence & Strict Context-Change Reset:**
   - Floating Helper conversations are **strictly ephemeral in client React state** (zero Postgres transcript tables, zero `localStorage`/`sessionStorage` persistence).
   - Refreshing the page, changing the route (`pathname`), or changing the global Sidebar `Active Group` or TopBar `Cycle` **immediately clears the ephemeral chat thread** (preventing a `Ready` Action Preview Card prepared for Group A / Cycle X from being confirmed after switching to Group B / Cycle Y).
   - Each request accepts at most the `10` most recent chat turns.

9. **Single-Use Action Card State Machine:**
   - Every Action Preview Card transitions deterministically: `READY` → `EXECUTING` (Confirm/Edit/Cancel disabled) → `COMPLETED` (buttons permanently replaced by a success confirmation + optional link; double-submit impossible) or `FAILED` (inline API error message + `Retry` or `Revise in Chat` without losing the thread), or `CANCELLED` (dismissed by user).

### 5. Operational Guardrails, Independent Rate-Limit Budget & ADR-0011 Module Alignment

10. **Independent AI Rate-Limit Budget & Graceful Degradation:**
    - Reuses `@google/genai` (server-only `GEMINI_API_KEY`, env-configurable `GEMINI_MODEL` defaulting to `gemini-2.5-flash`), bounded to max `10` turns per request, max `3` `resolve_entities` tool rounds, and a `15s` request timeout.
    - **Separate Rate-Limit Budget:** `POST /api/ai-helper/chat` enforces its **own** stacked Hono middleware rate-limit bucket (`distributed_rate_limits`) at **`40`/hour and `200`/day** per user—completely independent from ADR-0012's AI Reports bucket (`20`/hr, `100`/day)—so frequent lightweight page Q&A never starves report generation and vice versa.
    - **Graceful Degradation:** When `GEMINI_API_KEY` is unset or Gemini is unavailable, `POST /api/ai-helper/chat` fails fast with `AiServiceUnavailableError` (`503` in middleware); the helper displays a clean unavailable state while all native workspace pages and mutations remain fully operational.

11. **ADR-0011 Layered Module & Tier 1 AST Compliance:**
    - `src/types/ai-helper.ts`: canonical `as const` enums (`HELPER_PAGE_ID`, `HELPER_ACTION_TYPE`, `HELPER_RESPONSE_KIND`, `HELPER_CARD_STATUS`, `HELPER_HTTP_METHOD`) and domain types.
    - `src/lib/ai-helper/`: pure stateless server modules holding the Page & Action Registry, per-action Zod payload schemas, and redirect routing rules (outside `src/services/` per ADR-0011 Rules #4 and #25).
    - `src/dto/ai-helper.ts`: 5-tier `*Request` / `*Output` / `*Resource` / `*Response` contracts adhering strictly to `depth <= 2` (`max-one-sublevel-resource`) and zero raw `Record<string, unknown>`. Specifically, `HelperActionProposalResource` carries flat scalar descriptors (`actionType`, `title`, `targetMethod`, `targetEndpoint`, `confirmLabel`, server-validated `payloadJson: string`) alongside a flat depth-1 `previewFields: HelperPreviewFieldResource[]` (`{ label, value }`) array, while `HelperRedirectProposalResource` carries flat `{ targetPageId, targetPath, label, reason }` scalars.
    - `src/services/ai-helper.service.ts`: non-table platform service encapsulating `@google/genai` structured output + bounded tool-call loop (zero direct `.from(...)` queries).
    - `src/controllers/ai-helper.controller.ts`: thin namespaced controller (`<= 350` lines) owning inline Zod validation of the request + `pageSnapshot`, `resolve_entities` execution via `groupsService` / `groupMembersService` / `usersService`, registry allowlist + target-schema validation of any proposed action, and canonical domain error propagation (`src/lib/errors.ts`).
    - All existing ADR-0011 Tier 1 AST gates (`max-one-sublevel-resource`, `single-table-service-ownership`, `no-raw-jsonb-in-resource`, `no-mutant-types`, `no-service-rate-limit`, `max-module-lines`, `no-inline-errors-or-http-in-domain`) remain strictly enforced with zero relaxations.

## Consequences

- **Positive:**
  - **Zero Bypass of Existing Auth, RLS, or Ledger Invariants:** Because the helper only prepares registry-allowlisted, schema-validated payloads and the client executes existing `/api/*` endpoints upon explicit confirmation, every mutation inherits the exact same authorization, validation, audit logging, and Postgres ACID guarantees as manual UI actions.
  - **Clean Separation from AI Reports:** Hiding the floating launcher on `/reports*`, redirecting analytical requests to `/reports`, and assigning an independent `40/hr` / `200/day` rate-limit bucket prevent UI clutter and quota contention with ADR-0012.
  - **Low Coupling & Zero Persistence Overhead:** Keeping `Edit Details` inside the chat thread/card avoids coupling the floating widget to every page's modal state, and ephemeral in-memory state eliminates transcript storage, privacy retention overhead, and cross-context stale mutations.
  - **Grounded Page Verdicts Without Fragile Scraping:** Bounded typed page snapshots give Gemini accurate awareness of active KPIs, filters, roles, and group lock/archive states without brittle DOM parsing or redundant server re-queries.
- **Negative:**
  - **No Cross-Page Multi-Step Workflows in One Thread:** Requests spanning multiple pages (e.g., creating a group on `/split-groups` and immediately logging an expense) require following a Redirect Card to `/expenses`, which clears the prior chat thread.
  - **Registry Maintenance per New Mutation:** Exposing a newly added application mutation to the Floating Helper requires explicitly registering its `actionType`, target endpoint, and Zod schema in `src/lib/ai-helper/`.
  - **External AI Latency & Availability Dependency:** Page explanations and action preparation rely on Gemini API availability and latency, mitigated by `15s` timeouts and `503` graceful degradation while native UI controls remain unaffected.
