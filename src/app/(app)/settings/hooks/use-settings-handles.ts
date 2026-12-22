"use client";

import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import * as React from "react";
import { useRouter } from "next/navigation";
import type { ToastItemProps } from "@/components/ui/toast";
import { PROVIDER_LABELS } from "@/app/(app)/settings/utils/constants";
import type {
  DeleteSettlementHandleResponse,
  SettlementHandleResource,
  UpdateSettlementHandleResponse,
} from "@/dto/settlement-handles";

function mergeSavedHandle(
  current: SettlementHandleResource[],
  saved: SettlementHandleResource,
  mode: "add" | "edit",
): SettlementHandleResource[] {
  const normalized = saved.isDefault
    ? current.map((item) => ({ ...item, isDefault: false }))
    : current;
  if (mode === "edit") {
    return normalized.map((item) => (item.id === saved.id ? saved : item));
  }
  return [saved, ...normalized.filter((item) => item.id !== saved.id)];
}

export function useSettingsHandles(
  initialSettlementHandles: SettlementHandleResource[],
  pushToast: (toast: Omit<ToastItemProps, "id">) => void,
) {
  const router = useRouter();
  const [trackedInitialHandles, setTrackedInitialHandles] = React.useState<
    SettlementHandleResource[]
  >(initialSettlementHandles);
  const [settlementHandles, setSettlementHandles] = React.useState<
    SettlementHandleResource[]
  >(initialSettlementHandles);

  if (trackedInitialHandles !== initialSettlementHandles) {
    setTrackedInitialHandles(initialSettlementHandles);
    setSettlementHandles(initialSettlementHandles);
  }
  const [busyHandleId, setBusyHandleId] = React.useState<string | null>(null);
  const [handleModal, setHandleModal] = React.useState<{
    open: boolean;
    mode: "add" | "edit";
    handle: SettlementHandleResource | null;
  }>({
    open: false,
    mode: "add",
    handle: null,
  });
  const isHandleActionBusyRef = React.useRef(false);

  const handleOpenAddHandle = React.useCallback(() => {
    setHandleModal({ open: true, mode: "add", handle: null });
  }, []);

  const handleOpenEditHandle = React.useCallback(
    (item: SettlementHandleResource) => {
      setHandleModal({ open: true, mode: "edit", handle: item });
    },
    [],
  );

  const handleCloseHandleModal = React.useCallback(() => {
    setHandleModal((prev) => ({ ...prev, open: false }));
  }, []);

  const handleHandleSaved = React.useCallback(
    (saved: SettlementHandleResource, mode: "add" | "edit") => {
      setSettlementHandles((prev) => mergeSavedHandle(prev, saved, mode));
      setHandleModal((prev) => ({ ...prev, open: false }));
      pushToast({
        tone: "success",
        title:
          mode === "add"
            ? "Settlement handle added"
            : "Settlement handle updated",
        description: `${PROVIDER_LABELS[saved.provider]} (${saved.handle})${saved.isDefault ? " is now your default payout handle." : " has been saved."}`,
      });
      router.refresh();
    },
    [pushToast, router],
  );

  const handleHandleDeletedFromModal = React.useCallback(
    (deletedId: string) => {
      setSettlementHandles((prev) =>
        prev.filter((item) => item.id !== deletedId),
      );
      setHandleModal((prev) => ({ ...prev, open: false }));
      pushToast({
        tone: "info",
        title: "Settlement handle deleted",
        description: "The payout handle has been removed from your settings.",
      });
      router.refresh();
    },
    [pushToast, router],
  );

  const handleSetDefaultHandle = React.useCallback(
    async (item: SettlementHandleResource) => {
      if (item.isDefault || busyHandleId || isHandleActionBusyRef.current) {
        return;
      }
      isHandleActionBusyRef.current = true;
      setBusyHandleId(item.id);
      try {
        const response = await fetchResponse(
          `/api/settings/handles/${encodeURIComponent(item.id)}/default`,
          { method: "POST" },
        );
        const payload = await parseJsonSafe<
          Partial<UpdateSettlementHandleResponse> & { error?: string }
        >(response, {});
        if (!response.ok || !payload.data) {
          pushToast({
            tone: "error",
            title: "Could not update default handle",
            description: extractApiErrorMessage(
              payload,
              "Unable to set default handle. Please try again.",
            ),
          });
          return;
        }
        const updated = payload.data;
        setSettlementHandles((prev) =>
          prev.map((entry) =>
            entry.id === updated.id ? updated : { ...entry, isDefault: false },
          ),
        );
        pushToast({
          tone: "success",
          title: "Default handle updated",
          description: `${PROVIDER_LABELS[updated.provider]} (${updated.handle}) is now your default settlement handle.`,
        });
        router.refresh();
      } catch (err) {
        pushToast({
          tone: "error",
          title: "Network error",
          description:
            err instanceof Error && err.message
              ? err.message
              : "Unable to update default handle. Please try again.",
        });
      } finally {
        isHandleActionBusyRef.current = false;
        setBusyHandleId(null);
      }
    },
    [busyHandleId, pushToast, router],
  );

  const handleDeleteHandleFromMenu = React.useCallback(
    async (item: SettlementHandleResource) => {
      if (busyHandleId || isHandleActionBusyRef.current) {
        return;
      }
      isHandleActionBusyRef.current = true;
      setBusyHandleId(item.id);
      try {
        const response = await fetchResponse(
          `/api/settings/handles/${encodeURIComponent(item.id)}`,
          { method: "DELETE" },
        );
        const payload = await parseJsonSafe<
          Partial<DeleteSettlementHandleResponse> & { error?: string }
        >(response, {});
        if (!response.ok || !payload.data?.deletedHandleId) {
          pushToast({
            tone: "error",
            title: "Could not delete handle",
            description: extractApiErrorMessage(
              payload,
              "Unable to delete handle. Please try again.",
            ),
          });
          return;
        }
        const deletedId = payload.data.deletedHandleId;
        setSettlementHandles((prev) =>
          prev.filter((entry) => entry.id !== deletedId),
        );
        pushToast({
          tone: "info",
          title: "Settlement handle deleted",
          description: `Removed ${PROVIDER_LABELS[item.provider]} (${item.handle}).`,
        });
        router.refresh();
      } catch (err) {
        pushToast({
          tone: "error",
          title: "Network error",
          description:
            err instanceof Error && err.message
              ? err.message
              : "Unable to delete settlement handle. Please try again.",
        });
      } finally {
        isHandleActionBusyRef.current = false;
        setBusyHandleId(null);
      }
    },
    [busyHandleId, pushToast, router],
  );

  return {
    settlementHandles,
    busyHandleId,
    handleModal,
    handleOpenAddHandle,
    handleOpenEditHandle,
    handleCloseHandleModal,
    handleHandleSaved,
    handleHandleDeletedFromModal,
    handleSetDefaultHandle,
    handleDeleteHandleFromMenu,
  };
}
