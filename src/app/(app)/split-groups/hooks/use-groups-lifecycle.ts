"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOptionalGroupState } from "@/components/shared/group-state-provider";
import type { ArchiveGroupResource, GroupResource } from "@/dto/groups";
import { invalidateGroupDomain } from "@/lib/query/group-keys";
import { toShellGroupSummary } from "@/app/(app)/split-groups/utils/group-ui-helpers";
import { parseJsonSafe, fetchResponse} from "@/utils/http";

export function useGroupsLifecycle({
  inspectedArchivedId,
  setInspectedArchivedId,
  setViewTab,
  setDepartedGroupIds,
  setGroupOverrides,
  archiveTargetGroup,
  setArchiveTargetGroup,
  deleteTargetGroup,
  setDeleteTargetGroup,
  upsertGroup,
  pushToast,
}: {
  inspectedArchivedId: string | null;
  setInspectedArchivedId: React.Dispatch<React.SetStateAction<string | null>>;
  setViewTab: React.Dispatch<React.SetStateAction<"active" | "archived">>;
  setDepartedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
  setGroupOverrides: React.Dispatch<
    React.SetStateAction<
      Record<
        string,
        Partial<
          ReturnType<typeof composeSplitGroupViewModel> & {
            isCurrentCycleClosed?: boolean;
            auditLogs?: GroupAuditLogResource[];
          }
        >
      >
    >
  >;
  archiveTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  setArchiveTargetGroup: React.Dispatch<
    React.SetStateAction<
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null
    >
  >;
  deleteTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  setDeleteTargetGroup: React.Dispatch<
    React.SetStateAction<
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null
    >
  >;
  upsertGroup: (
    group: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    },
    options?: { activate?: boolean },
  ) => void;
  pushToast: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}) {
  const queryClient = useQueryClient();
  const groupState = useOptionalGroupState();
  const [lifecycleLoading, setLifecycleLoading] = React.useState(false);
  const [restoringGroupId, setRestoringGroupId] = React.useState<string | null>(
    null,
  );
  const lockRef = React.useRef(false);
  const restoringLockRef = React.useRef(false);

  const handleArchiveGroupConfirm = React.useCallback(async () => {
    if (!archiveTargetGroup || lockRef.current) return;
    lockRef.current = true;
    setLifecycleLoading(true);
    try {
      const response = await fetchResponse(
        `/api/groups/${encodeURIComponent(archiveTargetGroup.id)}/archive`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const payload = await parseJsonSafe<{
        data?: ArchiveGroupResource;
        error?: string;
      }>(response, {}, "use-groups-lifecycle:archive");
      if (!response.ok || !payload.data) {
        pushToast({
          tone: "error",
          title: "Could not archive group",
          description: payload.error || "Failed to archive group.",
        });
        return;
      }

      const archivedId = archiveTargetGroup.id;
      const archivedName = archiveTargetGroup.name;
      const archivedAt = payload.data.archivedAt ?? new Date().toISOString();
      setGroupOverrides((prev) => ({
        ...prev,
        [archivedId]: {
          ...prev[archivedId],
          status: "ARCHIVED",
          archivedAt,
        },
      }));
      groupState?.mergeGroupPatch(archivedId, {
        status: "ARCHIVED",
        archivedAt,
      });
      upsertGroup({
        ...toShellGroupSummary(archiveTargetGroup),
        status: "ARCHIVED",
      });
      if (inspectedArchivedId === archivedId) {
        setInspectedArchivedId(null);
      }
      setArchiveTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Group archived",
        description: `${archivedName} is now read-only under Archived.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: archivedId,
        scope: "all",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Network error",
        description:
          err instanceof Error
            ? err.message
            : "Unable to archive group. Please try again.",
      });
    } finally {
      lockRef.current = false;
      setLifecycleLoading(false);
    }
  }, [
    archiveTargetGroup,
    groupState,
    inspectedArchivedId,
    pushToast,
    queryClient,
    setArchiveTargetGroup,
    setGroupOverrides,
    setInspectedArchivedId,
    upsertGroup,
  ]);

  const handleRestoreGroup = React.useCallback(
    async (
      group: ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      },
    ) => {
      if (restoringLockRef.current) return;
      restoringLockRef.current = true;
      setRestoringGroupId(group.id);
      try {
        const response = await fetchResponse(
          `/api/groups/${encodeURIComponent(group.id)}/restore`,
          { method: "POST" },
        );
        const payload = await parseJsonSafe<{
          data?: ArchiveGroupResource;
          error?: string;
        }>(response, {}, "use-groups-lifecycle:restore");
        if (!response.ok || !payload.data) {
          pushToast({
            tone: "error",
            title: "Could not restore group",
            description: payload.error || "Failed to restore group.",
          });
          return;
        }

        const nextStatus: GroupResource["status"] =
          payload.data.status ?? "ACTIVE";
        setGroupOverrides((prev) => ({
          ...prev,
          [group.id]: {
            ...prev[group.id],
            status: nextStatus,
            archivedAt: null,
          },
        }));
        groupState?.mergeGroupPatch(group.id, {
          status: nextStatus,
          archivedAt: null,
        });
        upsertGroup(
          { ...toShellGroupSummary(group), status: nextStatus },
          { activate: true },
        );
        setInspectedArchivedId(null);
        setViewTab("active");
        pushToast({
          tone: "success",
          title: "Group restored",
          description: `${group.name} is active again.`,
        });
        void invalidateGroupDomain(queryClient, {
          groupId: group.id,
          scope: "all",
        });
      } catch (err) {
        pushToast({
          tone: "error",
          title: "Network error",
          description:
            err instanceof Error
              ? err.message
              : "Unable to restore group. Please try again.",
        });
      } finally {
        restoringLockRef.current = false;
        setRestoringGroupId(null);
      }
    },
    [
      groupState,
      pushToast,
      queryClient,
      setGroupOverrides,
      setInspectedArchivedId,
      setViewTab,
      upsertGroup,
    ],
  );

  const handleDeleteGroupConfirm = React.useCallback(async () => {
    if (!deleteTargetGroup || lockRef.current) return;
    lockRef.current = true;
    setLifecycleLoading(true);
    try {
      const response = await fetchResponse(
        `/api/groups/${encodeURIComponent(deleteTargetGroup.id)}`,
        { method: "DELETE" },
      );
      const payload = await parseJsonSafe<{
        error?: string;
      }>(response, {}, "use-groups-lifecycle:delete");
      if (!response.ok) {
        pushToast({
          tone: "error",
          title: "Could not delete group",
          description: payload.error || "Failed to permanently delete group.",
        });
        return;
      }

      const deletedId = deleteTargetGroup.id;
      const deletedName = deleteTargetGroup.name;
      setDepartedGroupIds((prev) =>
        prev.includes(deletedId) ? prev : [...prev, deletedId],
      );
      groupState?.removeGroupFromCache(deletedId);
      if (inspectedArchivedId === deletedId) {
        setInspectedArchivedId(null);
      }
      setDeleteTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Group deleted",
        description: `${deletedName} has been permanently deleted.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: deletedId,
        scope: "all",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Network error",
        description:
          err instanceof Error
            ? err.message
            : "Unable to delete group. Please try again.",
      });
    } finally {
      lockRef.current = false;
      setLifecycleLoading(false);
    }
  }, [
    deleteTargetGroup,
    groupState,
    inspectedArchivedId,
    pushToast,
    queryClient,
    setDeleteTargetGroup,
    setDepartedGroupIds,
    setInspectedArchivedId,
  ]);

  return {
    lifecycleLoading,
    restoringGroupId,
    handleArchiveGroupConfirm,
    handleRestoreGroup,
    handleDeleteGroupConfirm,
  };
}
