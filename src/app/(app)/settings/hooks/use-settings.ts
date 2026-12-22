"use client";

import { formatNumberEnUs } from "@/utils/money";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useOptionalToast, type ToastItemProps } from "@/components/ui/toast";
import { useActiveGroup } from "@/components/shell/active-group-context";
import type { ListExpenseReportsResponse } from "@/dto/expense-reports";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type {
  NotificationPrefsResource,
  UpdateUserSettingsRequest,
  UpdateUserSettingsResponse,
  UserSettingResource,
} from "@/dto/user-settings";
import { downloadExpensesReport, mapReportToExportRow } from "@/utils/export";
import {
  extractApiErrorMessage,
  fetchJsonOrEmptyList,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import { useSettingsHandles } from "./use-settings-handles";

export function useSettings({
  initialUserSettings,
  initialSettlementHandles,
}: {
  initialUserSettings: UserSettingResource;
  initialSettlementHandles: SettlementHandleResource[];
}) {
  const router = useRouter();
  const { groups, updateUserPreferences } = useActiveGroup();

  const [savedSettings, setSavedSettings] =
    React.useState<UserSettingResource>(initialUserSettings);
  const [autoIncludeInExpenses, setAutoIncludeInExpenses] = React.useState(
    initialUserSettings.autoIncludeInExpenses,
  );
  const [notificationPrefs, setNotificationPrefs] =
    React.useState<NotificationPrefsResource>(
      initialUserSettings.notificationPrefs,
    );

  const [isSaving, setIsSaving] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [toasts, setToasts] = React.useState<ToastItemProps[]>([]);
  const toastCounterRef = React.useRef(0);
  const settingsHeadingRef = React.useRef<HTMLHeadingElement>(null);
  const isSavingRef = React.useRef(false);

  const toastContext = useOptionalToast();
  const pushToast = React.useCallback(
    (toast: Omit<ToastItemProps, "id">) => {
      if (toastContext) {
        toastContext.pushToast(toast);
        return;
      }
      toastCounterRef.current += 1;
      setToasts((prev) => [
        ...prev,
        { ...toast, id: `settings-toast-${toastCounterRef.current}` },
      ]);
    },
    [toastContext],
  );

  const dismissToast = React.useCallback(
    (id: string) => {
      if (toastContext) {
        toastContext.dismissToast(id);
        return;
      }
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [toastContext],
  );

  const handlesState = useSettingsHandles(initialSettlementHandles, pushToast);

  const updateNotificationPref = React.useCallback(
    <K extends keyof NotificationPrefsResource>(
      key: K,
      value: NotificationPrefsResource[K],
    ) => {
      setNotificationPrefs((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const isDirty = React.useMemo(() => {
    const savedPrefs = savedSettings.notificationPrefs;
    return (
      autoIncludeInExpenses !== savedSettings.autoIncludeInExpenses ||
      notificationPrefs.newExpenseAdded !== savedPrefs.newExpenseAdded ||
      notificationPrefs.settlementRecorded !== savedPrefs.settlementRecorded ||
      notificationPrefs.cycleCloseReminder !== savedPrefs.cycleCloseReminder ||
      notificationPrefs.monthlySummaryDigest !==
        savedPrefs.monthlySummaryDigest ||
      notificationPrefs.smsNudgesOptIn !== savedPrefs.smsNudgesOptIn ||
      notificationPrefs.autoSettlementReminders !==
        savedPrefs.autoSettlementReminders ||
      notificationPrefs.defaultSplitMethod !== savedPrefs.defaultSplitMethod
    );
  }, [autoIncludeInExpenses, notificationPrefs, savedSettings]);

  const handleDiscardChanges = React.useCallback(() => {
    setSaveError(null);
    setAutoIncludeInExpenses(savedSettings.autoIncludeInExpenses);
    setNotificationPrefs(savedSettings.notificationPrefs);
    settingsHeadingRef.current?.focus();
    pushToast({
      tone: "info",
      title: "Changes discarded",
      description: "Reverted all preferences to your last saved settings.",
    });
  }, [pushToast, savedSettings]);

  const handleSaveChanges = React.useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (isSavingRef.current) {
        return;
      }
      setSaveError(null);
      isSavingRef.current = true;
      setIsSaving(true);

      const requestBody: UpdateUserSettingsRequest = {
        autoIncludeInExpenses,
        notificationPrefs,
      };

      try {
        const response = await fetchResponse("/api/settings/user", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });
        const payload = await parseJsonSafe<
          Partial<UpdateUserSettingsResponse> & { error?: string }
        >(response, {});

        if (!response.ok || !payload.data) {
          setSaveError(
            extractApiErrorMessage(
              payload,
              "Unable to save settings. Please try again.",
            ),
          );
          return;
        }

        const saved = payload.data;
        setSavedSettings(saved);
        setAutoIncludeInExpenses(saved.autoIncludeInExpenses);
        setNotificationPrefs(saved.notificationPrefs);
        updateUserPreferences({
          autoIncludeInExpenses: saved.autoIncludeInExpenses,
          defaultSplitMethod: saved.notificationPrefs.defaultSplitMethod,
        });
        settingsHeadingRef.current?.focus();
        pushToast({
          tone: "success",
          title: "Settings saved",
          description:
            "Your split defaults and notification preferences have been updated.",
        });
        router.refresh();
      } catch (err) {
        setSaveError(
          err instanceof Error && err.message
            ? err.message
            : "Network error while saving settings. Please try again.",
        );
      } finally {
        isSavingRef.current = false;
        setIsSaving(false);
      }
    },
    [
      autoIncludeInExpenses,
      notificationPrefs,
      pushToast,
      router,
      updateUserPreferences,
    ],
  );

  const handleExport = React.useCallback(
    async (format: "csv" | "json") => {
      if (isExporting) return;
      setIsExporting(true);
      try {
        const payload = await fetchJsonOrEmptyList<
          Partial<ListExpenseReportsResponse> & {
            data: ListExpenseReportsResponse["data"];
          }
        >("/api/expenses/report", {
          method: "GET",
        });

        if (!Array.isArray(payload.data) || payload.data.length === 0) {
          pushToast({
            tone: "info",
            title: "Nothing to export",
            description: "No matching expenses found for this period.",
          });
          return;
        }

        const groupNameById = new Map(
          (groups ?? []).map((group) => [group.id, group.name]),
        );
        const rows = payload.data.map((row) =>
          mapReportToExportRow(row, groupNameById),
        );
        downloadExpensesReport({
          scopeLabel: "all-groups",
          cycleSlug: "archive",
          expenses: rows,
          format,
          filename: `ledgersplit-export.${format}`,
        });

        pushToast({
          tone: "success",
          title: `${format.toUpperCase()} export started`,
          description: payload.meta?.truncated
            ? `Downloaded the latest ${formatNumberEnUs(payload.meta.limit)} ledger entries across all split groups.`
            : "Downloading full ledger history across all split groups.",
        });
      } catch (err) {
        pushToast({
          tone: "error",
          title: "Export failed",
          description:
            err instanceof Error && err.message
              ? err.message
              : "Network error while exporting ledger history.",
        });
      } finally {
        setIsExporting(false);
      }
    },
    [groups, isExporting, pushToast],
  );

  return {
    settingsHeadingRef,
    autoIncludeInExpenses,
    setAutoIncludeInExpenses,
    notificationPrefs,
    updateNotificationPref,
    ...handlesState,
    isDirty,
    isSaving,
    isExporting,
    saveError,
    toasts,
    pushToast,
    dismissToast,
    handleDiscardChanges,
    handleSaveChanges,
    handleExport,
  };
}
