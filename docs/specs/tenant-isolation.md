# Protected Behavioral Specification: Multi-Group & Multi-User Tenant Isolation

- **Status:** Protected Specification (CODEOWNERS: `@ledgersplit/product-spec-owners`, `@ledgersplit/qa-verification-owners`, `@ledgersplit/appsec-owners`)
- **Domain & API Sources:** `docs/domain-model.md`, `docs/architecture/api-routes.md`, `scripts/test-rls.mjs`
- **Verification Aspects:** `security`, `database`, `backend-api`, `architecture`
- **Purpose:** Authoritative security isolation contract governing PostgreSQL Row-Level Security (RLS), API authorization, credential boundaries, error redaction, and invite token verification.

---

## ISO-1: PostgreSQL RLS Group-Membership Boundaries

- Every multi-user table (`groups`, `group_members`, `group_invites`, `expenses`, `expense_revisions`, `settlements`, `billing_cycles`, `reminder_logs`, `settlement_handles`, `notifications`, `users`) MUST have PostgreSQL Row-Level Security (`ENABLE ROW LEVEL SECURITY`) active in Supabase migrations.
- An authenticated user (`auth.uid()`) MUST ONLY be able to read or mutate rows belonging to groups where they hold an active membership (or `FORMER_MEMBER` strictly for reading historical records and recording settlements to clear remaining debt), or rows owned directly by `auth.uid()` (profile, settlement handles, notifications).
- An authenticated outsider (not a member of `group_id`) MUST receive zero rows on `SELECT` and be denied on `INSERT`/`UPDATE`/`DELETE` across every group-scoped table.
- Role-restricted mutations (editing split rules, closing billing cycles, archiving/restoring/deleting groups, regenerating invite links, removing members, editing another member's expense, or adding expenses when `allow_any_member_add_expense == false`) MUST be denied for non-`ADMIN` members at both the API handler layer and Postgres RLS layer.
- Verified against live Supabase PostgreSQL via `npm run test:rls` (`scripts/test-rls.mjs`) using three isolated test principals (`admin`, `member`, `outsider`).

---

## ISO-2: Cross-Group IDOR Prevention

- Every group-scoped API route under `/api/groups/[groupId]/**` and resource-scoped route (`/api/receipts`, `/api/settings/settlement-handles/[handleId]`, `/api/expenses/export`) MUST verify that the authenticated session user is authorized for the target `groupId` / `expenseId` / `settlementId` / `handleId` before reading or mutating state.
- Supplying a valid UUID belonging to Group B while authenticated as a member of Group A MUST return `403 Forbidden` or `404 Not Found` and MUST never leak Group B entity fields, member names, amounts, or receipt URLs.
- All unauthenticated requests to protected API routes (excluding `/api/health`, `/api/ready`, and authenticated cron/dev gates with their own secret/env guards) MUST return `401 Unauthorized`.

---

## ISO-3: Service-Role Key Isolation

- `SUPABASE_SERVICE_ROLE_KEY` and any admin/service-role Supabase client factory (e.g., `src/lib/supabase/admin.ts` or equivalent server-only client) MUST NEVER be imported, bundled, or referenced in any Client Component (`"use client"`), `src/components/**`, or `NEXT_PUBLIC_*` environment variable.
- Server-side Route Handlers MUST default to the cookie-bound user Supabase client (enforcing RLS as `auth.uid()`). Any narrow server-only use of the service-role client (such as `/api/cron/cycle-reset`, invite acceptance, or account deletion) MUST explicitly verify caller authorization or cron secret prior to executing privileged queries and MUST be flagged for AppSec review.
- Enforced deterministically by `dependency-cruiser` architecture rules and Semgrep SAST taint/import rules.

---

## ISO-4: Audit Trail & Error Redaction

- State-mutating group operations (expense edits, split-rule changes, settlements, archive/restore) MUST produce verifiable audit records (`ExpenseRevision` / group audit log accessible via `GET /api/groups/{groupId}/audit-log`) and MUST NOT silently overwrite historical records.
- All `4xx` and `5xx` HTTP API responses MUST return structured, sanitized error payloads. Responses MUST NEVER leak stack traces (`at Object.`, `node_modules/`), raw PostgreSQL / PostgREST error internals (`syntax error at or near`, `violates row-level security policy`, `pg_catalog`), server filesystem paths, or secret/JWT material.
- Untrusted user inputs (query params, path params, request bodies, search strings) MUST never reach raw SQL execution or unsanitized HTML sinks (`dangerouslySetInnerHTML`) without parameterized binding or approved sanitization.

---

## ISO-5: Invite Token 14-Day Signing & Expiry

- Shareable group invite links (`/join/[slug]?token=...`) and `GroupInvite` email invitations MUST use cryptographically signed tokens bound to `Group.id`, `Group.invite_token`, and `Group.invite_token_version` with a strict **14-day expiry** (`expires_at`).
- Raw `Group.invite_token` UUID hex values stored in the database MUST NEVER be accepted directly as unsigned URL tokens.
- Regenerating a group's invite link (`POST /api/groups/{groupId}/invite/regenerate`) MUST increment `invite_token_version` / rotate `invite_token`, immediately invalidating all previously issued shareable tokens.
- Expired, revoked, tampered, or slug-mismatched invite tokens MUST be rejected cleanly without revealing internal group membership lists or balances.
