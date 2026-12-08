"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ShellGroupSummary } from "@/components/shell/types";
import type { ArchiveGroupResource, GroupResource } from "@/dto/groups";
import { toShellGroupSummary } from "@/app/(app)/split-groups/components/group-ui-helpers";
import type {
  GroupViewTab,
  SplitGroupViewModel,
  ToastPayload,
} from "@/app/(app)/split-groups/components/types";

type GroupStatus = GroupResource["status"];

export interface UseGroupsLifecycleParams {
  inspectedArchivedId: string | null;
  setInspectedArchivedId: React.Dispatch<React.SetStateAction<string | null>>;
  setViewTab: React.Dispatch<React.SetStateAction<GroupViewTab>>;
  setDepartedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
  setGroupOverrides: React.Dispatch<
    React.SetStateAction<Record<string, Partial<SplitGroupViewModel>>>
  >;
  archiveTargetGroup: SplitGroupViewModel | null;
  setArchiveTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupViewModel | null>
  >;
  deleteTargetGroup: SplitGroupViewModel | null;
  setDeleteTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupViewModel | null>
  >;
  upsertGroup: (
    group: ShellGroupSummary,
    options?: { activate?: boolean },
  ) => void;
  pushToast: (toast: ToastPayload) => void;
}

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
}: UseGroupsLifecycleParams) {
  const router = useRouter();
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
      const response = await fetch(
        `/api/groups/${encodeURIComponent(archiveTargetGroup.id)}/archive`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        data?: ArchiveGroupResource;
        error?: string;
      };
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
      router.refresh();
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
    inspectedArchivedId,
    pushToast,
    router,
    setArchiveTargetGroup,
    setGroupOverrides,
    setInspectedArchivedId,
    upsertGroup,
  ]);

  const handleRestoreGroup = React.useCallback(
    async (group: SplitGroupViewModel) => {
      if (restoringLockRef.current) return;
      restoringLockRef.current = true;
      setRestoringGroupId(group.id);
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(group.id)}/restore`,
          { method: "POST" },
        );
        const payload = (await response.json().catch(() => ({}))) as {
          data?: ArchiveGroupResource;
          error?: string;
        };
        if (!response.ok || !payload.data) {
          pushToast({
            tone: "error",
            title: "Could not restore group",
            description: payload.error || "Failed to restore group.",
          });
          return;
        }

        const nextStatus: GroupStatus = payload.data.status ?? "ACTIVE";
        setGroupOverrides((prev) => ({
          ...prev,
          [group.id]: {
            ...prev[group.id],
            status: nextStatus,
            archivedAt: null,
          },
        }));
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
        router.refresh();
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
      pushToast,
      router,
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
      const response = await fetch(
        `/api/groups/${encodeURIComponent(deleteTargetGroup.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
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
      if (inspectedArchivedId === deletedId) {
        setInspectedArchivedId(null);
      }
      setDeleteTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Group deleted",
        description: `${deletedName} has been permanently deleted.`,
      });
      router.refresh();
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
    inspectedArchivedId,
    pushToast,
    router,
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
