"use client";

import * as React from "react";
import { ToastContainer } from "@/components/ui/toast";
import { useOptionalActiveGroup } from "@/components/shell/active-group-context";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import { useIsDesktop } from "@/components/shell/hooks/use-is-desktop";
import { DesktopSettingsView } from "@/app/(app)/settings/components/desktop-settings-view";
import { MobileSettingsView } from "@/app/(app)/settings/components/mobile-settings-view";
import { SettlementHandleModal } from "@/app/(app)/settings/components/settlement-handle-modal";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { computeAccountBalances } from "@/app/(app)/settings/utils/constants";
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type { UserSettingResource } from "@/dto/user-settings";
import { useSettings } from "@/app/(app)/settings/hooks/use-settings";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const MAX_SNAPSHOT_ENTITIES = 50;

export interface SettingsClientProps {
  profileSummary: {
    id: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    displayCurrency: string;
    personalShareCapCents: number | null;
  };
  initialUserSettings: UserSettingResource;
  initialSettlementHandles: SettlementHandleResource[];
  accountStatus: ReturnType<typeof computeAccountBalances>;
  initialSecurity: SecuritySessionsResource;
  groupCount: number;
}

export function SettingsClient({
  profileSummary,
  initialUserSettings,
  initialSettlementHandles,
  accountStatus,
  initialSecurity,
  groupCount,
}: SettingsClientProps) {
  const isDesktop = useIsDesktop();
  const shell = useOptionalActiveGroup();
  const {
    settingsHeadingRef,
    autoIncludeInExpenses,
    setAutoIncludeInExpenses,
    notificationPrefs,
    updateNotificationPref,
    settlementHandles,
    busyHandleId,
    handleModal,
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
    handleOpenAddHandle,
    handleOpenEditHandle,
    handleCloseHandleModal,
    handleHandleSaved,
    handleHandleDeletedFromModal,
    handleSetDefaultHandle,
    handleDeleteHandleFromMenu,
  } = useSettings({
    initialUserSettings,
    initialSettlementHandles,
  });

  const normalizedActiveGroupId =
    !shell?.activeGroupId || shell.activeGroupId === ALL_GROUPS_VALUE
      ? null
      : shell.activeGroupId;
  const settingsSnapshot = React.useMemo<HelperPageSnapshotRequest>(
    () => ({
      pageId: "settings",
      pathname: "/settings",
      activeGroupId: normalizedActiveGroupId,
      activeGroupName: shell?.activeGroup?.name ?? null,
      activeGroupStatus: shell?.activeGroup?.status ?? null,
      currentUserRole: shell?.activeGroup?.currentUserRole ?? null,
      cycleSlug: shell?.cycle ?? null,
      currency: profileSummary.displayCurrency,
      isCycleLocked: false,
      visibleKpis: [
        {
          label: "Personal Share Cap",
          value:
            profileSummary.personalShareCapCents !== null
              ? formatMinorUnits(
                  profileSummary.personalShareCapCents,
                  profileSummary.displayCurrency,
                )
              : "Not set",
        },
        {
          label: "Settlement Handles",
          value: String(settlementHandles.length),
        },
        {
          label: "Active Groups",
          value: String(groupCount),
        },
        {
          label: "Auto-Include in Expenses",
          value: autoIncludeInExpenses ? "Enabled" : "Disabled",
        },
        {
          label: "Unsaved Changes",
          value: isDirty ? "Yes" : "No",
        },
      ],
      activeFilterSummary: isDirty ? "Unsaved settings changes" : null,
      groups: (shell?.groups ?? [])
        .filter((group) => group.name.trim().length > 0)
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((group) => ({
          id: group.id,
          name: group.name.trim(),
          status: group.status,
        })),
      settlementHandles: settlementHandles
        .filter((item) => item.handle.trim().length > 0)
        .slice(0, MAX_SNAPSHOT_ENTITIES)
        .map((item) => ({
          id: item.id,
          handle: item.handle.trim(),
          provider: item.provider,
        })),
    }),
    [
      autoIncludeInExpenses,
      groupCount,
      isDirty,
      normalizedActiveGroupId,
      profileSummary.displayCurrency,
      profileSummary.personalShareCapCents,
      settlementHandles,
      shell?.activeGroup?.currentUserRole,
      shell?.activeGroup?.name,
      shell?.activeGroup?.status,
      shell?.cycle,
      shell?.groups,
    ],
  );
  usePublishPageSnapshot(settingsSnapshot);

  return (
    <>
      <form
        id="settings-page"
        data-testid="settings-page"
        onSubmit={handleSaveChanges}
        noValidate
        className="flex flex-col gap-6 pb-8"
      >
        {!isDesktop ? (
          <MobileSettingsView
            headingRef={settingsHeadingRef}
            profileSummary={profileSummary}
            autoIncludeInExpenses={autoIncludeInExpenses}
            onAutoIncludeInExpensesChange={setAutoIncludeInExpenses}
            notificationPrefs={notificationPrefs}
            onUpdateNotificationPref={updateNotificationPref}
            settlementHandles={settlementHandles}
            busyHandleId={busyHandleId}
            onAddHandle={handleOpenAddHandle}
            onEditHandle={handleOpenEditHandle}
            onSetDefaultHandle={handleSetDefaultHandle}
            onDeleteHandle={handleDeleteHandleFromMenu}
            isDirty={isDirty}
            isSaving={isSaving}
            isExporting={isExporting}
            onDiscardChanges={handleDiscardChanges}
            saveError={saveError}
            securityData={initialSecurity}
            balances={accountStatus.balances}
            groupCount={groupCount}
            onExport={handleExport}
            onToast={pushToast}
          />
        ) : (
          <DesktopSettingsView
            headingRef={settingsHeadingRef}
            profileSummary={profileSummary}
            autoIncludeInExpenses={autoIncludeInExpenses}
            onAutoIncludeInExpensesChange={setAutoIncludeInExpenses}
            notificationPrefs={notificationPrefs}
            onUpdateNotificationPref={updateNotificationPref}
            settlementHandles={settlementHandles}
            busyHandleId={busyHandleId}
            onAddHandle={handleOpenAddHandle}
            onEditHandle={handleOpenEditHandle}
            onSetDefaultHandle={handleSetDefaultHandle}
            onDeleteHandle={handleDeleteHandleFromMenu}
            isDirty={isDirty}
            isSaving={isSaving}
            isExporting={isExporting}
            onDiscardChanges={handleDiscardChanges}
            saveError={saveError}
            onExport={handleExport}
            securityData={initialSecurity}
            balances={accountStatus.balances}
            groupCount={groupCount}
            onToast={pushToast}
          />
        )}

        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </form>

      <SettlementHandleModal
        open={handleModal.open}
        mode={handleModal.mode}
        initialHandle={handleModal.handle}
        defaultIsDefault={settlementHandles.length === 0}
        onClose={handleCloseHandleModal}
        onSaved={handleHandleSaved}
        onDeleted={handleHandleDeletedFromModal}
      />
    </>
  );
}
