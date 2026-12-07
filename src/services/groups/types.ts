import type {
  GroupCategory,
  GroupStatus,
  GroupType,
  MemberRole,
  MemberStatus,
  SplitMode,
} from "@/types/database";
import type {
  GroupMemberResource,
  GroupResource,
  ListGroupsOutput,
} from "@/dto/groups";

export interface ShellGroupMember {
  id: string;
  name: string;
  src?: string | null;
  initials?: string;
  sharePercentage?: number;
  shareUnits?: number;
}

export interface ShellGroupSummary {
  id: string;
  name: string;
  slug?: string;
  status: GroupStatus;
  groupType: GroupType;
  category?: GroupCategory;
  baseCurrency: string;
  defaultSplitMode?: SplitMode;
  simplifyDebts?: boolean;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  currentUserRole?: MemberRole | null;
  currentUserStatus?: MemberStatus | null;
  activeSplitCount: number;
  members: ShellGroupMember[];
}

export interface CreateGroupInput {
  name: string;
  category: GroupCategory;
  group_type: GroupType;
  base_currency: string;
  default_split_mode: SplitMode;
  operational_budget_cents: number | null;
  billing_cycle_anchor_day: number;
  lease_end_date: string | null;
  member_emails: string[];
  guest_names?: string[];
}

export interface GroupAllocationInput {
  user_id: string;
  share_percentage?: number;
  share_units?: number;
}

export interface UpdateGroupInput {
  name?: string;
  category?: GroupCategory;
  base_currency?: string;
  default_split_mode?: SplitMode;
  cycle_reset_day?: number;
  auto_settle_on_reset?: boolean;
  allow_any_member_add_expense?: boolean;
  require_receipt_over_100?: boolean;
  send_cycle_close_reminders?: boolean;
  allocations?: GroupAllocationInput[];
  add_member_emails?: string[];
  remove_member_ids?: string[];
}

export type SplitGroupMemberDetail = GroupMemberResource;

export type SplitGroupDetail = GroupResource;

export interface SplitGroupsPageData extends ListGroupsOutput {
  defaultCurrency?: string;
  loadError: string | null;
}
