# API Routes Reference

Deterministically generated from `src/app/api/[[...route]]/route.ts` via `npm run docs:api`.

- **OpenAPI Spec:** [`docs/architecture/openapi.json`](./openapi.json)
- **Total Endpoints:** 90 operations across 68 paths

| Path | Method | Tag | Path Params | Status Codes | Summary | Source |
| --- | --- | --- | --- | --- | --- | --- |
| `/api/account` | `DELETE` | `account` | - | 200, 400, 401, 403, 404, 500 | DELETE /api/account | `src/app/api/[[...route]]/route.ts` |
| `/api/ai-helper/chat` | `POST` | `ai-helper` | - | 201, 400, 401, 403, 404, 500 | POST /api/ai-helper/chat | `src/app/api/[[...route]]/route.ts` |
| `/api/ai-helper/status` | `GET` | `ai-helper` | - | 200, 400, 401, 403, 404, 500 | GET /api/ai-helper/status | `src/app/api/[[...route]]/route.ts` |
| `/api/ai/reports/builder` | `POST` | `ai` | - | 201, 400, 401, 403, 404, 500 | POST /api/ai/reports/builder | `src/app/api/[[...route]]/route.ts` |
| `/api/ai/reports/preview` | `POST` | `ai` | - | 201, 400, 401, 403, 404, 500 | POST /api/ai/reports/preview | `src/app/api/[[...route]]/route.ts` |
| `/api/ai/reports/quick-chat` | `POST` | `ai` | - | 201, 400, 401, 403, 404, 500 | POST /api/ai/reports/quick-chat | `src/app/api/[[...route]]/route.ts` |
| `/api/ai/reports/status` | `GET` | `ai` | - | 200, 400, 401, 403, 404, 500 | GET /api/ai/reports/status | `src/app/api/[[...route]]/route.ts` |
| `/api/audit-logs` | `GET` | `audit-logs` | - | 200, 400, 401, 403, 404, 500 | GET /api/audit-logs | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/callback` | `GET` | `auth` | - | 200, 400, 401, 403, 404, 500 | GET /api/auth/callback | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/magic-link` | `POST` | `auth` | - | 201, 400, 401, 403, 404, 500 | POST /api/auth/magic-link | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/oauth/google` | `POST` | `auth` | - | 201, 400, 401, 403, 404, 500 | POST /api/auth/oauth/google | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/passkey` | `GET` | `auth` | - | 200, 400, 501 | GET /api/auth/passkey | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/passkey` | `POST` | `auth` | - | 200, 400, 409, 501 | POST /api/auth/passkey | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/passkey/{action}` | `POST` | `auth` | `action` | 201, 400, 401, 403, 404, 500 | POST /api/auth/passkey/{action} | `src/app/api/[[...route]]/route.ts` |
| `/api/auth/sign-out` | `POST` | `auth` | - | 201, 400, 401, 403, 404, 500 | POST /api/auth/sign-out | `src/app/api/[[...route]]/route.ts` |
| `/api/billing-cycles` | `GET` | `billing-cycles` | - | 200, 400, 401, 403, 404, 500 | GET /api/billing-cycles | `src/app/api/[[...route]]/route.ts` |
| `/api/billing-cycles/close` | `POST` | `billing-cycles` | - | 201, 400, 401, 403, 404, 500 | POST /api/billing-cycles/close | `src/app/api/[[...route]]/route.ts` |
| `/api/cron/reports` | `POST` | `cron` | - | 200, 400, 401, 403, 404, 500 | POST /api/cron/reports | `src/app/api/[[...route]]/route.ts` |
| `/api/dev/demo-login` | `GET` | `dev` | - | 200, 400, 401, 403, 404, 500 | GET /api/dev/demo-login | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses` | `GET` | `expenses` | - | 200, 400, 401, 403, 404, 500 | GET /api/expenses | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses` | `POST` | `expenses` | - | 201, 400, 401, 403, 404, 500 | POST /api/expenses | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/report` | `GET` | `expenses` | - | 200, 400, 401, 403, 404, 500 | GET /api/expenses/report | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}` | `PATCH` | `expenses` | `expenseId` | 200, 400, 401, 403, 404, 500 | PATCH /api/expenses/{expenseId} | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}` | `DELETE` | `expenses` | `expenseId` | 200, 400, 401, 403, 404, 500 | DELETE /api/expenses/{expenseId} | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}/adjustments` | `GET` | `expenses` | `expenseId` | 200, 400, 401, 403, 404, 500 | GET /api/expenses/{expenseId}/adjustments | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}/adjustments` | `POST` | `expenses` | `expenseId` | 201, 400, 401, 403, 404, 500 | POST /api/expenses/{expenseId}/adjustments | `src/app/api/[[...route]]/route.ts` |
| `/api/expenses/{expenseId}/revisions` | `GET` | `expenses` | `expenseId` | 200, 400, 401, 403, 404, 500 | GET /api/expenses/{expenseId}/revisions | `src/app/api/[[...route]]/route.ts` |
| `/api/fx` | `GET` | `fx` | - | 200, 400, 401, 403, 404, 500 | GET /api/fx | `src/app/api/[[...route]]/route.ts` |
| `/api/group-balances` | `GET` | `group-balances` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-balances | `src/app/api/[[...route]]/route.ts` |
| `/api/group-balances/active` | `GET` | `group-balances` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-balances/active | `src/app/api/[[...route]]/route.ts` |
| `/api/group-cycle-summaries` | `GET` | `group-cycle-summaries` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-cycle-summaries | `src/app/api/[[...route]]/route.ts` |
| `/api/group-debts` | `GET` | `group-debts` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-debts | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites` | `GET` | `group-invites` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-invites | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites` | `POST` | `group-invites` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-invites | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites/accept` | `POST` | `group-invites` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-invites/accept | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites/preview` | `GET` | `group-invites` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-invites/preview | `src/app/api/[[...route]]/route.ts` |
| `/api/group-invites/{inviteId}` | `DELETE` | `group-invites` | `inviteId` | 200, 400, 401, 403, 404, 500 | DELETE /api/group-invites/{inviteId} | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members` | `GET` | `group-members` | - | 200, 400, 401, 403, 404, 500 | GET /api/group-members | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members` | `POST` | `group-members` | - | 201, 400, 401, 403, 404, 500 | POST /api/group-members | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/shares` | `PUT` | `group-members` | - | 200, 400, 401, 403, 404, 500 | PUT /api/group-members/shares | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/{userId}` | `PATCH` | `group-members` | `userId` | 200, 400, 401, 403, 404, 500 | PATCH /api/group-members/{userId} | `src/app/api/[[...route]]/route.ts` |
| `/api/group-members/{userId}` | `DELETE` | `group-members` | `userId` | 200, 400, 401, 403, 404, 500 | DELETE /api/group-members/{userId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups` | `GET` | `groups` | - | 200, 400, 401, 403, 404, 500 | GET /api/groups | `src/app/api/[[...route]]/route.ts` |
| `/api/groups` | `POST` | `groups` | - | 201, 400, 401, 403, 404, 500 | POST /api/groups | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}` | `PATCH` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | PATCH /api/groups/{groupId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}` | `DELETE` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | DELETE /api/groups/{groupId} | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/archive` | `POST` | `groups` | `groupId` | 201, 400, 401, 403, 404, 500 | POST /api/groups/{groupId}/archive | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/balances` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId}/balances | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/cycle-summaries` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId}/cycle-summaries | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/debts` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId}/debts | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/members` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId}/members | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/restore` | `POST` | `groups` | `groupId` | 201, 400, 401, 403, 404, 500 | POST /api/groups/{groupId}/restore | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/settings` | `GET` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | GET /api/groups/{groupId}/settings | `src/app/api/[[...route]]/route.ts` |
| `/api/groups/{groupId}/settings` | `PATCH` | `groups` | `groupId` | 200, 400, 401, 403, 404, 500 | PATCH /api/groups/{groupId}/settings | `src/app/api/[[...route]]/route.ts` |
| `/api/health` | `GET` | `health` | - | 200, 400 | GET /api/health | `src/app/api/[[...route]]/route.ts` |
| `/api/notifications` | `GET` | `notifications` | - | 200, 400, 401, 403, 404, 500 | GET /api/notifications | `src/app/api/[[...route]]/route.ts` |
| `/api/notifications` | `PATCH` | `notifications` | - | 200, 400, 401, 403, 404, 500 | PATCH /api/notifications | `src/app/api/[[...route]]/route.ts` |
| `/api/ready` | `GET` | `ready` | - | 200, 400, 503 | GET /api/ready | `src/app/api/[[...route]]/route.ts` |
| `/api/realtime/events` | `GET` | `realtime` | - | 200, 400, 401, 403, 404, 500 | GET /api/realtime/events | `src/app/api/[[...route]]/route.ts` |
| `/api/receipts` | `GET` | `receipts` | - | 200, 400, 401, 403, 404, 500 | GET /api/receipts | `src/app/api/[[...route]]/route.ts` |
| `/api/receipts` | `POST` | `receipts` | - | 201, 400, 401, 403, 404, 500 | POST /api/receipts | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders` | `GET` | `reminders` | - | 200, 400, 401, 403, 404, 500 | GET /api/reminders | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders` | `POST` | `reminders` | - | 201, 400, 401, 403, 404, 500 | POST /api/reminders | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders/batch` | `POST` | `reminders` | - | 201, 400, 401, 403, 404, 500 | POST /api/reminders/batch | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders/{reminderId}` | `PATCH` | `reminders` | `reminderId` | 200, 400, 401, 403, 404, 500 | PATCH /api/reminders/{reminderId} | `src/app/api/[[...route]]/route.ts` |
| `/api/reminders/{reminderId}` | `DELETE` | `reminders` | `reminderId` | 200, 400, 401, 403, 404, 500 | DELETE /api/reminders/{reminderId} | `src/app/api/[[...route]]/route.ts` |
| `/api/report-templates` | `GET` | `report-templates` | - | 200, 400, 401, 403, 404, 500 | GET /api/report-templates | `src/app/api/[[...route]]/route.ts` |
| `/api/report-templates` | `POST` | `report-templates` | - | 201, 400, 401, 403, 404, 500 | POST /api/report-templates | `src/app/api/[[...route]]/route.ts` |
| `/api/report-templates/{templateId}` | `GET` | `report-templates` | `templateId` | 200, 400, 401, 403, 404, 500 | GET /api/report-templates/{templateId} | `src/app/api/[[...route]]/route.ts` |
| `/api/report-templates/{templateId}` | `PATCH` | `report-templates` | `templateId` | 200, 400, 401, 403, 404, 500 | PATCH /api/report-templates/{templateId} | `src/app/api/[[...route]]/route.ts` |
| `/api/report-templates/{templateId}` | `DELETE` | `report-templates` | `templateId` | 200, 400, 401, 403, 404, 500 | DELETE /api/report-templates/{templateId} | `src/app/api/[[...route]]/route.ts` |
| `/api/report-templates/{templateId}/duplicate` | `POST` | `report-templates` | `templateId` | 201, 400, 401, 403, 404, 500 | POST /api/report-templates/{templateId}/duplicate | `src/app/api/[[...route]]/route.ts` |
| `/api/reports/execute` | `POST` | `reports` | - | 201, 400, 401, 403, 404, 500 | POST /api/reports/execute | `src/app/api/[[...route]]/route.ts` |
| `/api/reports/preview` | `POST` | `reports` | - | 201, 400, 401, 403, 404, 500 | POST /api/reports/preview | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/handles` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/handles | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/handles` | `POST` | `settings` | - | 201, 400, 401, 403, 404, 500 | POST /api/settings/handles | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/handles/{handleId}` | `PATCH` | `settings` | `handleId` | 200, 400, 401, 403, 404, 500 | PATCH /api/settings/handles/{handleId} | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/handles/{handleId}` | `DELETE` | `settings` | `handleId` | 200, 400, 401, 403, 404, 500 | DELETE /api/settings/handles/{handleId} | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/handles/{handleId}/default` | `POST` | `settings` | `handleId` | 201, 400, 401, 403, 404, 500 | POST /api/settings/handles/{handleId}/default | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/sessions` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/sessions | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/sessions/revoke` | `POST` | `settings` | - | 201, 400, 401, 403, 404, 500 | POST /api/settings/sessions/revoke | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/sessions/revoke-others` | `POST` | `settings` | - | 201, 400, 401, 403, 404, 500 | POST /api/settings/sessions/revoke-others | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/user` | `GET` | `settings` | - | 200, 400, 401, 403, 404, 500 | GET /api/settings/user | `src/app/api/[[...route]]/route.ts` |
| `/api/settings/user` | `PATCH` | `settings` | - | 200, 400, 401, 403, 404, 500 | PATCH /api/settings/user | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements` | `GET` | `settlements` | - | 200, 400, 401, 403, 404, 500 | GET /api/settlements | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements` | `POST` | `settlements` | - | 201, 400, 401, 403, 404, 500 | POST /api/settlements | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements/{settlementId}` | `DELETE` | `settlements` | `settlementId` | 200, 400, 401, 403, 404, 500 | DELETE /api/settlements/{settlementId} | `src/app/api/[[...route]]/route.ts` |
| `/api/settlements/{settlementId}/confirm` | `POST` | `settlements` | `settlementId` | 201, 400, 401, 403, 404, 500 | POST /api/settlements/{settlementId}/confirm | `src/app/api/[[...route]]/route.ts` |
| `/api/shell` | `GET` | `shell` | - | 200, 400, 401, 403, 404, 500 | GET /api/shell | `src/app/api/[[...route]]/route.ts` |
