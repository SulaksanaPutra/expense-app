"use client";

import * as React from "react";
import { LogOut } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ToastItemProps } from "@/components/ui/toast";
import type { AccountGroupBalanceResource } from "@/dto/account";
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type { NotificationPrefsResource } from "@/dto/user-settings";
import { formatMinorUnits } from "@/utils/money";
import { AccountDangerZone } from "@/app/(app)/settings/components/account-danger-zone";
import { SPLIT_METHOD_OPTIONS } from "@/app/(app)/settings/utils/constants";
import {
  MobileNotificationsSection,
  MobileSettlementHandlesSection,
} from "@/app/(app)/settings/components/mobile-settings-sections";
import { SecuritySessionsCard } from "@/app/(app)/settings/components/security-sessions-card";

export interface MobileSettingsViewProps {
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  profileSummary: {
    id: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    displayCurrency: string;
    personalShareCapCents: number | null;
  };
  autoIncludeInExpenses: boolean;
  onAutoIncludeInExpensesChange: (value: boolean) => void;
  notificationPrefs: NotificationPrefsResource;
  onUpdateNotificationPref: <K extends keyof NotificationPrefsResource>(
    key: K,
    value: NotificationPrefsResource[K],
  ) => void;
  settlementHandles: SettlementHandleResource[];
  busyHandleId: string | null;
  onAddHandle: () => void;
  onEditHandle: (handle: SettlementHandleResource) => void;
  onSetDefaultHandle: (handle: SettlementHandleResource) => void;
  onDeleteHandle: (handle: SettlementHandleResource) => void;
  isDirty: boolean;
  isSaving: boolean;
  isExporting: boolean;
  onDiscardChanges?: () => void;
  saveError: string | null;
  securityData: SecuritySessionsResource;
  balances: AccountGroupBalanceResource[];
  groupCount: number;
  onExport: (format: "csv" | "json") => void;
  onToast: (toast: Omit<ToastItemProps, "id">) => void;
}

export function MobileSettingsView({
  headingRef,
  profileSummary,
  autoIncludeInExpenses,
  onAutoIncludeInExpensesChange,
  notificationPrefs,
  onUpdateNotificationPref,
  settlementHandles,
  busyHandleId,
  onAddHandle,
  onEditHandle,
  onSetDefaultHandle,
  onDeleteHandle,
  isDirty,
  isSaving,
  isExporting,
  onDiscardChanges,
  saveError,
  securityData,
  balances,
  groupCount,
  onExport,
  onToast,
}: MobileSettingsViewProps) {
  const formattedCap =
    profileSummary.personalShareCapCents !== null
      ? formatMinorUnits(
          profileSummary.personalShareCapCents,
          profileSummary.displayCurrency,
        )
      : "No cap";

  const handleSignOut = () => {
    const form = document.createElement("form");
    form.method = "post";
    form.action = "/auth/signout";
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <div className="flex flex-col gap-4 pb-24 lg:hidden">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1
          id="mobile-settings-heading"
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-headline-lg font-semibold tracking-tight text-on-surface focus:outline-none"
        >
          Settings
        </h1>
        <div className="flex items-center gap-2">
          {isDirty && onDiscardChanges && (
            <Button
              id="mobile-settings-discard-changes-button"
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSaving}
              onClick={onDiscardChanges}
            >
              Discard
            </Button>
          )}
          <Button
            id="mobile-settings-save-changes-button"
            type="submit"
            variant="primary"
            size="sm"
            disabled={!isDirty || isSaving}
            loading={isSaving}
          >
            Save Changes
          </Button>
        </div>
      </header>

      {saveError && (
        <AlertBanner
          id="mobile-settings-save-error-banner"
          tone="error"
          title="Could not save settings"
          description={saveError}
        />
      )}

      <section className="flex items-center gap-3 rounded-card border border-hairline bg-surface-container-lowest p-4">
        <Avatar
          size="lg"
          name={profileSummary.fullName}
          src={profileSummary.avatarUrl}
          toneClassName="bg-primary-container text-on-primary"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-headline-sm text-on-surface">
            {profileSummary.fullName}
          </p>
          <p className="truncate text-xs text-ink-muted-48">
            {profileSummary.email}
          </p>
          <p className="mt-0.5 text-label-sm tabular-nums text-outline">
            {profileSummary.displayCurrency} · {formattedCap}
          </p>
        </div>
      </section>

      <section>
        <h2 className="mb-1.5 px-1 text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
          SPLIT PREFERENCES
        </h2>
        <div className="divide-y divide-divider-soft rounded-card border border-hairline bg-surface-container-lowest px-4 text-xs">
          <div className="py-3">
            <Select
              id="mobile-settings-default-split-method-select"
              label="Default Split Method"
              aria-label="Default Split Method"
              options={SPLIT_METHOD_OPTIONS}
              value={notificationPrefs.defaultSplitMethod}
              onChange={(val) =>
                onUpdateNotificationPref(
                  "defaultSplitMethod",
                  val as NotificationPrefsResource["defaultSplitMethod"],
                )
              }
              className="h-10 w-full"
            />
          </div>
          <div className="py-3">
            <Switch
              id="mobile-settings-auto-include-switch"
              className="w-full"
              size="sm"
              tone="success"
              checked={autoIncludeInExpenses}
              onCheckedChange={onAutoIncludeInExpensesChange}
              label="Auto-include in expenses"
            />
          </div>
        </div>
      </section>

      <MobileSettlementHandlesSection
        settlementHandles={settlementHandles}
        busyHandleId={busyHandleId}
        onAddHandle={onAddHandle}
        onEditHandle={onEditHandle}
        onSetDefaultHandle={onSetDefaultHandle}
        onDeleteHandle={onDeleteHandle}
      />

      <MobileNotificationsSection
        notificationPrefs={notificationPrefs}
        onUpdateNotificationPref={onUpdateNotificationPref}
      />

      <section>
        <SecuritySessionsCard initialData={securityData} onToast={onToast} />
      </section>

      <section>
        <h2 className="mb-1.5 px-1 text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
          DATA &amp; ACCOUNT
        </h2>
        <div className="space-y-4 rounded-card border border-hairline bg-surface-container-lowest p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-body-sm font-semibold text-on-surface">
                Export Ledger Archive
              </div>
              <p className="mt-0.5 text-label-sm text-outline">
                All groups, expenses, and settlements
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                id="mobile-settings-export-csv-button"
                type="button"
                variant="secondary"
                size="sm"
                disabled={isExporting}
                onClick={() => onExport("csv")}
              >
                CSV
              </Button>
              <Button
                id="mobile-settings-export-json-button"
                type="button"
                variant="secondary"
                size="sm"
                disabled={isExporting}
                onClick={() => onExport("json")}
              >
                JSON
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-divider-soft pt-4">
            <div className="min-w-0">
              <div className="text-body-sm font-semibold text-on-surface">
                Sign Out
              </div>
              <p className="mt-0.5 text-label-sm text-outline">
                End your current session on this device
              </p>
            </div>
            <Button
              id="mobile-settings-signout-button"
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleSignOut}
            >
              Sign Out
            </Button>
          </div>

          <AccountDangerZone
            embedded
            balances={balances}
            groupCount={groupCount}
          />
        </div>
      </section>
    </div>
  );
}
