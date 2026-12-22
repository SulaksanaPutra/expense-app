# Entity-Relationship Diagram (ERD)

Deterministically generated from `supabase/migrations/*.sql` via `npm run docs:erd`.

```mermaid
erDiagram
    api_rate_limits {
        text bucket_key PK
        integer hit_count
        timestamptz updated_at
        timestamptz window_start
    }
    billing_cycles {
        uuid id PK
        timestamptz closed_at
        uuid closed_by FK
        timestamptz created_at
        uuid group_id FK
        date period_end
        date period_start
        text status
    }
    expense_adjustments {
        uuid id PK
        timestamptz adjusted_at
        uuid created_by FK
        varchar currency
        bigint delta_cents
        uuid expense_id FK
        uuid group_id FK
        uuid paid_by FK
        text reason
        jsonb split_breakdown
        text split_method
    }
    expense_reports {
        uuid expense_id PK,FK
        bigint amount_cents
        text category
        varchar currency
        text cycle_slug
        text description
        timestamptz expense_date
        uuid group_id FK
        boolean is_locked
        uuid paid_by FK
        text split_method
        timestamptz synced_at
    }
    expense_revisions {
        uuid id PK
        timestamptz created_at
        uuid expense_id FK
        boolean is_latest
        jsonb new_snapshot
        jsonb old_snapshot
        uuid updated_by FK
    }
    expenses {
        uuid id PK
        uuid adjustment_for_expense_id FK
        bigint amount_cents
        text category
        timestamptz created_at
        uuid created_by FK
        varchar currency
        timestamptz deleted_at
        text description
        numeric exchange_rate
        text exchange_rate_source
        timestamptz expense_date
        uuid group_id FK
        boolean is_locked
        boolean is_recurring_generated
        bigint original_amount_cents
        varchar original_currency
        uuid paid_by FK
        text receipt_url
        date recurring_occurrence_date
        uuid recurring_rule_id FK
        jsonb split_breakdown
        text split_method
        timestamptz updated_at
    }
    group_audit_logs {
        uuid id PK
        uuid actor_id FK
        timestamptz created_at
        text event_type
        uuid group_id FK
        jsonb metadata
        text summary
    }
    group_balances {
        uuid group_id PK,FK
        uuid user_id PK,FK
        bigint balance_cents
        varchar currency
        integer unsettled_expense_count
        timestamptz updated_at
    }
    group_cycle_summaries {
        uuid id PK
        uuid billing_cycle_id FK
        jsonb category_totals
        varchar currency
        text cycle_slug
        uuid group_id FK
        jsonb member_totals
        bigint total_expenses_cents
        bigint total_settled_cents
        integer transaction_count
        timestamptz updated_at
    }
    group_debts {
        uuid id PK
        bigint amount_cents
        varchar currency
        uuid group_id FK
        uuid payer_id FK
        uuid recipient_id FK
        timestamptz updated_at
    }
    group_invites {
        uuid id PK
        timestamptz created_at
        timestamptz expires_at
        uuid group_id FK
        uuid invited_by FK
        text invited_email
        text status
        text token
    }
    group_members {
        uuid group_id PK,FK
        uuid user_id PK,FK
        timestamptz joined_at
        text role
        numeric share_percentage
        numeric share_units
        text status
    }
    group_settings {
        uuid group_id PK,FK
        boolean allow_any_member_add_expense
        boolean auto_settle_on_reset
        boolean require_receipt_over_100
        boolean send_cycle_close_reminders
        timestamptz updated_at
    }
    groups {
        uuid id PK
        boolean allow_any_member_add_expense
        timestamptz archived_at
        uuid archived_by FK
        boolean auto_settle_on_reset
        varchar base_currency
        integer billing_cycle_anchor_day
        text category
        timestamptz created_at
        uuid created_by FK
        integer cycle_reset_day
        text default_split_mode
        text group_type
        text invite_token
        integer invite_token_version
        date lease_end_date
        timestamptz lease_prompt_snoozed_until
        text name
        bigint operational_budget_cents
        boolean require_receipt_over_100
        boolean residential_lease_prompt_enabled
        boolean send_cycle_close_reminders
        boolean simplify_debts
        text slug
        text status
        integer trip_auto_archive_days
        boolean trip_auto_archive_enabled
        timestamptz updated_at
        timestamptz zero_balance_since
    }
    notifications {
        uuid id PK
        uuid actor_id FK
        timestamptz created_at
        varchar currency
        text dedupe_key
        bigint delta_cents
        text description
        uuid expense_id FK
        uuid group_id FK
        text href
        boolean is_read
        uuid revision_id FK
        text title
        text type
        uuid user_id FK
    }
    recurring_rules {
        uuid id PK
        bigint amount_cents
        text category
        timestamptz created_at
        uuid created_by FK
        varchar currency
        integer day_of_month
        text description
        text frequency
        uuid group_id FK
        boolean is_active
        date next_run_date
        uuid paid_by FK
        text split_rule
        timestamptz updated_at
    }
    reminder_logs {
        uuid id PK
        text channel
        uuid creditor_id FK
        uuid debtor_id FK
        uuid group_id FK
        timestamptz sent_at
    }
    report_outbox {
        bigint id PK
        timestamptz claimed_at
        timestamptz created_at
        text event_type
        text last_error
        jsonb payload
        timestamptz processed_at
        text status
    }
    report_templates {
        uuid id PK
        timestamptz created_at
        text dataset
        text description
        boolean is_pinned
        timestamptz last_run_at
        integer last_run_row_count
        text name
        integer schema_version
        jsonb spec_json
        timestamptz updated_at
        uuid user_id FK
    }
    settlement_handles {
        uuid id PK
        timestamptz created_at
        text display_note
        text handle
        boolean is_default
        text provider
        timestamptz updated_at
        uuid user_id FK
    }
    settlements {
        uuid id PK
        bigint amount_cents
        timestamptz confirmed_at
        uuid confirmed_by FK
        varchar currency
        uuid group_id FK
        uuid payer_id FK
        text payment_rail
        uuid recipient_id FK
        timestamptz settled_at
        uuid settlement_handle_id FK
        text status
    }
    user_settings {
        uuid user_id PK,FK
        boolean auto_include_in_expenses
        jsonb notification_prefs
        timestamptz updated_at
    }
    users {
        uuid id PK,FK
        boolean auto_include_in_expenses
        varchar base_currency
        timestamptz created_at
        varchar display_currency
        text email
        text full_name
        uuid guest_created_by FK
        text instant_settlement_tag
        boolean is_guest
        jsonb notification_prefs
        bigint personal_share_cap_cents
        text phone_number
        boolean phone_verified
        bigint receipt_storage_used_bytes
        text timezone
        timestamptz updated_at
    }

    billing_cycles |o--o{ group_cycle_summaries : "billing_cycle_id"
    expense_revisions |o--o{ notifications : "revision_id"
    expenses ||--o{ expense_adjustments : "expense_id"
    expenses ||--o{ expense_reports : "expense_id"
    expenses ||--o{ expense_revisions : "expense_id"
    expenses |o--o{ expenses : "adjustment_for_expense_id"
    expenses |o--o{ notifications : "expense_id"
    groups ||--o{ billing_cycles : "group_id"
    groups ||--o{ expense_adjustments : "group_id"
    groups ||--o{ expense_reports : "group_id"
    groups ||--o{ expenses : "group_id"
    groups ||--o{ group_audit_logs : "group_id"
    groups ||--o{ group_balances : "group_id"
    groups ||--o{ group_cycle_summaries : "group_id"
    groups ||--o{ group_debts : "group_id"
    groups ||--o{ group_invites : "group_id"
    groups ||--o{ group_members : "group_id"
    groups ||--o{ group_settings : "group_id"
    groups |o--o{ notifications : "group_id"
    groups ||--o{ recurring_rules : "group_id"
    groups ||--o{ reminder_logs : "group_id"
    groups ||--o{ settlements : "group_id"
    recurring_rules |o--o{ expenses : "recurring_rule_id"
    settlement_handles |o--o{ settlements : "settlement_handle_id"
    users |o--o{ billing_cycles : "closed_by"
    users ||--o{ expense_adjustments : "created_by"
    users ||--o{ expense_adjustments : "paid_by"
    users ||--o{ expense_reports : "paid_by"
    users ||--o{ expense_revisions : "updated_by"
    users ||--o{ expenses : "created_by"
    users ||--o{ expenses : "paid_by"
    users |o--o{ group_audit_logs : "actor_id"
    users ||--o{ group_balances : "user_id"
    users ||--o{ group_debts : "payer_id"
    users ||--o{ group_debts : "recipient_id"
    users ||--o{ group_invites : "invited_by"
    users ||--o{ group_members : "user_id"
    users |o--o{ groups : "archived_by"
    users |o--o{ groups : "created_by"
    users |o--o{ notifications : "actor_id"
    users ||--o{ notifications : "user_id"
    users |o--o{ recurring_rules : "created_by"
    users ||--o{ recurring_rules : "paid_by"
    users ||--o{ reminder_logs : "creditor_id"
    users ||--o{ reminder_logs : "debtor_id"
    users ||--o{ report_templates : "user_id"
    users ||--o{ settlement_handles : "user_id"
    users |o--o{ settlements : "confirmed_by"
    users ||--o{ settlements : "payer_id"
    users ||--o{ settlements : "recipient_id"
    users ||--o{ user_settings : "user_id"
    users |o--o{ users : "guest_created_by"
```

## Tables Summary

| Table                   | Schema   | Columns | Primary Key           | Foreign Keys                                                                          |
| ----------------------- | -------- | ------: | --------------------- | ------------------------------------------------------------------------------------- |
| `api_rate_limits`       | `public` |       4 | `bucket_key`          | -                                                                                     |
| `billing_cycles`        | `public` |       8 | `id`                  | `closed_by`, `group_id`                                                               |
| `expense_adjustments`   | `public` |      11 | `id`                  | `created_by`, `expense_id`, `group_id`, `paid_by`                                     |
| `expense_reports`       | `public` |      12 | `expense_id`          | `expense_id`, `group_id`, `paid_by`                                                   |
| `expense_revisions`     | `public` |       7 | `id`                  | `expense_id`, `updated_by`                                                            |
| `expenses`              | `public` |      24 | `id`                  | `adjustment_for_expense_id`, `created_by`, `group_id`, `paid_by`, `recurring_rule_id` |
| `group_audit_logs`      | `public` |       7 | `id`                  | `actor_id`, `group_id`                                                                |
| `group_balances`        | `public` |       6 | `group_id`, `user_id` | `group_id`, `user_id`                                                                 |
| `group_cycle_summaries` | `public` |      11 | `id`                  | `billing_cycle_id`, `group_id`                                                        |
| `group_debts`           | `public` |       7 | `id`                  | `group_id`, `payer_id`, `recipient_id`                                                |
| `group_invites`         | `public` |       8 | `id`                  | `group_id`, `invited_by`                                                              |
| `group_members`         | `public` |       7 | `group_id`, `user_id` | `group_id`, `user_id`                                                                 |
| `group_settings`        | `public` |       6 | `group_id`            | `group_id`                                                                            |
| `groups`                | `public` |      29 | `id`                  | `archived_by`, `created_by`                                                           |
| `notifications`         | `public` |      15 | `id`                  | `actor_id`, `expense_id`, `group_id`, `revision_id`, `user_id`                        |
| `recurring_rules`       | `public` |      15 | `id`                  | `created_by`, `group_id`, `paid_by`                                                   |
| `reminder_logs`         | `public` |       6 | `id`                  | `creditor_id`, `debtor_id`, `group_id`                                                |
| `report_outbox`         | `public` |       8 | `id`                  | -                                                                                     |
| `report_templates`      | `public` |      12 | `id`                  | `user_id`                                                                             |
| `settlement_handles`    | `public` |       8 | `id`                  | `user_id`                                                                             |
| `settlements`           | `public` |      12 | `id`                  | `confirmed_by`, `group_id`, `payer_id`, `recipient_id`, `settlement_handle_id`        |
| `user_settings`         | `public` |       4 | `user_id`             | `user_id`                                                                             |
| `users`                 | `public` |      17 | `id`                  | `guest_created_by`, `id`                                                              |

## External Schema References

- `public.users.id` -> `auth.users.id`
