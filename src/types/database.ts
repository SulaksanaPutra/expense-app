import type {
  GroupAuditLog,
  GroupAuditLogInsert,
  GroupAuditLogUpdate,
} from "./audit-logs";
import type {
  BillingCycle,
  BillingCycleInsert,
  BillingCycleUpdate,
} from "./billing-cycles";
import type {
  ExpenseAdjustment,
  ExpenseAdjustmentInsert,
  ExpenseAdjustmentUpdate,
} from "./expense-adjustments";
import type {
  ExpenseReport,
  ExpenseReportInsert,
  ExpenseReportUpdate,
} from "./expense-reports";
import type {
  ExpenseRevision,
  ExpenseRevisionInsert,
  ExpenseRevisionUpdate,
} from "./expense-revisions";
import type { Expense, ExpenseInsert, ExpenseUpdate } from "./expenses";
import type {
  GroupBalance,
  GroupBalanceInsert,
  GroupBalanceUpdate,
} from "./group-balances";
import type {
  GroupCycleSummary,
  GroupCycleSummaryInsert,
  GroupCycleSummaryUpdate,
} from "./group-cycle-summaries";
import type {
  GroupDebt,
  GroupDebtInsert,
  GroupDebtUpdate,
} from "./group-debts";
import type {
  GroupInvite,
  GroupInviteInsert,
  GroupInviteUpdate,
} from "./group-invites";
import type {
  GroupMember,
  GroupMemberInsert,
  GroupMemberUpdate,
} from "./group-members";
import type {
  GroupSetting,
  GroupSettingInsert,
  GroupSettingUpdate,
} from "./group-settings";
import type { Group, GroupInsert, GroupUpdate } from "./groups";
import type {
  Notification,
  NotificationInsert,
  NotificationUpdate,
} from "./notifications";
import type {
  ApiRateLimit,
  ApiRateLimitInsert,
  ApiRateLimitUpdate,
} from "./rate-limits";
import type {
  ReminderLog,
  ReminderLogInsert,
  ReminderLogUpdate,
} from "./reminders";
import type {
  ReportOutboxEvent,
  ReportOutboxEventInsert,
  ReportOutboxEventUpdate,
} from "./report-outbox";
import type {
  ReportTemplate,
  ReportTemplateInsert,
  ReportTemplateUpdate,
} from "./report-templates";
import type {
  SettlementHandle,
  SettlementHandleInsert,
  SettlementHandleUpdate,
} from "./settlement-handles";
import type {
  Settlement,
  SettlementInsert,
  SettlementUpdate,
} from "./settlements";
import type {
  UserSetting,
  UserSettingInsert,
  UserSettingUpdate,
} from "./user-settings";
import type { User, UserInsert, UserUpdate } from "./users";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type AsRow<T> = { [K in keyof T]: T[K] };

export type Database = {
  public: {
    Tables: {
      users: {
        Row: AsRow<User>;
        Insert: AsRow<UserInsert>;
        Update: AsRow<UserUpdate>;
        Relationships: [];
      };
      user_settings: {
        Row: AsRow<UserSetting>;
        Insert: AsRow<UserSettingInsert>;
        Update: AsRow<UserSettingUpdate>;
        Relationships: [
          {
            foreignKeyName: "user_settings_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      settlement_handles: {
        Row: AsRow<SettlementHandle>;
        Insert: AsRow<SettlementHandleInsert>;
        Update: AsRow<SettlementHandleUpdate>;
        Relationships: [
          {
            foreignKeyName: "settlement_handles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      groups: {
        Row: AsRow<Group>;
        Insert: AsRow<GroupInsert>;
        Update: AsRow<GroupUpdate>;
        Relationships: [
          {
            foreignKeyName: "groups_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_settings: {
        Row: AsRow<GroupSetting>;
        Insert: AsRow<GroupSettingInsert>;
        Update: AsRow<GroupSettingUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_settings_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: true;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      group_members: {
        Row: AsRow<GroupMember>;
        Insert: AsRow<GroupMemberInsert>;
        Update: AsRow<GroupMemberUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_invites: {
        Row: AsRow<GroupInvite>;
        Insert: AsRow<GroupInviteInsert>;
        Update: AsRow<GroupInviteUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_invites_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_invites_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      billing_cycles: {
        Row: AsRow<BillingCycle>;
        Insert: AsRow<BillingCycleInsert>;
        Update: AsRow<BillingCycleUpdate>;
        Relationships: [
          {
            foreignKeyName: "billing_cycles_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "billing_cycles_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      expenses: {
        Row: AsRow<Expense>;
        Insert: AsRow<ExpenseInsert>;
        Update: AsRow<ExpenseUpdate>;
        Relationships: [
          {
            foreignKeyName: "expenses_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_revisions: {
        Row: AsRow<ExpenseRevision>;
        Insert: AsRow<ExpenseRevisionInsert>;
        Update: AsRow<ExpenseRevisionUpdate>;
        Relationships: [
          {
            foreignKeyName: "expense_revisions_expense_id_fkey";
            columns: ["expense_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_revisions_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_adjustments: {
        Row: AsRow<ExpenseAdjustment>;
        Insert: AsRow<ExpenseAdjustmentInsert>;
        Update: AsRow<ExpenseAdjustmentUpdate>;
        Relationships: [
          {
            foreignKeyName: "expense_adjustments_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_adjustments_expense_id_fkey";
            columns: ["expense_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_adjustments_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_adjustments_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      settlements: {
        Row: AsRow<Settlement>;
        Insert: AsRow<SettlementInsert>;
        Update: AsRow<SettlementUpdate>;
        Relationships: [
          {
            foreignKeyName: "settlements_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlements_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlements_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "settlements_settlement_handle_id_fkey";
            columns: ["settlement_handle_id"];
            isOneToOne: false;
            referencedRelation: "settlement_handles";
            referencedColumns: ["id"];
          },
        ];
      };
      reminder_logs: {
        Row: AsRow<ReminderLog>;
        Insert: AsRow<ReminderLogInsert>;
        Update: AsRow<ReminderLogUpdate>;
        Relationships: [
          {
            foreignKeyName: "reminder_logs_creditor_id_fkey";
            columns: ["creditor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reminder_logs_debtor_id_fkey";
            columns: ["debtor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reminder_logs_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      group_audit_logs: {
        Row: AsRow<GroupAuditLog>;
        Insert: AsRow<GroupAuditLogInsert>;
        Update: AsRow<GroupAuditLogUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_audit_logs_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_audit_logs_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      notifications: {
        Row: AsRow<Notification>;
        Insert: AsRow<NotificationInsert>;
        Update: AsRow<NotificationUpdate>;
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_expense_id_fkey";
            columns: ["expense_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_revision_id_fkey";
            columns: ["revision_id"];
            isOneToOne: false;
            referencedRelation: "expense_revisions";
            referencedColumns: ["id"];
          },
        ];
      };
      api_rate_limits: {
        Row: AsRow<ApiRateLimit>;
        Insert: AsRow<ApiRateLimitInsert>;
        Update: AsRow<ApiRateLimitUpdate>;
        Relationships: [];
      };
      group_balances: {
        Row: AsRow<GroupBalance>;
        Insert: AsRow<GroupBalanceInsert>;
        Update: AsRow<GroupBalanceUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_balances_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_balances_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_debts: {
        Row: AsRow<GroupDebt>;
        Insert: AsRow<GroupDebtInsert>;
        Update: AsRow<GroupDebtUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_debts_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_debts_payer_id_fkey";
            columns: ["payer_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_debts_recipient_id_fkey";
            columns: ["recipient_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      group_cycle_summaries: {
        Row: AsRow<GroupCycleSummary>;
        Insert: AsRow<GroupCycleSummaryInsert>;
        Update: AsRow<GroupCycleSummaryUpdate>;
        Relationships: [
          {
            foreignKeyName: "group_cycle_summaries_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "group_cycle_summaries_billing_cycle_id_fkey";
            columns: ["billing_cycle_id"];
            isOneToOne: false;
            referencedRelation: "billing_cycles";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_reports: {
        Row: AsRow<ExpenseReport>;
        Insert: AsRow<ExpenseReportInsert>;
        Update: AsRow<ExpenseReportUpdate>;
        Relationships: [
          {
            foreignKeyName: "expense_reports_expense_id_fkey";
            columns: ["expense_id"];
            isOneToOne: true;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_reports_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expense_reports_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      report_outbox: {
        Row: AsRow<ReportOutboxEvent>;
        Insert: AsRow<ReportOutboxEventInsert>;
        Update: AsRow<ReportOutboxEventUpdate>;
        Relationships: [];
      };
      report_templates: {
        Row: AsRow<ReportTemplate>;
        Insert: AsRow<ReportTemplateInsert>;
        Update: AsRow<ReportTemplateUpdate>;
        Relationships: [
          {
            foreignKeyName: "report_templates_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_group_member: {
        Args: { p_group_id: string; p_user_id?: string };
        Returns: boolean;
      };
      is_active_group_member: {
        Args: { p_group_id: string; p_user_id?: string };
        Returns: boolean;
      };
      is_group_admin: {
        Args: { p_group_id: string; p_user_id?: string };
        Returns: boolean;
      };
      is_group_not_archived: {
        Args: { p_group_id: string };
        Returns: boolean;
      };
      is_group_creator: {
        Args: { p_group_id: string; p_user_id?: string };
        Returns: boolean;
      };
      group_has_members: {
        Args: { p_group_id: string };
        Returns: boolean;
      };
      get_member_net_balance_cents: {
        Args: { p_group_id: string; p_user_id: string };
        Returns: number;
      };
      user_has_unsettled_group_balance: {
        Args: { p_user_id?: string };
        Returns: boolean;
      };
      create_group_guest_member: {
        Args: { p_group_id: string; p_name: string };
        Returns: Array<{
          user_id: string;
          full_name: string;
          is_guest: boolean;
        }>;
      };
      claim_group_guest_member: {
        Args: { p_group_id: string; p_guest_user_id: string };
        Returns: boolean;
      };
      consume_rate_limit: {
        Args: {
          p_bucket_key: string;
          p_limit: number;
          p_window_seconds: number;
        };
        Returns: Array<{
          allowed: boolean;
          remaining: number;
          retry_after_seconds: number;
        }>;
      };
      compute_cycle_slug: {
        Args: { p_ts: string; p_cycle_reset_day: number };
        Returns: string;
      };
      compute_cycle_date_range: {
        Args: { p_cycle_slug: string; p_cycle_reset_day: number };
        Returns: Array<{ period_start: string; period_end: string }>;
      };
      recompute_group_read_models: {
        Args: { p_group_id: string };
        Returns: undefined;
      };
      create_expense_atomic: {
        Args: {
          p_group_id: string;
          p_actor_id: string;
          p_paid_by: string;
          p_description: string;
          p_category: string;
          p_expense_date: string;
          p_amount_cents: number;
          p_currency: string;
          p_split_method: string;
          p_split_breakdown: Json;
          p_receipt_url?: string | null;
        };
        Returns: AsRow<Expense>;
      };
      update_expense_atomic: {
        Args: {
          p_group_id: string;
          p_expense_id: string;
          p_actor_id: string;
          p_paid_by?: string | null;
          p_description?: string | null;
          p_category?: string | null;
          p_expense_date?: string | null;
          p_amount_cents?: number | null;
          p_currency?: string | null;
          p_split_method?: string | null;
          p_split_breakdown?: Json | null;
          p_receipt_url?: string | null;
          p_clear_receipt_url?: boolean;
        };
        Returns: AsRow<Expense>;
      };
      delete_expense_atomic: {
        Args: {
          p_group_id: string;
          p_expense_id: string;
          p_actor_id?: string | null;
        };
        Returns: AsRow<Expense>;
      };
      create_expense_adjustment_atomic: {
        Args: {
          p_group_id: string;
          p_expense_id: string;
          p_actor_id: string;
          p_paid_by: string;
          p_reason: string;
          p_delta_cents: number;
          p_currency: string;
          p_split_method: string;
          p_split_breakdown: Json;
          p_adjusted_at?: string | null;
        };
        Returns: AsRow<ExpenseAdjustment>;
      };
      create_settlement_atomic: {
        Args: {
          p_group_id: string;
          p_actor_id: string;
          p_payer_id: string;
          p_recipient_id: string;
          p_amount_cents: number;
          p_currency: string;
          p_payment_rail?: string;
          p_settlement_handle_id?: string | null;
          p_status?: string | null;
          p_settled_at?: string | null;
        };
        Returns: AsRow<Settlement>;
      };
      confirm_settlement_atomic: {
        Args: {
          p_group_id: string;
          p_settlement_id: string;
          p_actor_id?: string | null;
        };
        Returns: AsRow<Settlement>;
      };
      delete_settlement_atomic: {
        Args: {
          p_group_id: string;
          p_settlement_id: string;
          p_actor_id?: string | null;
        };
        Returns: AsRow<Settlement>;
      };
      close_billing_cycle_atomic: {
        Args: {
          p_group_id: string;
          p_period_start: string;
          p_period_end: string;
          p_closed_by?: string | null;
          p_auto_settlements?: Json;
        };
        Returns: Json;
      };
      create_group_with_admin: {
        Args: {
          p_name: string;
          p_slug: string;
          p_group_type: string;
          p_category: string;
          p_base_currency: string;
          p_split_mode: string;
          p_billing_cycle_anchor_day: number;
          p_created_by: string;
          p_operational_budget_cents?: number | null;
          p_invite_token?: string | null;
          p_auto_settle_on_reset?: boolean;
          p_allow_any_member_add_expense?: boolean;
          p_require_receipt_over_100?: boolean;
          p_send_cycle_close_reminders?: boolean;
        };
        Returns: Json;
      };
      set_default_settlement_handle: {
        Args: {
          p_user_id: string;
          p_handle_id: string;
        };
        Returns: Json;
      };
      accept_group_invite_atomic: {
        Args: {
          p_slug: string;
          p_user_id: string;
          p_token: string;
          p_token_version: number;
        };
        Returns: Json;
      };
      update_group_settings_atomic: {
        Args: {
          p_group_id: string;
          p_user_id: string;
          p_auto_settle_on_reset?: boolean | null;
          p_allow_any_member_add_expense?: boolean | null;
          p_require_receipt_over_100?: boolean | null;
          p_send_cycle_close_reminders?: boolean | null;
          p_default_settlement_handle_id?: string | null;
        };
        Returns: AsRow<GroupSetting>;
      };
      process_report_outbox_batch_atomic: {
        Args: {
          p_batch_size?: number;
          p_lease_timeout_seconds?: number;
        };
        Returns: Json;
      };
      create_settlement_handle_atomic: {
        Args: {
          p_user_id: string;
          p_provider: string;
          p_handle: string;
          p_display_note?: string | null;
          p_is_default?: boolean;
        };
        Returns: AsRow<SettlementHandle>;
      };
      update_settlement_handle_atomic: {
        Args: {
          p_handle_id: string;
          p_user_id: string;
          p_provider?: string | null;
          p_handle?: string | null;
          p_display_note?: string | null;
          p_clear_display_note?: boolean;
          p_is_default?: boolean | null;
        };
        Returns: AsRow<SettlementHandle>;
      };
      claim_report_outbox_batch: {
        Args: {
          p_batch_size?: number;
          p_lease_timeout_seconds?: number;
        };
        Returns: Array<AsRow<ReportOutboxEvent>>;
      };
      delete_account_atomic: {
        Args: {
          p_user_id: string;
        };
        Returns: Json;
      };
      run_expense_report_query: {
        Args: {
          p_group_ids?: string[] | null;
          p_cycle_slugs?: string[] | null;
          p_categories?: string[] | null;
          p_paid_by_ids?: string[] | null;
          p_split_methods?: string[] | null;
          p_is_locked?: boolean | null;
          p_description?: string | null;
          p_group_by?: string[];
          p_metrics?: string[];
          p_sort_field?: string;
          p_sort_direction?: string;
          p_kpis?: string[];
          p_page?: number;
          p_page_size?: number;
          p_export?: boolean;
          p_date_from?: string | null;
          p_date_to?: string | null;
          p_search_fields?: string[] | null;
        };
        Returns: Json;
      };
      verify_receipt_upload_access: {
        Args: {
          p_group_id: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      get_group_invite_context_by_slug: {
        Args: {
          p_slug: string;
        };
        Returns: Json;
      };
      create_group_invite_atomic: {
        Args: {
          p_group_id: string;
          p_user_id: string;
          p_invited_email: string;
          p_expires_at: string;
          p_token?: string | null;
        };
        Returns: Json;
      };
      create_reminder_atomic: {
        Args: {
          p_group_id: string;
          p_creditor_id: string;
          p_debtor_id: string;
          p_channel: string;
          p_sent_after: string;
        };
        Returns: Json;
      };
      create_reminders_batch_atomic: {
        Args: {
          p_creditor_id: string;
          p_targets: Json;
          p_sent_after: string;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
