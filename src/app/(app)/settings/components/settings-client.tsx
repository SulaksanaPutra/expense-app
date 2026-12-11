"use client";

import * as React from "react";
import { ToastContainer } from "@/components/ui/Toast";
import { useIsDesktop } from "@/components/shell/hooks/useIsDesktop";
import type { AccountStatusResource } from "@/dto/account";
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type { UserSettingResource } from "@/dto/user-settings";
import { useSettings } from "@/app/(app)/settings/hooks/use-settings";
import { DesktopSettingsView } from "./desktop-settings-view";
import { MobileSettingsView } from "./mobile-settings-view";
import { SettlementHandleModal } from "./settlement-handle-modal";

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
  accountStatus: AccountStatusResource;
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
            saveError={saveError}
            onDiscardChanges={handleDiscardChanges}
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
