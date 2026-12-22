import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupMemberResource } from "@/dto/group-members";
import type {
  CreateGroupRequest,
  CreateGroupResponse,
  GroupResource,
  UpdateGroupRequest,
  UpdateGroupResponse,
} from "@/dto/groups";
import { SUPPORTED_CURRENCIES } from "@/utils/money";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { SelectOptionProps } from "@/components/ui/select";

export const SPLIT_METHOD_OPTIONS: Array<
  SegmentedOptionProps<"EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM">
> = [
  { value: "EQUAL", label: "Equal" },
  { value: "PERCENTAGE", label: "Percent" },
  { value: "SHARES", label: "Shares" },
  { value: "CUSTOM", label: "Exact" },
];

export const CURRENCY_OPTIONS: SelectOptionProps[] = SUPPORTED_CURRENCIES.map(
  (c) => ({
    value: c.code,
    label: c.label,
  }),
);

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

export function resolveGroupCategory(
  group: Pick<GroupResource, "category" | "groupType">,
): GroupResource["category"] {
  if (group.category) return group.category;
  if (group.groupType === "TRIP") return "TRIP";
  if (group.groupType === "RESIDENTIAL") return "HOME";
  return "OTHER";
}

export function normalizeSplitMethod(
  mode?: GroupResource["splitMode"],
): "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM" {
  if (mode === "PERCENTAGE") return "PERCENTAGE";
  if (mode === "SHARES") return "SHARES";
  if (mode === "CUSTOM") return "CUSTOM";
  return "EQUAL";
}

export function toShellGroupSummary(
  group: GroupResource,
  members?: readonly GroupMemberResource[],
): (Pick<
  GroupResource,
  "id" | "name" | "status" | "groupType" | "baseCurrency"
> &
  Partial<
    Pick<GroupResource, "slug" | "category" | "splitMode" | "currentUserRole">
  > & {
    currentUserStatus?: ShellMembershipResource["status"] | null;
    activeSplitCount: number;
  }) & {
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
} {
  const activeMembers = (members ?? []).filter((m) => m.status === "ACTIVE");
  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    status: group.status,
    groupType: group.groupType,
    category: group.category,
    baseCurrency: group.baseCurrency,
    splitMode: group.splitMode,
    currentUserRole: group.currentUserRole,
    currentUserStatus:
      members?.find((m) => m.isCurrentUser)?.status ?? "ACTIVE",
    activeSplitCount: activeMembers.length,
    ...(members
      ? {
          members: activeMembers.map((m) => ({
            id: m.userId,
            fullName: m.user.fullName,
            email: m.user.email,
            avatarUrl: m.user.avatarUrl,
            sharePercentage: m.sharePercentage,
            shareUnits: m.shareUnits,
          })),
        }
      : {}),
  };
}

export async function dispatchGroupInvites(
  groupId: string,
  emails: readonly string[],
): Promise<string[]> {
  const invited: string[] = [];
  for (const email of emails) {
    const res = await fetchResponse("/api/group-invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId, email }),
    });
    if (res.ok) {
      invited.push(email);
    }
  }
  return invited;
}

export async function dispatchMemberRemovals(
  groupId: string,
  memberIds: readonly string[],
): Promise<string[]> {
  const removed: string[] = [];
  for (const userId of memberIds) {
    const res = await fetchResponse(
      `/api/group-members/${encodeURIComponent(userId)}?groupId=${encodeURIComponent(groupId)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      removed.push(userId);
    }
  }
  return removed;
}

export async function submitCreateGroup(params: {
  name: string;
  category: GroupResource["category"];
  splitMode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
  baseCurrency: string;
  addedEmails: string[];
  addedGuests: string[];
  idempotencyKey: string;
}): Promise<{ ok: true; group: GroupResource } | { ok: false; error: string }> {
  const body: CreateGroupRequest = {
    name: params.name,
    category: params.category,
    splitMode: params.splitMode,
    baseCurrency: params.baseCurrency,
    operationalBudgetCents: null,
    billingCycleAnchorDay: 1,
    memberEmails: params.addedEmails,
    ...(params.addedGuests.length > 0
      ? { guestNames: params.addedGuests }
      : {}),
  };
  const response = await fetchResponse("/api/groups", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": params.idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  const payload = await parseJsonSafe<
    Partial<CreateGroupResponse> & { error?: string }
  >(response, {});
  if (!response.ok || !payload.data) {
    return {
      ok: false,
      error: extractApiErrorMessage(
        payload,
        "Could not create split group. Please try again.",
      ),
    };
  }
  if (params.addedEmails.length > 0) {
    await dispatchGroupInvites(payload.data.id, params.addedEmails);
  }
  return { ok: true, group: payload.data };
}

export async function submitUpdateGroup(params: {
  groupId: string;
  name: string;
  category: GroupResource["category"];
  splitMode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
  baseCurrency: string;
  addedEmails: string[];
  removedMemberIds: string[];
}): Promise<
  | {
      ok: true;
      group: GroupResource;
      invitedEmails: string[];
      removedMemberIds: string[];
    }
  | { ok: false; error: string }
> {
  const body: Omit<UpdateGroupRequest, "groupId"> = {
    name: params.name,
    category: params.category,
    splitMode: params.splitMode,
    baseCurrency: params.baseCurrency,
  };
  const response = await fetchResponse(
    `/api/groups/${encodeURIComponent(params.groupId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const payload = await parseJsonSafe<
    Partial<UpdateGroupResponse> & { error?: string }
  >(response, {});
  if (!response.ok || !payload.data) {
    return {
      ok: false,
      error: extractApiErrorMessage(
        payload,
        "Could not update split group. Please try again.",
      ),
    };
  }
  const [invitedEmails, removedMemberIds] = await Promise.all([
    params.addedEmails.length > 0
      ? dispatchGroupInvites(params.groupId, params.addedEmails)
      : Promise.resolve<string[]>([]),
    params.removedMemberIds.length > 0
      ? dispatchMemberRemovals(params.groupId, params.removedMemberIds)
      : Promise.resolve<string[]>([]),
  ]);
  return {
    ok: true,
    group: payload.data,
    invitedEmails,
    removedMemberIds,
  };
}
