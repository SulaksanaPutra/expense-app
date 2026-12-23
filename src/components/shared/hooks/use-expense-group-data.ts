"use client";

import { groupKeys } from "@/utils/query-keys";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupResource } from "@/dto/groups";
import type { ListGroupMembersResponse } from "@/dto/group-members";
import type { GetGroupSettingsResponse } from "@/dto/group-settings";
import { fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";

const GROUP_DATA_STALE_TIME_MS = 60 * 1000;

export function useExpenseGroupData(
  open: boolean,
  selectedGroup:
    | ((Pick<
        GroupResource,
        "id" | "name" | "status" | "groupType" | "baseCurrency"
      > &
        Partial<
          Pick<
            GroupResource,
            "slug" | "category" | "splitMode" | "currentUserRole"
          >
        > & {
          currentUserStatus?: ShellMembershipResource["status"] | null;
          activeSplitCount: number;
        }) & {
        members?: {
          id: string;
          fullName: string;
          email?: string;
          avatarUrl?: string | null;
          sharePercentage?: number;
          shareUnits?: number;
        }[];
        allowAnyMemberAddExpense?: boolean;
        requireReceiptOver100?: boolean;
      })
    | null,
) {
  const groupId = selectedGroup?.id ?? "";
  const hasProvidedMembers = Boolean(
    selectedGroup?.members && selectedGroup.members.length > 0,
  );
  const hasProvidedSettings =
    selectedGroup?.allowAnyMemberAddExpense !== undefined &&
    selectedGroup?.requireReceiptOver100 !== undefined;

  const canFetch = Boolean(open && groupId && typeof fetch === "function");
  const shouldFetchMembers = canFetch && !hasProvidedMembers;
  const shouldFetchSettings = canFetch && !hasProvidedSettings;

  const membersQuery = useQuery<
    {
      id: string;
      fullName: string;
      email?: string;
      avatarUrl?: string | null;
      sharePercentage?: number;
      shareUnits?: number;
    }[]
  >({
    queryKey: groupKeys.members(groupId),
    enabled: shouldFetchMembers,
    staleTime: GROUP_DATA_STALE_TIME_MS,
    queryFn: async ({ signal }) => {
      try {
        const payload = await fetchJsonOrEmptyList<ListGroupMembersResponse>(
          `/api/group-members?groupId=${encodeURIComponent(groupId)}`,
          signal,
        );
        if (!Array.isArray(payload?.data)) return [];
        return payload.data
          .filter((m) => m.status === "ACTIVE")
          .map((m) => ({
            id: m.userId,
            fullName: m.user.fullName,
            email: m.user.email,
            avatarUrl: m.user.avatarUrl,
            sharePercentage: m.sharePercentage,
            shareUnits: m.shareUnits,
          }));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        console.error("[useExpenseGroupData] Failed to load members:", err);
        return [];
      }
    },
  });

  const settingsQuery = useQuery<{
    allowAnyMemberAddExpense: boolean;
    requireReceiptOver100: boolean;
  }>({
    queryKey: groupKeys.settings(groupId),
    enabled: shouldFetchSettings,
    staleTime: GROUP_DATA_STALE_TIME_MS,
    queryFn: async ({ signal }) => {
      try {
        const payload = await fetchJsonOrNull<GetGroupSettingsResponse>(
          `/api/groups/${encodeURIComponent(groupId)}/settings`,
          signal,
        );
        return payload?.data
          ? {
              allowAnyMemberAddExpense: payload.data.allowAnyMemberAddExpense,
              requireReceiptOver100: payload.data.requireReceiptOver100,
            }
          : {
              allowAnyMemberAddExpense: true,
              requireReceiptOver100: false,
            };
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        console.error("[useExpenseGroupData] Failed to load settings:", err);
        return {
          allowAnyMemberAddExpense: true,
          requireReceiptOver100: false,
        };
      }
    },
  });

  const members = React.useMemo(
    () =>
      hasProvidedMembers
        ? (selectedGroup?.members ?? [])
        : (membersQuery.data ?? []),
    [hasProvidedMembers, membersQuery.data, selectedGroup?.members],
  );

  const isLoadingMembers = shouldFetchMembers && membersQuery.isPending;

  return {
    members,
    allowAnyMemberAddExpense:
      selectedGroup?.allowAnyMemberAddExpense ??
      settingsQuery.data?.allowAnyMemberAddExpense ??
      true,
    requireReceiptOver100:
      selectedGroup?.requireReceiptOver100 ??
      settingsQuery.data?.requireReceiptOver100 ??
      false,
    isLoadingMembers,
    isLoading:
      (shouldFetchMembers && membersQuery.isLoading) ||
      (shouldFetchSettings && settingsQuery.isLoading),
  };
}
