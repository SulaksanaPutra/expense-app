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
  Expense,
  ExpenseInsert,
  ExpenseRevision,
  ExpenseRevisionInsert,
  ExpenseRevisionUpdate,
  ExpenseUpdate,
} from "./expenses";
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
import type { Group, GroupInsert, GroupUpdate } from "./groups";
import type {
  Notification,
  NotificationInsert,
  NotificationUpdate,
} from "./notifications";
import type {
  ReminderLog,
  ReminderLogInsert,
  ReminderLogUpdate,
} from "./reminders";
import type {
  SettlementHandle,
  SettlementHandleInsert,
  SettlementHandleUpdate,
  User,
  UserInsert,
  UserUpdate,
} from "./settings";
import type {
  Settlement,
  SettlementInsert,
  SettlementUpdate,
} from "./settlements";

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
};

export type * from "./index";
