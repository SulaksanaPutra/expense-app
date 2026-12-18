"use client";

import * as React from "react";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupResource } from "@/dto/groups";
import type { ListGroupMembersResponse } from "@/dto/group-members";
import type { GetGroupSettingsResponse } from "@/dto/group-settings";
import { fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";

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
      })
    | null,
) {
  const [membersByGroupId, setMembersByGroupId] = React.useState<
    Record<
      string,
      Array<{
        id: string;
        fullName: string;
        email?: string;
        avatarUrl?: string | null;
        sharePercentage?: number;
        shareUnits?: number;
      }>
    >
  >({});
  const [settingsByGroupId, setSettingsByGroupId] = React.useState<
    Record<
      string,
      { allowAnyMemberAddExpense: boolean; requireReceiptOver100: boolean }
    >
  >({});
  const [loadedGroupId, setLoadedGroupId] = React.useState<string | null>(null);

  const groupId = selectedGroup?.id ?? "";
  const hasProvidedMembers = Boolean(
    selectedGroup?.members && selectedGroup.members.length > 0,
  );
  const hasProvidedSettings =
    selectedGroup?.allowAnyMemberAddExpense !== undefined &&
    selectedGroup?.requireReceiptOver100 !== undefined;

  const needMembers = !hasProvidedMembers && !membersByGroupId[groupId];
  const needSettings = !hasProvidedSettings && !settingsByGroupId[groupId];
  const needsFetch = Boolean(
    open &&
    groupId &&
    typeof fetch === "function" &&
    (needMembers || needSettings),
  );

  React.useEffect(() => {
    if (!needsFetch) return;

    const controller = new AbortController();
    const tasks: Promise<void>[] = [];

    if (needMembers) {
      tasks.push(
        fetchJsonOrEmptyList<ListGroupMembersResponse>(
          `/api/group-members?groupId=${encodeURIComponent(groupId)}`,
          controller.signal,
        )
          .then((payload) => {
            if (controller.signal.aborted || !Array.isArray(payload?.data))
              return;
            const activeMembers: Array<{
              id: string;
              fullName: string;
              email?: string;
              avatarUrl?: string | null;
              sharePercentage?: number;
              shareUnits?: number;
            }> = payload.data
              .filter((m) => m.status === "ACTIVE")
              .map((m) => ({
                id: m.userId,
                fullName: m.user.fullName,
                email: m.user.email,
                avatarUrl: m.user.avatarUrl,
                sharePercentage: m.sharePercentage,
                shareUnits: m.shareUnits,
              }));
            setMembersByGroupId((prev) => ({
              ...prev,
              [groupId]: activeMembers,
            }));
          })
          .catch((err) => {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
              console.error(
                "[useExpenseGroupData] Failed to load members:",
                err,
              );
            }
          }),
      );
    }

    if (needSettings) {
      tasks.push(
        fetchJsonOrNull<GetGroupSettingsResponse>(
          `/api/groups/${encodeURIComponent(groupId)}/settings`,
          controller.signal,
        )
          .then((payload) => {
            if (controller.signal.aborted) return;
            setSettingsByGroupId((prev) => ({
              ...prev,
              [groupId]: payload?.data
                ? {
                    allowAnyMemberAddExpense:
                      payload.data.allowAnyMemberAddExpense,
                    requireReceiptOver100: payload.data.requireReceiptOver100,
                  }
                : {
                    allowAnyMemberAddExpense: true,
                    requireReceiptOver100: false,
                  },
            }));
          })
          .catch((err) => {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
              console.error(
                "[useExpenseGroupData] Failed to load settings:",
                err,
              );
            }
          }),
      );
    }

    void Promise.all(tasks).finally(() => {
      if (!controller.signal.aborted) {
        setLoadedGroupId(groupId);
      }
    });

    return () => controller.abort();
  }, [groupId, needMembers, needSettings, needsFetch]);

  const members = React.useMemo(
    () =>
      hasProvidedMembers
        ? (selectedGroup?.members ?? [])
        : (membersByGroupId[groupId] ?? []),
    [groupId, hasProvidedMembers, membersByGroupId, selectedGroup?.members],
  );

  const fetchedSettings = settingsByGroupId[groupId];

  return {
    members,
    allowAnyMemberAddExpense:
      selectedGroup?.allowAnyMemberAddExpense ??
      fetchedSettings?.allowAnyMemberAddExpense ??
      true,
    requireReceiptOver100:
      selectedGroup?.requireReceiptOver100 ??
      fetchedSettings?.requireReceiptOver100 ??
      false,
    isLoading: needsFetch && loadedGroupId !== groupId,
  };
}
