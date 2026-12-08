# LedgerSplit Glossary (Ubiquitous Language)

Canonical domain terminology for **LedgerSplit**, shared across architecture docs, code, and tests.

## Core Entities & Concepts

- **Group (Split Group):** An isolated shared-expense ledger (e.g., `Apartment 4B Shared`, `Weekend Cabin Crew`, `Iceland Roadtrip`) with a structural `group_type` (`RESIDENTIAL`, `TRIP`, `RECURRING`), display `category` (`Home`, `Trip`, `Dining`, `Utilities`, `Other`), members, canonical `base_currency`, billing cycle reset day, automation policies, and always-on per-group debt simplification.
- **Member:** A user's membership within a specific Group, carrying a role (`OWNER` / `ADMIN`, `MEMBER`, or `FORMER_MEMBER`) and a default split weight/percentage (`share_percentage` or `share_units`).
- **Former Member (`FORMER_MEMBER`):** A member removed by a Group Owner/Admin while carrying a non-zero balance, or otherwise deactivated from future splits. Excluded from new default splits while retaining settlement capability until their historical balance reaches zero.
- **Group Owner / Admin (`ADMIN`):** A Group member authorized to edit Group Split Rules & Invite settings, toggle automation policies, close/lock or auto-settle billing cycles, remove members, regenerate/revoke invite links, send email invites, and archive, restore, or permanently delete a group.
- **Expense:** A shared financial charge logged in a Group by a single **Payer**, carrying an immutable point-in-time `split_breakdown` in integer minor units (`BIGINT` cents) in the Group's `base_currency`.
- **Payer:** The single Group member who fronted the money for an Expense (`paid_by`).
- **Split Breakdown:** The immutable point-in-time JSON/record allocation on an Expense specifying each participating member's exact owed share in minor units, summing exactly to the Expense's `amount_cents`.
- **Split Method:** One of four allocation modes for Expenses and Group defaults: `EQUAL`, `PERCENTAGE`, `SHARES` (proportional integer/decimal weights), or `EXACT` / `CUSTOM`.
- **Offsetting Adjustment / Reversal:** A new corrective ledger entry (e.g., negative or compensating amount) used to fix a discrepancy on a **Locked** Expense without mutating historical records.
- **Settlement:** A first-class immutable ledger event (`transaction_type: 'SETTLEMENT'`) recording a payment from a debtor (`payer_id`) to a creditor (`recipient_id`) within a single Group (`group_id`). Carries a `status` (`PENDING_CONFIRMATION` or `CONFIRMED`, with `confirmed_by` and `confirmed_at` recorded upon confirmation) and supports both manual full/partial payments ("Log & Link" + `Mark Settled`) and `AUTO_SETTLED` cycle-reset settlements.
- **Settlement Handle:** A user's configured payout destination across 8 supported providers (`VENMO`, `ZELLE`, `CASH_APP`, `PAYPAL`, `WISE`, `REVOLUT`, `BANK_TRANSFER`, `CUSTOM` — displayed as `Venmo`, `Zelle`, `Cash App`, `PayPal`, `Wise`, `Revolut`, `Bank Transfer`, `Custom`) with a handle/account tag, optional display note, and `is_default` flag used to pre-select and deep-link payments when peers settle up.
- **Log & Link:** The manual settlement workflow: displaying the recipient's default (or chosen) `SettlementHandle` and opening a payment deep link where supported, followed by recording a `SETTLEMENT` event (`Mark Settled`).

## Time, Locking & Lifecycle

- **Billing Cycle:** The recurring accounting window for a Group, governed by `cycle_reset_day` (default: `1` / 1st of month). Scopes period spend, category breakdowns, and transaction lists.
- **Cycle Close (Macro Lock) & Auto-Settle:** Closing a Billing Cycle transitions all Expenses in that cycle window to `LOCKED` (`is_locked = TRUE`). When a group's cycle reset policy is set to **Auto-settle**, the cycle reset job automatically closes the cycle and generates `SETTLEMENT` records (`payment_rail = 'AUTO_SETTLED'`) for all open pairwise balances in that cycle.
- **Pairwise Settlement Watermark (Micro Lock):** A timestamp boundary created when member A records a confirmed `SETTLEMENT` (`status = 'CONFIRMED'`) with member B in a Group. Any Expense prior to that timestamp involving that participant pair becomes **Locked** in full (`is_locked = TRUE`).
- **Locked Expense:** An Expense frozen by either a Cycle Close or a Pairwise Settlement Watermark. Cannot be edited or soft-deleted; corrections require an Offsetting Adjustment.
- **Group Policies (Automation & Policies):** Per-group toggles governing member behavior:
  - *Allow any member to add expenses:* When `false`, only Group Owners/Admins can log new expenses.
  - *Require receipt for expenses over $100:* Enforces a receipt attachment before saving an expense when `amount_cents > 10000` (in group base currency).
  - *Send reminders when cycle closes:* Triggers an automated in-app notification 48 hours prior to the monthly cycle cut-off.
- **Archived Group:** A read-only Group (`ARCHIVED` status). No new Expenses or Settlements can be logged. Can be **Restored** back to `ACTIVE` by an Owner/Admin, or permanently **Deleted** once all member balances reach zero net balance (with confirmation).

## Money, Splits & Budgets

- **Minor Units (`amount_cents`):** Integer representation (`BIGINT`) of currency in its smallest unit (e.g., cents for USD: `$182.50` = `18250`). Floating-point types are prohibited.
- **Group Base Currency:** The single ISO-4217 currency code (e.g., `USD`) in which a Group's ledger, expenses, and settlements operate.
- **Display Currency:** A user-level preference (`User.display_currency`) used as the display-only rollup currency for cross-group Dashboard & Expenses totals when `All Groups` is selected.
- **Deterministic Penny-Rounding:** Floor division (`floor(total * weight / total_weight)`) to integer minor units with any residual cent(s) assigned to the Payer (if in the split) or sequentially to participant index `0, 1, ...`.
- **Group Operational Budget:** The monthly spending target configured per Group (e.g., `$4,000.00`).
- **Personal Monthly Share Cap:** An individual user's personal monthly liability threshold (e.g., `$1,600.00`) tracked on the Expenses Ledger.
- **Debt Simplification:** Always-on per-group bipartite graph resolution (`WHO OWES WHOM`) that consolidates multi-person debts within a single `group_id` to minimize the number of settlement transfers without changing any member's net balance.

## Security & Notifications

- **Passkey & Active Sessions:** WebAuthn passkey enrollment (and single-passkey invite registration) paired with Google SSO, current-device session display, and `"Sign Out All Other Devices"` revocation (`scope: "others"`).
- **Reminder Log & Cooldown:** Persisted `ReminderLog` entries (`channel`: `'PUSH' | 'EMAIL' | 'SMS'`) enforcing a strict 24-hour rate limit per `(creditor_id, debtor_id, group_id)` tuple governing manual settlement nudges.

## Architecture & Layer Contracts (ADR-0010)

- **Domain Entity (`src/types/<domain>.ts`):** Unsuffixed canonical TypeScript struct (`Expense`, `Group`, `User`, `Settlement`, `BillingCycle`, etc.) and derived `*Insert`/`*Update` types owned by the domain layer and consumed by the thin `src/types/database.ts` Supabase schema registry. Server-only; never imported by client code.
- **5-Tier Domain Contract (`src/dto/<domain>.ts` + `src/types/<domain>.ts`):** Pure type-only unidirectional boundary contract separating `<Op><Domain>Request` (one request DTO per endpoint, merging path params, `*Request` suffix mandatory), `<Domain>` (Domain Entity in `src/types/`), `<Op><Domain>Output` (service domain result—never references `*Resource`), `<Domain>Resource` (serialized wire item), and `<Op><Domain>Response` (`ApiResponse<*Resource>` envelope—never references `*Output`).
- **Shared Controller (`src/controllers/<domain>.controller.ts`):** In-process boundary and orchestration layer that composes single-table services (and Postgres RPC transactions when ACID/row-locking is required) and maps `*Output` → `*Resource` + `PaginationMeta` → `*Response`, invoked identically by both manual Hono API routes (`src/routes/<domain>.routes.ts`, mounted via a single `src/app/api/[[...route]]/route.ts` catch-all) and SSR pages/layouts (`src/app/**/page.tsx`, `layout.tsx`) with zero HTTP loopback.
- **Domain Service (`src/services/<domain>.service.ts`):** Server-only, single-table module owning Supabase client creation, request-cached session/user resolution, and focused reads/writes for its own table (zero cross-service imports), returning pure `*Output`. Shared pure financial algorithms live in `src/services/engines/`.
- **Report Endpoint & Client-Side Export:** Exportable data APIs use the `/api/<domain>/report` suffix and return capped JSON (`<= 10,000` rows with `meta.truncated`) inside `ApiResponse<T>`; CSV/JSON file formatting, CSV formula-injection neutralization, and browser download happen strictly client-side in `src/utils/export.ts`.
- **Client-Safe Utility Allowlist (`src/utils/`):** Strictly allowlisted pure stateless helpers (`cn`, `cycles`, `design-tokens`, `export`, `formatters`, `money`, `split-preview`, `url-state`) with zero `@/dto/**`, `@/types/**`, or domain math imports. Feature-specific client state/tools live in colocated `use<Name>.ts` hooks.
- **Hard-Blocking Deterministic Layer Gate:** Automated, zero-LLM Tier 1 verification (`verifications/tier1/arch/.dependency-cruiser.mjs`, `verifications/tier1/arch/verify-layer-boundaries.mjs`, and `eslint.config.mjs`) enforced in CI (`continue-on-error: false`) and local `npm run verify:tier1` to prevent layer inversions, Supabase leaks, domain-in-utils smuggling, or dead v1 regressions.
