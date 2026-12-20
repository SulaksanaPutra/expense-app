import type { GroupResource } from "@/dto/groups";
import type { ShellMembershipResource } from "@/dto/shell";

export interface GroupStateContextValue {
  groups: Array<{
    id: string;
    name: string;
    status: GroupResource["status"];
    groupType: GroupResource["groupType"];
    baseCurrency: string;
    slug?: string;
    category?: GroupResource["category"];
    splitMode?: GroupResource["splitMode"];
    currentUserRole?: GroupResource["currentUserRole"];
    operationalBudgetCents?: number | null;
    billingCycleAnchorDay?: number;
    cycleResetDay?: number;
    tripAutoArchiveEnabled?: boolean;
    tripAutoArchiveDays?: number;
    residentialLeasePromptEnabled?: boolean;
    zeroBalanceSince?: string | null;
    leasePromptSnoozedUntil?: string | null;
    archivedAt?: string | null;
    archivedBy?: string | null;
    inviteToken?: string;
    inviteTokenVersion?: number;
    createdBy?: string | null;
    createdAt?: string;
    updatedAt?: string;
    currentUserStatus?: ShellMembershipResource["status"] | null;
    activeSplitCount?: number;
    members?: Array<{
      id: string;
      fullName: string;
      email?: string;
      avatarUrl?: string | null;
      sharePercentage?: number;
      shareUnits?: number;
    }>;
    allowAnyMemberAddExpense?: boolean;
    requireReceiptOver100?: boolean;
  }>;
  activeGroups: GroupStateContextValue["groups"];
  archivedGroupIds: string[];
  activeGroupId: string;
  activeGroup: GroupStateContextValue["groups"][number] | null;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  setActiveGroup: (groupId: string) => void;
  mergeGroupPatch: (
    groupId: string,
    patch: Partial<GroupStateContextValue["groups"][number]>,
  ) => void;
  upsertGroupInCache: (
    group: GroupStateContextValue["groups"][number],
    options?: { activate?: boolean },
  ) => void;
  removeGroupFromCache: (groupId: string) => void;
  invalidateGroup: (groupId?: string) => Promise<void>;
  invalidateGroupMetrics: (groupId?: string, cycle?: string) => Promise<void>;
}
