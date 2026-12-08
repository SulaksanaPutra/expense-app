# API Routes Reference

Deterministically generated from `src/app/api/[[...route]]/route.ts` via `npm run docs:api`.

- **OpenAPI Spec:** [`docs/architecture/openapi.json`](./openapi.json)
- **Total Endpoints:** 59 operations across 41 paths

| Path | Method | Tag | Path Params | Status Codes | Summary | Source |
| --- | --- | --- | --- | --- | --- | --- |
| `/api/account` | `DELETE` | `account` | - | 200, 400, 401, 403, 404, 500 | DELETE /api/account | `src/app/api/[[...route]]/route.ts` |
| `/api/audit-logs` | `GET` | `audit-logs` | - | 200, 400, 401, 403, 404, 500 | GET /api/audit-logs | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/magic-link` | `POST` | `auth` | - | 200, 400, 401, 403, 404, 500 | POST /api/auth/magic-link | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/oauth/google` | `POST` | `auth` | - | 200, 400, 401, 403, 404, 500 | POST /api/auth/oauth/google | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/passkey` | `GET` | `auth` | - | 501 | GET /api/auth/passkey | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/passkey` | `POST` | `auth` | - | 501 | POST /api/auth/passkey | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/passkey/{action}` | `POST` | `auth` | `action` | 201, 400, 401, 403, 404, 500 | POST /api/auth/passkey/{action} | `src/app/api/[[...route]]/route.ts` |
| `/api/billing-cycles/close` | `POST` | `billing-cycles` | - | 201, 400, 401, 403, 404, 500 | POST /api/billing-cycles/close | `src/app/api/[[...route]]/route.ts` |
| `/api/cron/cycle-reset` | `POST` | `cron` | - | 200, 400, 401, 403, 404, 500 | POST /api/cron/cycle-reset | `src/app/api/[[...route]]/route.ts` |
| `/api/dashboard` | `GET` | `dashboard` | - | 200, 400, 401, 403, 404, 500 | GET /api/dashboard | `src/app/api/[[...route]]/route.ts` |
| `/api/dev/demo-login` | `GET` | `dev` | - | 200, 400, 401, 403, 404, 500 | GET /api/dev/demo-login | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses` | `GET` | `expenses` | - | 200, 400, 401, 403, 404, 500 | GET /api/expenses | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses` | `POST` | `expenses` | - | 201, 400, 401, 403, 404, 500 | POST /api/expenses | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/report` | `GET` | `expenses` | - | 200, 400, 401, 403, 404, 500 | GET /api/expenses/report | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}` | `PATCH` | `expenses` | `expenseId` | 200, 400, 401, 403, 404, 500 | PATCH /api/expenses/{expenseId} | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}` | `DELETE` | `expenses` | `expenseId` | 200, 400, 401, 403, 404, 500 | DELETE /api/expenses/{expenseId} | `src/app/api/[[...route]]/route.ts` |
| `/api/fx` | `GET` | `fx` | - | 200, 400, 401, 403, 404, 500 | GET /api/fx | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites` | `POST` | `group-invites` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-invites | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites/join` | `POST` | `group-invites` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-invites/join | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites/regenerate` | `POST` | `group-invites` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-invites/regenerate | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/guests` | `POST` | `group-members` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-members/guests | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/guests/claim` | `POST` | `group-members` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-members/guests/claim | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/{userId}` | `PATCH` | `group-members` | `userId` | 200, 400, 401, 403, 404, 500 | PATCH /api/group-members/{userId} | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/{userId}` | `DELETE` | `group-members` | `userId` | 200, 400, 401, 403, 404, 500 | DELETE /api/group-members/{userId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups` | `GET` | `groups` | - | 200, 400, 401, 403, 404, 500 | GET /api/groups | `src/app/api/[[...route]]/route.ts` |
| `/api/groups` | `POST` | `groups` | - | 201, 400, 401, 403, 404, 500 | POST /api/groups | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}` | `PATCH` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | PATCH /api/groups/{groupId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}` | `DELETE` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | DELETE /api/groups/{groupId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/archive` | `POST` | `groups` | `groupId` | 201, 400, 401, 403, 404, 500 | POST /api/groups/{groupId}/archive | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/leave` | `POST` | `groups` | `groupId` | 201, 400, 401, 403, 404, 500 | POST /api/groups/{groupId}/leave | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/ratios` | `PATCH` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | PATCH /api/groups/{groupId}/ratios | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/restore` | `POST` | `groups` | `groupId` | 201, 400, 401, 403, 404, 500 | POST /api/groups/{groupId}/restore | `src/app/api/[[...route]]/route.ts` |
| `/api/health` | `GET` | `health` | - | 200 | GET /api/health | `src/app/api/[[...route]]/route.ts` |
| `/api/notifications` | `GET` | `notifications` | - | 200, 400, 401, 403, 404, 500 | GET /api/notifications | `src/app/api/[[...route]]/route.ts` |
| `/api/notifications` | `PATCH` | `notifications` | - | 200, 400, 401, 403, 404, 500 | PATCH /api/notifications | `src/app/api/[[...route]]/route.ts` |
| `/api/ready` | `GET` | `ready` | - | 200, 503 | GET /api/ready | `src/app/api/[[...route]]/route.ts` |
| `/api/realtime/events` | `GET` | `realtime` | - | 200, 400, 401, 403, 404, 500 | GET /api/realtime/events | `src/app/api/[[...route]]/route.ts` |
| `/api/receipts` | `GET` | `receipts` | - | 200, 400, 401, 403, 404, 500 | GET /api/receipts | `src/app/api/[[...route]]/route.ts` |
| `/api/receipts` | `POST` | `receipts` | - | 201, 400, 401, 403, 404, 500 | POST /api/receipts | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders` | `GET` | `reminders` | - | 200, 400, 401, 403, 404, 500 | GET /api/reminders | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders` | `POST` | `reminders` | - | 200, 400, 401, 403, 404, 500 | POST /api/reminders | `src/app/api/[[...route]]/route.ts` |
| `/api/search` | `GET` | `search` | - | 200, 400, 401, 403, 404, 500 | GET /api/search | `src/app/api/[[...route]]/route.ts` |
| `/api/settings` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings | `src/app/api/[[...route]]/route.ts` |
| `/api/settings` | `PATCH` | `settings` | - | 200, 400, 401, 403, 404, 500 | PATCH /api/settings | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/passkeys` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/passkeys | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/passkeys` | `POST` | `settings` | - | 201, 400, 401, 403, 404, 500 | POST /api/settings/passkeys | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/passkeys` | `DELETE` | `settings` | - | 200, 400, 401, 403, 404, 500 | DELETE /api/settings/passkeys | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/report` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/report | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/sessions` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/sessions | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/sessions` | `DELETE` | `settings` | - | 200, 400, 401, 403, 404, 500 | DELETE /api/settings/sessions | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/settlement-handles` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/settlement-handles | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/settlement-handles` | `POST` | `settings` | - | 201, 400, 401, 403, 404, 500 | POST /api/settings/settlement-handles | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/settlement-handles/{handleId}` | `PATCH` | `settings` | `handleId` | 200, 400, 401, 403, 404, 500 | PATCH /api/settings/settlement-handles/{handleId} | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/settlement-handles/{handleId}` | `DELETE` | `settings` | `handleId` | 200, 400, 401, 403, 404, 500 | DELETE /api/settings/settlement-handles/{handleId} | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements` | `GET` | `settlements` | - | 200, 400, 401, 403, 404, 500 | GET /api/settlements | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements` | `POST` | `settlements` | - | 201, 400, 401, 403, 404, 500 | POST /api/settlements | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements/{settlementId}` | `PATCH` | `settlements` | `settlementId` | 200, 400, 401, 403, 404, 500 | PATCH /api/settlements/{settlementId} | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements/{settlementId}` | `DELETE` | `settlements` | `settlementId` | 200, 400, 401, 403, 404, 500 | DELETE /api/settlements/{settlementId} | `src/app/api/[[...route]]/route.ts` |
