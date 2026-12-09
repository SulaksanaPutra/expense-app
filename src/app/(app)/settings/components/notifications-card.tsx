"use client";

import * as React from "react";
import { Card } from "@/components/ui/Card";
import { Switch } from "@/components/ui/Switch";
import type { NotificationPrefsResource } from "@/dto/user-settings";

export interface NotificationsCardProps {
  notificationPrefs: NotificationPrefsResource;
  onUpdateNotificationPref: <K extends keyof NotificationPrefsResource>(
    key: K,
    value: NotificationPrefsResource[K],
  ) => void;
}

export function NotificationsCard({
  notificationPrefs,
  onUpdateNotificationPref,
}: NotificationsCardProps) {
  return (
    <Card
      variant="section"
      padding="md"
      data-tour="settings-notifications"
      className="space-y-4"
    >
      <div>
        <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
          Notifications
        </h2>
        <p className="mt-0.5 text-xs text-outline">
          Customize in-app notifications, reminders, and activity alerts.
        </p>
      </div>

      <div className="flex flex-col gap-4 pt-1">
        <Switch
          id="settings-notif-new-expense-switch"
          className="w-full"
          tone="success"
          checked={notificationPrefs.newExpenseAdded}
          onCheckedChange={(val) =>
            onUpdateNotificationPref("newExpenseAdded", val)
          }
          label="New expense added"
          description="In-app alert when someone splits a bill with you"
        />
        <Switch
          id="settings-notif-settlement-recorded-switch"
          className="w-full"
          tone="success"
          checked={notificationPrefs.settlementRecorded}
          onCheckedChange={(val) =>
            onUpdateNotificationPref("settlementRecorded", val)
          }
          label="Settlement recorded"
          description="In-app alert when a peer marks a balance paid"
        />
        <Switch
          id="settings-notif-cycle-close-switch"
          className="w-full"
          tone="success"
          checked={notificationPrefs.cycleCloseReminder}
          onCheckedChange={(val) =>
            onUpdateNotificationPref("cycleCloseReminder", val)
          }
          label="Cycle close reminder"
          description="In-app reminder 48h before your monthly cycle resets"
        />
        <Switch
          id="settings-notif-monthly-summary-switch"
          className="w-full"
          tone="success"
          checked={notificationPrefs.monthlySummaryDigest}
          onCheckedChange={(val) =>
            onUpdateNotificationPref("monthlySummaryDigest", val)
          }
          label="Monthly summary digest"
          description="In-app recap on day 1 of each cycle"
        />
        <Switch
          id="settings-notif-auto-reminders-switch"
          className="w-full"
          tone="success"
          checked={notificationPrefs.autoSettlementReminders}
          onCheckedChange={(val) =>
            onUpdateNotificationPref("autoSettlementReminders", val)
          }
          label="Automatic settlement reminders"
          description="Send periodic nudges for open group balances"
        />
        <Switch
          id="settings-notif-sms-nudges-switch"
          className="w-full"
          tone="success"
          checked={notificationPrefs.smsNudgesOptIn}
          onCheckedChange={(val) =>
            onUpdateNotificationPref("smsNudgesOptIn", val)
          }
          label="SMS nudges opt-in"
          description="Allow SMS settlement reminders when enabled"
        />
      </div>
    </Card>
  );
}
