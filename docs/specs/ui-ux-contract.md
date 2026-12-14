# Protected Behavioral Specification: UI & UX Contract

- **Status:** Protected Specification (CODEOWNERS: `@ledgersplit/product-spec-owners`, `@ledgersplit/qa-verification-owners`)
- **Design Source:** `docs/ui-contract.md` and `.stitch/ledgersplit/DESIGN.md`
- **Verification Aspects:** `ui-ux`, `architecture`
- **Purpose:** Authoritative behavioral and accessibility contract for Tier 1 Playwright/axe-core/static audits, Tier 2 multimodal visual geometry audits, and Tier 3 exploratory browser evaluations.

---

## UI-SPEC-1: WCAG 2.0 / 2.1 / 2.2 Level A & AA Accessibility on Interactive States

- All primary application routes (`/dashboard`, `/expenses`, `/split-groups`, `/settings`, `/login`, `/join/[slug]`) AND all dynamically opened interactive overlays MUST pass WCAG 2.0, 2.1, and 2.2 Level A & AA checks (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22a`, `wcag22aa`) with zero `serious` or `critical` violations.
- Automated accessibility scans MUST inspect post-interaction DOM states—not merely initial page load—including:
  - Open `AddEditExpenseModal` (including receipt-required and validation error alert states).
  - Open `RecordSettlementModal` and `ConfirmDialog` (Archive Group, Delete Group, Remove Member).
  - Open TopBar `Notifications` popover, `User Account` menu, and mobile off-canvas navigation `Drawer`.
  - Split Groups `Members & Balances` and `Split Rules & Invite` tabs.
- All `(app)` views and modals MUST consume shared UI primitives from `src/components/ui/` (`Button`, `Input`, `SearchInput`, `Select`, `Dropdown`, `Dialog`, `ConfirmDialog`, `Switch`, `SegmentedControl`, `Card`, `Badge`, `Table`, `ProgressBar`, `AlertBanner`, `Toast`) rather than hand-rolled raw `<button>`, `<input>`, `<select>`, or `<dialog>` elements.

---

## UI-SPEC-2: Mobile Viewport Geometry (375×812 & 390×844)

- Across both `375×812` (iPhone SE/mini baseline) and `390×844` (standard mobile baseline) viewports:
  1. **Zero horizontal page overflow:** `document.documentElement.scrollWidth <= window.innerWidth` on every primary route and interactive modal state. All wide tables MUST be enclosed in `overflow-x-auto` scroll containers.
  2. **Zero sticky-bar CTA overlap:** Inside modals, drawers, and mobile views with sticky headers or footers (such as `AddEditExpenseModal` and `RecordSettlementModal`), primary submit CTAs and active form inputs MUST remain fully visible and clickable with zero bounding-box occlusion by sticky summary bars or footers (`ctaBox.y + ctaBox.height <= stickyFooterBox.y` when stacked, or unobscured hit-testing).
  3. **Zero clipped button/badge labels:** No visible button label, badge pill, or form label may truncate or overflow its container bounds in a way that hides action meaning.
  4. **Responsive shell:** Below `1024px`, the fixed desktop sidebar (`248px`) converts to an off-canvas `Drawer`, TopBar `+ Add Expense` and cycle picker remain reachable, and multi-column grids collapse cleanly to `1` column.

---

## UI-SPEC-3: Deterministic DOM Identifiers for Accessibility

- All form controls, `<label htmlFor>`, `aria-labelledby`, `aria-describedby`, and `aria-controls` bindings MUST use deterministic, collision-free DOM IDs verified by `node verifications/tier1/a11y/audit-a11y-dom-ids.mjs --fail-on-violation`.
- Duplicate IDs or unstable runtime-random IDs that break SSR hydration or assistive-technology label associations are forbidden.

---

## UI-SPEC-4: Design-Token Discipline & Zero Arbitrary Tailwind Classes

- All styling MUST adhere to the canonical design tokens in `.stitch/ledgersplit/DESIGN.md` and `src/app/globals.css` (`#f9f9fb` canvas, `#ffffff` cards/shell, `#f3f3f5` inset sub-cards/inputs, `#0066cc` primary accent, `#1a1c1d` / `#414753` / `#727784` ink, `Inter` typography).
- Ad-hoc arbitrary Tailwind utility values (e.g., `text-[#...]`, `p-[13px]`, `rounded-[14px]` outside approved tokens) are forbidden and enforced deterministically by `node verifications/tier1/a11y/audit-arbitrary-classes.mjs --fail-on-match`.

---

## UI-SPEC-5: Minor-Unit Currency Formatting & `tabular-nums`

- Every monetary figure, balance, KPI total, percentage, and share count displayed in the UI MUST be formatted from integer `BIGINT` minor units via the single shared currency formatter and styled with `tabular-nums` (`font-variant-numeric: tabular-nums`) so numeric columns align vertically.
- Client-side live `SPLIT DISTRIBUTION` previews (`Equal`, `Percentage`, `Exact`, `Shares`) MUST compute integer cents identically to the server conservation rule (`docs/specs/ledger-invariants.md`, INV-2) so displayed shares sum to the exact entered amount with zero penny discrepancy.
- Payment rails (`Venmo`, `Zelle`, `Cash App`, `PayPal`, `Wise`, `Revolut`, `Bank Transfer`, `Custom`) are manual "Log & Link" records; UI copy MUST never imply that LedgerSplit transfers real funds.
