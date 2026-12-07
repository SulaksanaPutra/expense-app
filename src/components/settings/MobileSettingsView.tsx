"use client";

import * as React from "react";
import { CheckCircle2, Lock, LogOut, Pencil, Trash2 } from "lucide-react";
import {
  AlertBanner,
  Avatar,
  Badge,
  Button,
  Dropdown,
  Input,
  Select,
  Switch,
} from "@/components/ui";
import type { DropdownItem, SelectOption, ToastItem } from "@/components/ui";
import type { UserGroupBalanceSummary } from "@/services/groups/departure";
import { formatMinorUnits } from "@/utils/money";
import type {
  SecuritySessionsResource as SecuritySessionsData,
  SettlementHandleResource as SettlementHandleItem,
} from "@/dto/settings";
import { PROVIDER_LABELS } from "./constants";
import type { SettingsUserProfile } from "./types";
import { AccountDangerZone } from "./AccountDangerZone";
import { SecuritySessionsCard } from "./SecuritySessionsCard";

export interface MobileSettingsViewProps {
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  savedSnapshot: SettingsUserProfile;
  fullName: string;
  onFullNameChange: (value: string) => void;
  onFullNameBlur: () => void;
  nameError?: string;
  avatarUrl: string | null;
  onChangePhoto: () => void;
  phoneNumber: string;
  onPhoneNumberChange: (value: string) => void;
  onPhoneNumberBlur: () => void;
  phoneError?: string;
  timezone: string;
  onTimezoneChange: (value: string) => void;
  timezoneOptions: SelectOption[];
  displayCurrency: string;
  onDisplayCurrencyChange: (value: string) => void;
  currencyOptions: SelectOption[];
  currencySymbol: string;
  personalShareCapInput: string;
  onPersonalShareCapInputChange: (value: string) => void;
  onPersonalShareCapBlur: () => void;
  parsedPersonalShareCap: { valid: boolean; cents: number | null };
  capError?: string;
  autoIncludeInExpenses: boolean;
  onAutoIncludeInExpensesChange: (value: boolean) => void;
  settlementHandles: SettlementHandleItem[];
  busyHandleId: string | null;
  onAddHandle: () => void;
  onEditHandle: (handle: SettlementHandleItem) => void;
  onSetDefaultHandle: (handle: SettlementHandleItem) => void;
  onDeleteHandle: (handle: SettlementHandleItem) => void;
  newExpenseAdded: boolean;
  onNewExpenseAddedChange: (value: boolean) => void;
  settlementRecorded: boolean;
  onSettlementRecordedChange: (value: boolean) => void;
  cycleCloseReminder: boolean;
  onCycleCloseReminderChange: (value: boolean) => void;
  monthlySummaryDigest: boolean;
  onMonthlySummaryDigestChange: (value: boolean) => void;
  isDirty: boolean;
  isSaving: boolean;
  onDiscardChanges?: () => void;
  loadError: string | null;
  saveError: string | null;
  resolvedSecurity: SecuritySessionsData;
  balances: UserGroupBalanceSummary[];
  groupCount: number;
  onExport: (format: "csv" | "json") => void;
  onToast: (toast: Omit<ToastItem, "id">) => void;
}

export function MobileSettingsView({
  headingRef,
  savedSnapshot,
  fullName,
  onFullNameChange,
  onFullNameBlur,
  nameError,
  avatarUrl,
  onChangePhoto,
  phoneNumber,
  onPhoneNumberChange,
  onPhoneNumberBlur,
  phoneError,
  timezone,
  onTimezoneChange,
  timezoneOptions,
  displayCurrency,
  onDisplayCurrencyChange,
  currencyOptions,
  currencySymbol,
  personalShareCapInput,
  onPersonalShareCapInputChange,
  onPersonalShareCapBlur,
  parsedPersonalShareCap,
  capError,
  autoIncludeInExpenses,
  onAutoIncludeInExpensesChange,
  settlementHandles,
  busyHandleId,
  onAddHandle,
  onEditHandle,
  onSetDefaultHandle,
  onDeleteHandle,
  newExpenseAdded,
  onNewExpenseAddedChange,
  settlementRecorded,
  onSettlementRecordedChange,
  cycleCloseReminder,
  onCycleCloseReminderChange,
  monthlySummaryDigest,
  onMonthlySummaryDigestChange,
  isDirty,
  isSaving,
  onDiscardChanges,
  loadError,
  saveError,
  resolvedSecurity,
  balances,
  groupCount,
  onExport,
  onToast,
}: MobileSettingsViewProps) {
  const [profileExpanded, setProfileExpanded] = React.useState(false);
  const [currencyExpanded, setCurrencyExpanded] = React.useState(false);
  const [capExpanded, setCapExpanded] = React.useState(false);
  const emailId = React.useId();

  const formattedCap = React.useMemo(() => {
    if (!parsedPersonalShareCap.valid) {
      return personalShareCapInput.trim() || "Invalid";
    }
    if (parsedPersonalShareCap.cents === null) {
      return "No cap";
    }
    return formatMinorUnits(parsedPersonalShareCap.cents, displayCurrency);
  }, [displayCurrency, parsedPersonalShareCap, personalShareCapInput]);

  const handleSignOut = () => {
    const form = document.createElement("form");
    form.method = "post";
    form.action = "/auth/signout";
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <div className="flex flex-col gap-4 pb-24 lg:hidden">
      {/* Inline Mobile Page Header */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1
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

      {loadError && (
        <AlertBanner
          tone="error"
          title="Unable to load full settings"
          description={loadError}
        />
      )}

      {saveError && (
        <AlertBanner
          tone="error"
          title="Could not save settings"
          description={saveError}
        />
      )}

      {/* Grouped Profile Identity Card */}
      <section className="space-y-3">
        <div className="flex items-center gap-3 rounded-card border border-hairline bg-surface-container-lowest p-4">
          <Avatar
            size="lg"
            name={fullName || savedSnapshot.fullName}
            src={avatarUrl}
            toneClassName="bg-primary-container text-on-primary"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-headline-sm text-on-surface">
              {fullName.trim() || savedSnapshot.fullName}
            </p>
            <p className="truncate text-xs text-ink-muted-48">
              {savedSnapshot.email}
            </p>
          </div>
          <Button
            id="mobile-settings-edit-profile-button"
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={profileExpanded}
            aria-controls="mobile-settings-profile-panel"
            onClick={() => setProfileExpanded((prev) => !prev)}
            className="shrink-0"
          >
            {profileExpanded ? "Done" : "Edit"}
          </Button>
        </div>

        {profileExpanded && (
          <div
            id="mobile-settings-profile-panel"
            className="space-y-4 rounded-card border border-hairline bg-surface-container-lowest p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-on-surface-variant">
                Profile Photo
              </span>
              <Button
                id="mobile-settings-change-photo-button"
                type="button"
                variant="secondary"
                size="sm"
                onClick={onChangePhoto}
              >
                Change Photo
              </Button>
            </div>

            <Input
              id="mobile-settings-full-name-input"
              label="Full Name"
              shape="pill"
              value={fullName}
              onChange={(e) => onFullNameChange(e.target.value)}
              onBlur={onFullNameBlur}
              error={nameError}
              placeholder="Jordan Doe"
              required
            />

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={emailId}
                className="text-xs font-semibold tracking-wide text-on-surface-variant"
              >
                Primary Email
              </label>
              <Input
                id={emailId}
                aria-label="Primary Email"
                type="email"
                shape="pill"
                value={savedSnapshot.email}
                disabled
                readOnly
                suffix={
                  <Lock className="h-4 w-4 text-outline" aria-hidden="true" />
                }
              />
            </div>

            <Input
              id="mobile-settings-phone-number-input"
              label="Phone Number"
              shape="pill"
              type="tel"
              value={phoneNumber}
              onChange={(e) => onPhoneNumberChange(e.target.value)}
              onBlur={onPhoneNumberBlur}
              error={phoneError}
              placeholder="+1 (415) 890-3412"
              className="tabular-nums"
              hint="Used for Zelle settlement identity"
            />

            <Select
              id="mobile-settings-timezone-select"
              label="Timezone"
              searchable
              searchPlaceholder="Search timezones..."
              options={timezoneOptions}
              value={timezone}
              onChange={onTimezoneChange}
              className="h-11 w-full"
            />
          </div>
        )}
      </section>

      {/* CURRENCY & BUDGET */}
      <section>
        <h2 className="mb-1.5 px-1 text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
          CURRENCY &amp; BUDGET
        </h2>
        <div className="divide-y divide-divider-soft rounded-card border border-hairline bg-surface-container-lowest px-4 text-xs">
          <div className="py-1">
            <Button
              id="mobile-settings-currency-row-button"
              type="button"
              variant="ghost"
              fullWidth
              aria-expanded={currencyExpanded}
              aria-controls="mobile-settings-currency-panel"
              onClick={() => setCurrencyExpanded((prev) => !prev)}
              className="!h-auto !justify-between rounded-none !px-0 py-2 text-xs font-normal hover:bg-transparent"
            >
              <span className="text-on-surface-variant">Display Currency</span>
              <span className="font-semibold text-on-surface">
                {displayCurrency} ({currencySymbol}){" "}
                <span aria-hidden="true">›</span>
              </span>
            </Button>
            {currencyExpanded && (
              <div id="mobile-settings-currency-panel" className="pb-3 pt-1">
                <Select
                  id="mobile-settings-display-currency-select"
                  aria-label="Display Currency"
                  options={currencyOptions}
                  value={displayCurrency}
                  onChange={(val) => {
                    onDisplayCurrencyChange(val);
                    setCurrencyExpanded(false);
                  }}
                  className="h-10 w-full"
                />
              </div>
            )}
          </div>

          <div className="py-1">
            <Button
              id="mobile-settings-cap-row-button"
              type="button"
              variant="ghost"
              fullWidth
              aria-expanded={capExpanded}
              aria-controls="mobile-settings-cap-panel"
              onClick={() => setCapExpanded((prev) => !prev)}
              className="!h-auto !justify-between rounded-none !px-0 py-2 text-xs font-normal hover:bg-transparent"
            >
              <span className="text-on-surface-variant">
                Personal Monthly Cap
              </span>
              <span className="font-semibold tabular-nums text-on-surface">
                {formattedCap} <span aria-hidden="true">›</span>
              </span>
            </Button>
            {capExpanded && (
              <div id="mobile-settings-cap-panel" className="pb-3 pt-1">
                <Input
                  id="mobile-settings-personal-share-cap-input"
                  aria-label="Personal Monthly Share Cap"
                  shape="pill"
                  inputMode="decimal"
                  value={personalShareCapInput}
                  onChange={(e) => onPersonalShareCapInputChange(e.target.value)}
                  onBlur={onPersonalShareCapBlur}
                  prefix={currencySymbol}
                  suffix="/ month"
                  error={capError}
                  placeholder="900.00"
                  className="tabular-nums"
                />
              </div>
            )}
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

      {/* SETTLEMENT HANDLES */}
      <section>
        <h2 className="mb-1.5 px-1 text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
          SETTLEMENT HANDLES
        </h2>
        <div className="divide-y divide-divider-soft rounded-card border border-hairline bg-surface-container-lowest px-4 text-xs">
          {settlementHandles.length === 0 ? (
            <div className="py-3 text-ink-muted-48">
              No settlement handles configured yet.
            </div>
          ) : (
            settlementHandles.map((item) => {
              const providerLabel = PROVIDER_LABELS[item.provider];
              const isRowBusy = busyHandleId === item.id;

              const menuItems: DropdownItem[] = [
                {
                  id: "set-default",
                  label: "Set as Default",
                  icon: <CheckCircle2 className="h-3.5 w-3.5 text-outline" />,
                  disabled: item.isDefault || isRowBusy,
                  onSelect: () => onSetDefaultHandle(item),
                },
                {
                  id: "edit",
                  label: "Edit Handle",
                  icon: <Pencil className="h-3.5 w-3.5 text-outline" />,
                  disabled: isRowBusy,
                  onSelect: () => onEditHandle(item),
                },
                {
                  id: "divider",
                  separator: true,
                },
                {
                  id: "delete",
                  label: "Delete",
                  icon: <Trash2 className="h-3.5 w-3.5 text-danger" />,
                  danger: true,
                  disabled: isRowBusy,
                  onSelect: () => onDeleteHandle(item),
                },
              ];

              return (
                <div
                  key={item.id}
                  data-testid={`mobile-settlement-handle-row-${item.id}`}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <span className="min-w-0 truncate font-medium text-on-surface">
                    {providerLabel} · {item.handle}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.isDefault && (
                      <Badge tone="info" size="sm" dot>
                        Default
                      </Badge>
                    )}
                    <Dropdown
                      id={`mobile-settlement-handle-actions-${item.id}`}
                      items={menuItems}
                      variant="action-menu"
                      align="right"
                      disabled={isRowBusy}
                      triggerAriaLabel={`Actions for ${providerLabel} ${item.handle}`}
                    />
                  </div>
                </div>
              );
            })
          )}

          <Button
            id="mobile-settings-add-handle-button"
            type="button"
            variant="ghost"
            fullWidth
            onClick={onAddHandle}
            className="h-auto justify-start rounded-none px-0 py-3 text-xs font-semibold text-primary hover:bg-transparent hover:text-primary-focus"
          >
            + Add Settlement Handle
          </Button>
        </div>
      </section>

      {/* NOTIFICATIONS */}
      <section>
        <h2 className="mb-1.5 px-1 text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
          NOTIFICATIONS
        </h2>
        <div className="divide-y divide-divider-soft rounded-card border border-hairline bg-surface-container-lowest px-4 text-xs">
          <div className="py-3">
            <Switch
              id="mobile-settings-notif-new-expense-switch"
              className="w-full"
              size="sm"
              tone="success"
              checked={newExpenseAdded}
              onCheckedChange={onNewExpenseAddedChange}
              label="New expense added"
            />
          </div>
          <div className="py-3">
            <Switch
              id="mobile-settings-notif-settlement-recorded-switch"
              className="w-full"
              size="sm"
              tone="success"
              checked={settlementRecorded}
              onCheckedChange={onSettlementRecordedChange}
              label="Settlement recorded"
            />
          </div>
          <div className="py-3">
            <Switch
              id="mobile-settings-notif-cycle-close-switch"
              className="w-full"
              size="sm"
              tone="success"
              checked={cycleCloseReminder}
              onCheckedChange={onCycleCloseReminderChange}
              label="Cycle close reminders"
            />
          </div>
          <div className="py-3">
            <Switch
              id="mobile-settings-notif-monthly-summary-switch"
              className="w-full"
              size="sm"
              tone="success"
              checked={monthlySummaryDigest}
              onCheckedChange={onMonthlySummaryDigestChange}
              label="Monthly summary digest"
            />
          </div>
        </div>
      </section>

      {/* SECURITY & ACTIVE SESSIONS */}
      <section>
        <SecuritySessionsCard initialData={resolvedSecurity} onToast={onToast} />
      </section>

      {/* DATA & ACCOUNT */}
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
                onClick={() => onExport("csv")}
              >
                CSV
              </Button>
              <Button
                id="mobile-settings-export-json-button"
                type="button"
                variant="secondary"
                size="sm"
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
