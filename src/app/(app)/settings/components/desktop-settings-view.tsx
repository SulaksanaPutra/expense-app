"use client";

import * as React from "react";
import { Lock } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ToastItemProps } from "@/components/ui/toast";
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type { NotificationPrefsResource } from "@/dto/user-settings";
import { formatMinorUnits } from "@/utils/money";
import { AccountDangerZone } from "@/app/(app)/settings/components/account-danger-zone";
import {
  SPLIT_METHOD_OPTIONS,
  type computeAccountBalances,
} from "@/app/(app)/settings/utils/constants";
import { NotificationsCard } from "@/app/(app)/settings/components/notifications-card";
import { SecuritySessionsCard } from "@/app/(app)/settings/components/security-sessions-card";
import { SettlementHandlesCard } from "@/app/(app)/settings/components/settlement-handles-card";

export interface DesktopSettingsViewProps {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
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
  saveError: string | null;
  onDiscardChanges: () => void;
  onExport: (format: "csv" | "json") => void;
  securityData: SecuritySessionsResource;
  balances: ReturnType<typeof computeAccountBalances>["balances"];
  groupCount: number;
  onToast: (toast: Omit<ToastItemProps, "id">) => void;
}

export function DesktopSettingsView({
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
  saveError,
  onDiscardChanges,
  onExport,
  securityData,
  balances,
  groupCount,
  onToast,
}: DesktopSettingsViewProps) {
  const emailInputId = "desktop-settings-primary-email-input";

  const formattedCap =
    profileSummary.personalShareCapCents !== null
      ? formatMinorUnits(
          profileSummary.personalShareCapCents,
          profileSummary.displayCurrency,
        )
      : "No monthly cap";

  return (
    <div className="flex flex-col gap-6">
      {saveError && (
        <AlertBanner
          id="desktop-settings-save-error-banner"
          tone="error"
          title="Could not save settings"
          description={saveError}
        />
      )}

      <div className="flex flex-col justify-between gap-4 pt-1 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h1
            id="desktop-settings-heading"
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-3xl font-semibold leading-tight tracking-tight text-on-surface focus:outline-none"
          >
            Settings
          </h1>
          <p className="mt-1 text-sm text-outline">
            Manage your split defaults, settlement handles, notifications,
            security sessions, and ledger archive.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <Button
            id="settings-discard-changes-button"
            type="button"
            variant="secondary"
            size="md"
            disabled={!isDirty || isSaving}
            onClick={onDiscardChanges}
          >
            Discard Changes
          </Button>
          <Button
            id="settings-save-changes-button"
            type="submit"
            variant="primary"
            size="md"
            disabled={!isDirty || isSaving}
            loading={isSaving}
          >
            Save Changes
          </Button>
        </div>
      </div>

      <div className="motion-page-reveal grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <Card
            variant="section"
            padding="md"
            data-helper-inspect="settings-profile-card"
            className="space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
                Profile &amp; Identity
              </h2>
              <Badge tone="success" size="sm">
                Verified User
              </Badge>
            </div>

            <Card
              variant="sub-card"
              padding="sm"
              className="flex flex-col justify-between gap-4 rounded-panel sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-center gap-4">
                <Avatar
                  size="lg"
                  name={profileSummary.fullName}
                  src={profileSummary.avatarUrl}
                />
                <div className="min-w-0">
                  <div className="truncate text-base font-semibold text-on-surface">
                    {profileSummary.fullName}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-outline">
                    {profileSummary.email}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-start gap-1 text-xs text-outline sm:items-end">
                <span>Currency: {profileSummary.displayCurrency}</span>
                <span className="tabular-nums">Cap: {formattedCap}</span>
              </div>
            </Card>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={emailInputId}
                  className="text-xs font-semibold tracking-wide text-on-surface-variant"
                >
                  Primary Email
                </label>
                <span className="text-label-sm text-outline">
                  {securityData.sso.googleConnected
                    ? "Managed via Google SSO"
                    : "Verified account email"}
                </span>
              </div>
              <Input
                id={emailInputId}
                aria-label="Primary Email"
                type="email"
                shape="pill"
                value={profileSummary.email}
                disabled
                readOnly
                suffix={
                  <Lock className="h-4 w-4 text-outline" aria-hidden="true" />
                }
              />
            </div>
          </Card>

          <Card
            variant="section"
            padding="md"
            data-tour="settings-currency-cap"
            className="space-y-5"
          >
            <div>
              <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
                Split Defaults &amp; Participation
              </h2>
              <p className="mt-0.5 text-xs text-outline">
                Configure your default expense split method and automatic
                participant inclusion.
              </p>
            </div>

            <Select
              id="settings-default-split-method-select"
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
              className="h-11 w-full"
            />

            <Card variant="sub-card" padding="sm" className="rounded-panel">
              <Switch
                id="settings-auto-include-expenses-switch"
                className="w-full"
                tone="success"
                checked={autoIncludeInExpenses}
                onCheckedChange={onAutoIncludeInExpensesChange}
                label="Auto-include me in new expenses"
                description="Pre-select yourself as a participant when creating a split."
              />
            </Card>
          </Card>

          <SecuritySessionsCard initialData={securityData} onToast={onToast} />
        </div>

        <div className="flex flex-col gap-6 lg:col-span-5">
          <div data-tour="settings-handles">
            <SettlementHandlesCard
              handles={settlementHandles}
              busyHandleId={busyHandleId}
              onAddHandle={onAddHandle}
              onEditHandle={onEditHandle}
              onSetDefault={onSetDefaultHandle}
              onDeleteHandle={onDeleteHandle}
            />
          </div>

          <NotificationsCard
            notificationPrefs={notificationPrefs}
            onUpdateNotificationPref={onUpdateNotificationPref}
          />

          <Card
            variant="section"
            padding="md"
            data-helper-inspect="settings-data-account-card"
            className="space-y-5"
          >
            <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
              Data &amp; Account
            </h2>

            <Card
              variant="sub-card"
              padding="sm"
              className="flex flex-col justify-between gap-3 rounded-panel sm:flex-row sm:items-center"
            >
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
                  id="settings-export-csv-button"
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isExporting}
                  onClick={() => onExport("csv")}
                >
                  CSV
                </Button>
                <Button
                  id="settings-export-json-button"
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isExporting}
                  onClick={() => onExport("json")}
                >
                  JSON
                </Button>
              </div>
            </Card>

            <AccountDangerZone
              embedded
              balances={balances}
              groupCount={groupCount}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
