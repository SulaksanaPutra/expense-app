export type GroupType = "RESIDENTIAL" | "TRIP" | "RECURRING";
export type GroupCategory = "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
export type GroupStatus = "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
export type SplitMode =
  | "EQUAL"
  | "PERCENTAGE"
  | "SHARES"
  | "CUSTOM"
  | "CUSTOM_RATIOS";
export type MemberRole = "ADMIN" | "MEMBER";
export type MemberStatus = "ACTIVE" | "FORMER_MEMBER";
export type ExpenseSplitMethod = "EQUAL" | "PERCENTAGE" | "EXACT" | "SHARES";
export type SettlementHandleProvider =
  | "VENMO"
  | "ZELLE"
  | "CASH_APP"
  | "PAYPAL"
  | "WISE"
  | "REVOLUT"
  | "BANK_TRANSFER"
  | "CUSTOM";
export type GroupInviteStatus = "PENDING" | "ACCEPTED" | "EXPIRED" | "REVOKED";
export type SettlementStatus = "PENDING_CONFIRMATION" | "CONFIRMED";
export type PaymentRail =
  | "VENMO"
  | "ZELLE"
  | "CASH_APP"
  | "CASH"
  | "BANK_SETTLEMENT"
  | "AUTO_SETTLED"
  | "APPLE_CARD"
  | "OTHER";
export type BillingCycleStatus = "OPEN" | "CLOSED";
export type ReminderChannel = "PUSH" | "EMAIL" | "SMS";
export type NotificationType =
  | "EXPENSE_REVISION"
  | "NEW_EXPENSE"
  | "SETTLEMENT_CONFIRMATION"
  | "REMINDER_NUDGE"
  | "LEASE_ARCHIVE_PROMPT"
  | "CYCLE_CLOSE_REMINDER";
export type GroupAuditEventType =
  | "GROUP_CREATED"
  | "RATIOS_UPDATED"
  | "SPLIT_MODE_CHANGED"
  | "NEEDS_RATIO_UPDATE_FLAGGED"
  | "NEEDS_RATIO_UPDATE_CLEARED"
  | "MEMBER_JOINED"
  | "MEMBER_REJOINED"
  | "MEMBER_LEFT"
  | "MEMBER_REMOVED"
  | "MEMBER_MARKED_FORMER"
  | "MEMBER_ROLE_CHANGED"
  | "INVITE_LINK_REGENERATED"
  | "BILLING_CYCLE_CLOSED"
  | "ARCHIVE_RULES_UPDATED"
  | "GROUP_ARCHIVED"
  | "GROUP_UNARCHIVED";

export interface SavedPaymentMethod {
  id: string;
  label: string;
  rail: PaymentRail;
  handle: string;
  is_default?: boolean;
}

export interface NotificationPrefs {
  new_expense_added?: boolean;
  settlement_recorded?: boolean;
  cycle_close_reminder?: boolean;
  monthly_summary_digest?: boolean;
  new_expense?: boolean;
  settlement_confirmation?: boolean;
  monthly_recap?: boolean;
  sms_nudges_opt_in?: boolean;
  auto_settlement_reminders?: boolean;
  default_split_method?: ExpenseSplitMethod;
  payment_methods?: SavedPaymentMethod[];
}

export interface SplitBreakdownItem {
  user_id: string;
  share_cents: number;
  percentage?: number;
  shares?: number;
}

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          full_name: string;
          email: string;
          phone_number: string | null;
          phone_verified: boolean;
          timezone: string;
          base_currency: string;
          display_currency: string;
          personal_share_cap_cents: number | null;
          auto_include_in_expenses: boolean;
          notification_prefs: NotificationPrefs;
          is_guest?: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          email: string;
          phone_number?: string | null;
          phone_verified?: boolean;
          timezone?: string;
          base_currency?: string;
          display_currency?: string;
          personal_share_cap_cents?: number | null;
          auto_include_in_expenses?: boolean;
          notification_prefs?: NotificationPrefs;
          is_guest?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          email?: string;
          phone_number?: string | null;
          phone_verified?: boolean;
          timezone?: string;
          base_currency?: string;
          display_currency?: string;
          personal_share_cap_cents?: number | null;
          auto_include_in_expenses?: boolean;
          notification_prefs?: NotificationPrefs;
          is_guest?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      settlement_handles: {
        Row: {
          id: string;
          user_id: string;
          provider: SettlementHandleProvider;
          handle: string;
          display_note: string | null;
          is_default: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider: SettlementHandleProvider;
          handle: string;
          display_note?: string | null;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          provider?: SettlementHandleProvider;
          handle?: string;
          display_note?: string | null;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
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
        Row: {
          id: string;
          name: string;
          slug: string;
          group_type: GroupType;
          category: GroupCategory;
          status: GroupStatus;
          base_currency: string;
          default_split_mode: SplitMode;
          operational_budget_cents: number | null;
          billing_cycle_anchor_day: number;
          cycle_reset_day: number;
          auto_settle_on_reset: boolean;
          allow_any_member_add_expense: boolean;
          require_receipt_over_100: boolean;
          send_cycle_close_reminders: boolean;
          trip_auto_archive_enabled: boolean;
          trip_auto_archive_days: number;
          residential_lease_prompt_enabled: boolean;
          zero_balance_since: string | null;
          lease_prompt_snoozed_until: string | null;
          archived_at: string | null;
          archived_by: string | null;
          invite_token: string;
          invite_token_version: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          group_type: GroupType;
          category?: GroupCategory;
          status?: GroupStatus;
          base_currency?: string;
          default_split_mode?: SplitMode;
          operational_budget_cents?: number | null;
          billing_cycle_anchor_day?: number;
          cycle_reset_day?: number;
          auto_settle_on_reset?: boolean;
          allow_any_member_add_expense?: boolean;
          require_receipt_over_100?: boolean;
          send_cycle_close_reminders?: boolean;
          trip_auto_archive_enabled?: boolean;
          trip_auto_archive_days?: number;
          residential_lease_prompt_enabled?: boolean;
          zero_balance_since?: string | null;
          lease_prompt_snoozed_until?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          invite_token?: string;
          invite_token_version?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          group_type?: GroupType;
          category?: GroupCategory;
          status?: GroupStatus;
          base_currency?: string;
          default_split_mode?: SplitMode;
          operational_budget_cents?: number | null;
          billing_cycle_anchor_day?: number;
          cycle_reset_day?: number;
          auto_settle_on_reset?: boolean;
          allow_any_member_add_expense?: boolean;
          require_receipt_over_100?: boolean;
          send_cycle_close_reminders?: boolean;
          trip_auto_archive_enabled?: boolean;
          trip_auto_archive_days?: number;
          residential_lease_prompt_enabled?: boolean;
          zero_balance_since?: string | null;
          lease_prompt_snoozed_until?: string | null;
          archived_at?: string | null;
          archived_by?: string | null;
          invite_token?: string;
          invite_token_version?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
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
      group_members: {
        Row: {
          group_id: string;
          user_id: string;
          role: MemberRole;
          status: MemberStatus;
          share_percentage: number;
          share_units: number;
          joined_at: string;
        };
        Insert: {
          group_id: string;
          user_id: string;
          role?: MemberRole;
          status?: MemberStatus;
          share_percentage?: number;
          share_units?: number;
          joined_at?: string;
        };
        Update: {
          group_id?: string;
          user_id?: string;
          role?: MemberRole;
          status?: MemberStatus;
          share_percentage?: number;
          share_units?: number;
          joined_at?: string;
        };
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
        Row: {
          id: string;
          group_id: string;
          invited_email: string;
          invited_by: string;
          token: string;
          status: GroupInviteStatus;
          expires_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          invited_email: string;
          invited_by: string;
          token: string;
          status?: GroupInviteStatus;
          expires_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          invited_email?: string;
          invited_by?: string;
          token?: string;
          status?: GroupInviteStatus;
          expires_at?: string;
          created_at?: string;
        };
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
        Row: {
          id: string;
          group_id: string;
          period_start: string;
          period_end: string;
          status: BillingCycleStatus;
          closed_by: string | null;
          closed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          period_start: string;
          period_end: string;
          status?: BillingCycleStatus;
          closed_by?: string | null;
          closed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          period_start?: string;
          period_end?: string;
          status?: BillingCycleStatus;
          closed_by?: string | null;
          closed_at?: string | null;
          created_at?: string;
        };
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
        Row: {
          id: string;
          group_id: string;
          created_by: string;
          paid_by: string;
          description: string;
          category: string;
          expense_date: string;
          amount_cents: number;
          currency: string;
          split_method: ExpenseSplitMethod;
          split_breakdown: SplitBreakdownItem[];
          receipt_url: string | null;
          adjustment_for_expense_id: string | null;
          is_locked: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          created_by: string;
          paid_by: string;
          description: string;
          category: string;
          expense_date?: string;
          amount_cents: number;
          currency: string;
          split_method: ExpenseSplitMethod;
          split_breakdown: SplitBreakdownItem[];
          receipt_url?: string | null;
          adjustment_for_expense_id?: string | null;
          is_locked?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          created_by?: string;
          paid_by?: string;
          description?: string;
          category?: string;
          expense_date?: string;
          amount_cents?: number;
          currency?: string;
          split_method?: ExpenseSplitMethod;
          split_breakdown?: SplitBreakdownItem[];
          receipt_url?: string | null;
          adjustment_for_expense_id?: string | null;
          is_locked?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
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
          {
            foreignKeyName: "expenses_adjustment_for_expense_id_fkey";
            columns: ["adjustment_for_expense_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
        ];
      };
      expense_revisions: {
        Row: {
          id: string;
          expense_id: string;
          updated_by: string;
          old_snapshot: Json;
          new_snapshot: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          expense_id: string;
          updated_by: string;
          old_snapshot: Json;
          new_snapshot: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          expense_id?: string;
          updated_by?: string;
          old_snapshot?: Json;
          new_snapshot?: Json;
          created_at?: string;
        };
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
      recurring_rules: {
        Row: {
          id: string;
          group_id: string;
          paid_by: string;
          created_by: string | null;
          description: string;
          category: string;
          amount_cents: number;
          currency: string;
          frequency: "MONTHLY";
          day_of_month: number;
          split_rule: "EQUAL" | "CUSTOM_RATIOS";
          is_active: boolean;
          next_run_date: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          paid_by: string;
          created_by?: string | null;
          description: string;
          category: string;
          amount_cents: number;
          currency: string;
          frequency?: "MONTHLY";
          day_of_month: number;
          split_rule?: "EQUAL" | "CUSTOM_RATIOS";
          is_active?: boolean;
          next_run_date: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          paid_by?: string;
          created_by?: string | null;
          description?: string;
          category?: string;
          amount_cents?: number;
          currency?: string;
          frequency?: "MONTHLY";
          day_of_month?: number;
          split_rule?: "EQUAL" | "CUSTOM_RATIOS";
          is_active?: boolean;
          next_run_date?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      settlements: {
        Row: {
          id: string;
          group_id: string;
          payer_id: string;
          recipient_id: string;
          amount_cents: number;
          currency: string;
          payment_rail: PaymentRail;
          settlement_handle_id: string | null;
          status?: SettlementStatus;
          confirmed_by?: string | null;
          confirmed_at?: string | null;
          settled_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          payer_id: string;
          recipient_id: string;
          amount_cents: number;
          currency: string;
          payment_rail: PaymentRail;
          settlement_handle_id?: string | null;
          status?: SettlementStatus;
          confirmed_by?: string | null;
          confirmed_at?: string | null;
          settled_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          payer_id?: string;
          recipient_id?: string;
          amount_cents?: number;
          currency?: string;
          payment_rail?: PaymentRail;
          settlement_handle_id?: string | null;
          status?: SettlementStatus;
          confirmed_by?: string | null;
          confirmed_at?: string | null;
          settled_at?: string;
        };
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
        Row: {
          id: string;
          creditor_id: string;
          debtor_id: string;
          group_id: string;
          channel: ReminderChannel;
          sent_at: string;
        };
        Insert: {
          id?: string;
          creditor_id: string;
          debtor_id: string;
          group_id: string;
          channel: ReminderChannel;
          sent_at?: string;
        };
        Update: {
          id?: string;
          creditor_id?: string;
          debtor_id?: string;
          group_id?: string;
          channel?: ReminderChannel;
          sent_at?: string;
        };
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
        Row: {
          id: string;
          group_id: string;
          actor_id: string | null;
          event_type: GroupAuditEventType;
          summary: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          actor_id?: string | null;
          event_type: GroupAuditEventType;
          summary: string;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          group_id?: string;
          actor_id?: string | null;
          event_type?: GroupAuditEventType;
          summary?: string;
          metadata?: Json;
          created_at?: string;
        };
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
        Row: {
          id: string;
          user_id: string;
          group_id: string | null;
          actor_id: string | null;
          expense_id: string | null;
          revision_id: string | null;
          type: NotificationType;
          title: string;
          description: string;
          delta_cents: number | null;
          currency: string | null;
          href: string | null;
          dedupe_key?: string | null;
          is_read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          group_id?: string | null;
          actor_id?: string | null;
          expense_id?: string | null;
          revision_id?: string | null;
          type: NotificationType;
          title: string;
          description: string;
          delta_cents?: number | null;
          currency?: string | null;
          href?: string | null;
          dedupe_key?: string | null;
          is_read?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          group_id?: string | null;
          actor_id?: string | null;
          expense_id?: string | null;
          revision_id?: string | null;
          type?: NotificationType;
          title?: string;
          description?: string;
          delta_cents?: number | null;
          currency?: string | null;
          href?: string | null;
          dedupe_key?: string | null;
          is_read?: boolean;
          created_at?: string;
        };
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
        Returns: Array<{ user_id: string; full_name: string; is_guest: boolean }>;
      };
      claim_group_guest_member: {
        Args: { p_group_id: string; p_guest_user_id: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
