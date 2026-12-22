"use client";

import * as React from "react";
import { CheckCircle2, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dropdown, type DropdownItemProps } from "@/components/ui/select";
import { EmptyState } from "@/components/ui/empty-state";
import { Switch } from "@/components/ui/switch";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type { NotificationPrefsResource } from "@/dto/user-settings";
import { PROVIDER_LABELS } from "@/app/(app)/settings/utils/constants";

export interface MobileSettlementHandlesSectionProps {
  settlementHandles: SettlementHandleResource[];
  busyHandleId: string | null;
  onAddHandle: () => void;
  onEditHandle: (handle: SettlementHandleResource) => void;
  onSetDefaultHandle: (handle: SettlementHandleResource) => void;
  onDeleteHandle: (handle: SettlementHandleResource) => void;
}

export function MobileSettlementHandlesSection({
  settlementHandles,
  busyHandleId,
  onAddHandle,
  onEditHandle,
  onSetDefaultHandle,
  onDeleteHandle,
}: MobileSettlementHandlesSectionProps) {
  return (
    <section>
      <h2 className="mb-1.5 px-1 text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
        SETTLEMENT HANDLES
      </h2>
      <div className="divide-y divide-divider-soft rounded-card border border-hairline bg-surface-container-lowest px-4 text-xs">
        {settlementHandles.length === 0 ? (
          <EmptyState
            title="No settlement handles"
            description="No settlement handles configured yet."
            className="py-4"
          />
        ) : (
          settlementHandles.map((item) => {
            const providerLabel = PROVIDER_LABELS[item.provider];
            const isRowBusy = busyHandleId === item.id;

            const menuItems: DropdownItemProps[] = [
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
  );
}

export interface MobileNotificationsSectionProps {
  notificationPrefs: NotificationPrefsResource;
  onUpdateNotificationPref: <K extends keyof NotificationPrefsResource>(
    key: K,
    value: NotificationPrefsResource[K],
  ) => void;
}

export function MobileNotificationsSection({
  notificationPrefs,
  onUpdateNotificationPref,
}: MobileNotificationsSectionProps) {
  return (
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
            checked={notificationPrefs.newExpenseAdded}
            onCheckedChange={(val) =>
              onUpdateNotificationPref("newExpenseAdded", val)
            }
            label="New expense added"
          />
        </div>
        <div className="py-3">
          <Switch
            id="mobile-settings-notif-settlement-recorded-switch"
            className="w-full"
            size="sm"
            tone="success"
            checked={notificationPrefs.settlementRecorded}
            onCheckedChange={(val) =>
              onUpdateNotificationPref("settlementRecorded", val)
            }
            label="Settlement recorded"
          />
        </div>
        <div className="py-3">
          <Switch
            id="mobile-settings-notif-cycle-close-switch"
            className="w-full"
            size="sm"
            tone="success"
            checked={notificationPrefs.cycleCloseReminder}
            onCheckedChange={(val) =>
              onUpdateNotificationPref("cycleCloseReminder", val)
            }
            label="Cycle close reminders"
          />
        </div>
        <div className="py-3">
          <Switch
            id="mobile-settings-notif-monthly-summary-switch"
            className="w-full"
            size="sm"
            tone="success"
            checked={notificationPrefs.monthlySummaryDigest}
            onCheckedChange={(val) =>
              onUpdateNotificationPref("monthlySummaryDigest", val)
            }
            label="Monthly summary digest"
          />
        </div>
        <div className="py-3">
          <Switch
            id="mobile-settings-notif-auto-reminders-switch"
            className="w-full"
            size="sm"
            tone="success"
            checked={notificationPrefs.autoSettlementReminders}
            onCheckedChange={(val) =>
              onUpdateNotificationPref("autoSettlementReminders", val)
            }
            label="Automatic settlement reminders"
          />
        </div>
        <div className="py-3">
          <Switch
            id="mobile-settings-notif-sms-nudges-switch"
            className="w-full"
            size="sm"
            tone="success"
            checked={notificationPrefs.smsNudgesOptIn}
            onCheckedChange={(val) =>
              onUpdateNotificationPref("smsNudgesOptIn", val)
            }
            label="SMS nudges opt-in"
          />
        </div>
      </div>
    </section>
  );
}
