# Protected Behavioral Specification: Ledger Financial Invariants

- **Status:** Protected Specification (CODEOWNERS: `@ledgersplit/product-spec-owners`, `@ledgersplit/qa-verification-owners`)
- **Domain Source:** `docs/domain-model.md`
- **Verification Aspects:** `business-logic`, `database`, `backend-api`
- **Purpose:** Authoritative behavioral oracle for spec-conditioned property-based tests, mutation testing, API contract checks, and Tier 3 DB parity verification. Tests derived from this file must be authored against these invariants rather than implementation source code.

---

## INV-1: Integer Minor Units Only

- Every persisted, transmitted, and computed monetary quantity (`Expense.amount_cents`, `split_breakdown[].share_cents`, `Settlement.amount_cents`, `Group.operational_budget_cents`, `User.personal_share_cap_cents`, and all net balances) MUST be represented as an integer in minor units (`BIGINT` in PostgreSQL; safe integer in TypeScript).
- Floating-point arithmetic (`number` division without integer flooring, decimal dollar accumulation, or float rounding drift) is forbidden for balances, split allocations, and settlement math.
- All per-group ledger operations MUST operate strictly in `Group.base_currency` (`Expense.currency == Group.base_currency`). Cross-currency rollup for the `All Groups` view converts to `User.display_currency` at display time only and MUST never mutate persisted group ledgers.

---

## INV-2: Zero Penny-Bleed Split Conservation

- For every `Expense` across all supported `split_method` modes (`EQUAL`, `PERCENTAGE`, `EXACT`, `SHARES`):
  $$\sum_{i} \text{split\_breakdown}[i].\text{share\_cents} = \text{amount\_cents}$$
- Every `share_cents` entry MUST be an integer `>= 0`, and `amount_cents` MUST be an integer `> 0`.
- For `EQUAL`, `PERCENTAGE`, and `SHARES` splits with non-zero division remainders:
  1. Compute each participant's base share by flooring to integer cents: `floor(amount_cents * weight_i / total_weight)`.
  2. Compute residual cents: `remainder = amount_cents - sum(base_shares)`.
  3. Assign residual cent(s) deterministically to `paid_by` (if `paid_by` participates in the split), or sequentially starting from participant index `0` otherwise.
- Point-in-time snapshot integrity: once written, `Expense.split_breakdown` is an immutable point-in-time record of the split; subsequent edits to `Group.default_split_mode`, member `share_percentage` / `share_units`, or member onboarding MUST never retroactively mutate existing `Expense.split_breakdown` rows.

---

## INV-3: Debt Simplification Net-Balance Conservation & Acyclicity

- Debt simplification is always-on per group and MUST operate strictly within a single `group_id`. Cross-group netting is forbidden.
- For any group $G$, let $B(u)$ be member $u$'s net balance in `Group.base_currency`, computed exclusively from non-deleted `Expense` rows (`deleted_at IS NULL`) and confirmed `Settlement` rows (`status = 'CONFIRMED'`).
- **Zero-sum group conservation:**
  $$\sum_{u \in G} B(u) = 0$$
- **Transfer-set balance preservation:** Given the simplified pairwise transfer list $T = \{(d_k \to c_k, a_k)\}$ produced by debt simplification:
  - Every transfer amount $a_k$ is a strictly positive integer (`a_k > 0`).
  - For every member $u \in G$, net inflow minus net outflow across $T$ equals $B(u)$ exactly:
    $$\sum_{(d \to u, a) \in T} a - \sum_{(u \to c, a) \in T} a = B(u)$$
  - **Acyclicity & minimality:** No member appears as both a debtor and a creditor in $T$ (no cycles, no self-transfers $d_k = c_k$, and at most $|G| - 1$ transfers).

---

## INV-4: Hybrid Expense Locking & Terminal Immutability

- An `Expense` transitions from unlocked (`is_locked = FALSE`) to locked (`is_locked = TRUE`) when **either** condition holds:
  1. Its `BillingCycle` transitions to `status = 'CLOSED'`, **OR**
  2. Any confirmed `Settlement` (`status = 'CONFIRMED'`) exists in the same `group_id` with `settled_at >= expense.expense_date` between any pair of participants involved in that Expense (`paid_by` and any member in `split_breakdown`).
- **Whole-expense terminal immutability:** Once locked, the entire `Expense` is terminally immutable. Neither `PATCH /api/groups/{groupId}/expenses/{expenseId}` nor `DELETE /api/groups/{groupId}/expenses/{expenseId}` may modify or soft-delete it (must reject with a `4xx` client error).
- Corrections to locked expenses MUST be recorded as a new `Expense` with `adjustment_for_expense_id` referencing the locked expense (Offsetting Adjustment).
- Editing an unlocked expense MUST append an `ExpenseRevision` recording `updated_by`, `old_snapshot`, and `new_snapshot`.
- Write-time policy gates:
  - When `Group.allow_any_member_add_expense == false`, non-Admin members MUST be rejected with `403 Forbidden`.
  - When `Group.require_receipt_over_100 == true` and `amount_cents > 10000`, saving without a `receipt_url` MUST be rejected with `400 Bad Request`.

---

## INV-5: Settlement Confirmation & Pending Isolation

- Every `Settlement` MUST have `amount_cents > 0`, `payer_id != recipient_id`, and both participants associated with the same `group_id`.
- `Settlement.status` MUST be either `'PENDING_CONFIRMATION'` or `'CONFIRMED'`:
  - Settlements logged by a creditor or group `ADMIN` default to `'CONFIRMED'` with `confirmed_by` and `confirmed_at` populated.
  - Settlements logged by a debtor awaiting creditor/admin verification enter `'PENDING_CONFIRMATION'`.
- **Pending isolation:** A `'PENDING_CONFIRMATION'` settlement MUST NOT reduce computed ledger balances, MUST NOT alter simplified `WHO OWES WHOM` debts, and MUST NOT advance the expense locking watermark (INV-4) until it transitions to `'CONFIRMED'`.
- Once `'CONFIRMED'`, a settlement is an immutable ledger event.

---

## INV-6: Idempotency & Replay Safety

- Repeating a state-mutating expense, settlement, or cycle-close request with the same idempotency key (or re-running the `/api/cron/cycle-reset` job for an already-closed cycle period) MUST NOT create duplicate `Expense`, `Settlement`, or `BillingCycle` records or double-apply balance deltas.
- Settlement reminder dispatches MUST enforce the 24-hour cooldown rate limit: at most 1 manual reminder per `(creditor_id, debtor_id, group_id)` within any rolling 24-hour window (subsequent attempts return `429 Too Many Requests`).

---

## INV-7: Group Departure, Archive, and Delete Conservation Guards

- **Self-leave guard:** An `ACTIVE` member MUST be blocked from leaving a group (`POST /api/groups/{groupId}/leave`) if their `net_balance_cents != 0` in that group.
- **Account deletion guard:** `DELETE /api/account` MUST be blocked if the user has `net_balance_cents != 0` in any group.
- **Admin removal with open balance:** Removing a member who has `net_balance_cents != 0` transitions them to `status = 'FORMER_MEMBER'` (never hard-deleting their ledger history). Former members are excluded from future default splits but retain permission to record settlements to clear remaining balances.
- **Archived group immutability:** While `Group.status == 'ARCHIVED'`, no new `Expense`, `Settlement`, or split-rule mutations are permitted until an `ADMIN` executes `POST /api/groups/{groupId}/restore`.
- **Permanent delete guard:** Permanent deletion (`DELETE /api/groups/{groupId}`) is permitted only for an `ARCHIVED` group where **every** member has `net_balance_cents == 0`; any non-zero unsettled balance MUST block deletion.
- **Ratio-update pause:** When a new member joins a group in `PERCENTAGE` or `CUSTOM` mode, the group transitions to `NEEDS_RATIO_UPDATE` with the new member initialized at `0%` until an `ADMIN` saves an active-member allocation summing to `100.00%`.
