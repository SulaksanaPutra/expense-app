"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import type { SelectOptionProps } from "@/components/ui/select";
import type { GroupSettingResource } from "@/dto/group-settings";
import type { GroupResource } from "@/dto/groups";
import {
  computeEqualSharePercentages,
  toShellGroupSummary,
  validateCustomRatios,
  validateShareUnits,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";
import { parseJsonSafe, fetchResponse } from "@/utils/http";

const BASE_CYCLE_RESET_OPTIONS: Array<{
  value: string;
  label: string;
  day: number;
  autoSettle: boolean;
}> = [
  {
    value: "1-auto",
    label: "1st of month (Auto-settle)",
    day: 1,
    autoSettle: true,
  },
  {
    value: "1-manual",
    label: "1st of month (Manual close)",
    day: 1,
    autoSettle: false,
  },
  {
    value: "15-manual",
    label: "15th of month (Manual close)",
    day: 15,
    autoSettle: false,
  },
  {
    value: "28-manual",
    label: "28th of month (Manual close)",
    day: 28,
    autoSettle: false,
  },
];

function getCycleResetValue(day: number, autoSettle: boolean): string {
  const match = BASE_CYCLE_RESET_OPTIONS.find(
    (o) => o.day === day && o.autoSettle === autoSettle,
  );
  return match ? match.value : `${day}-${autoSettle ? "auto" : "manual"}`;
}

function parseCycleResetValue(value: string): {
  cycleResetDay: number;
  autoSettleOnReset: boolean;
} {
  const match = BASE_CYCLE_RESET_OPTIONS.find((o) => o.value === value);
  if (match) {
    return { cycleResetDay: match.day, autoSettleOnReset: match.autoSettle };
  }
  const [dayStr, modeStr] = value.split("-");
  const parsedDay = Number.parseInt(dayStr ?? "1", 10);
  const clampedDay =
    Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 28
      ? parsedDay
      : 1;
  return { cycleResetDay: clampedDay, autoSettleOnReset: modeStr === "auto" };
}

export function useGroupsRulesForm({
  group,
  canEdit,
  onRulesSaved,
  onSavingChange,
  onNotify,
}: {
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  canEdit: boolean;
  onRulesSaved: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    },
  ) => void;
  onSavingChange?: (saving: boolean) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}) {
  const activeMembers = React.useMemo(
    () => group.members.filter((m) => m.status === "ACTIVE"),
    [group.members],
  );

  const [groupName, setGroupName] = React.useState<string>(group.name);
  const [category, setCategory] = React.useState<GroupResource["category"]>(
    group.category,
  );
  const [splitMethod, setSplitMethod] = React.useState<
    GroupResource["splitMode"]
  >(group.splitMode);
  const [percentagesByUser, setPercentagesByUser] = React.useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      activeMembers.map((m) => [m.userId, String(m.sharePercentage)]),
    ),
  );
  const [sharesByUser, setSharesByUser] = React.useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      activeMembers.map((m) => [m.userId, String(m.shareUnits ?? 1)]),
    ),
  );
  const [currency, setCurrency] = React.useState<string>(group.baseCurrency);
  const [cycleResetOption, setCycleResetOption] = React.useState<string>(() =>
    getCycleResetValue(
      group.cycleResetDay ?? group.billingCycleAnchorDay ?? 1,
      group.autoSettleOnReset ?? true,
    ),
  );
  const [allowAnyMemberAddExpense, setAllowAnyMemberAddExpense] =
    React.useState<boolean>(group.allowAnyMemberAddExpense ?? true);
  const [requireReceiptOver100, setRequireReceiptOver100] =
    React.useState<boolean>(group.requireReceiptOver100 ?? false);
  const [sendCycleCloseReminders, setSendCycleCloseReminders] =
    React.useState<boolean>(group.sendCycleCloseReminders ?? true);
  const [validationError, setValidationError] = React.useState<string | null>(
    null,
  );
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);

  const cycleResetOptions = React.useMemo<SelectOptionProps[]>(() => {
    const opts: SelectOptionProps[] = BASE_CYCLE_RESET_OPTIONS.map((o) => ({
      value: o.value,
      label: o.label,
    }));
    if (!opts.some((o) => o.value === cycleResetOption)) {
      const parsed = parseCycleResetValue(cycleResetOption);
      opts.push({
        value: cycleResetOption,
        label: `Day ${parsed.cycleResetDay} (${parsed.autoSettleOnReset ? "Auto-settle" : "Manual close"})`,
      });
    }
    return opts;
  }, [cycleResetOption]);

  const equalShareMap = React.useMemo(
    () => computeEqualSharePercentages(activeMembers.map((m) => m.userId)),
    [activeMembers],
  );

  const { totalBps, hasValidPctPrecision } = React.useMemo(() => {
    let bpsSum = 0;
    let validPrecision = true;
    for (const m of activeMembers) {
      const raw = (percentagesByUser[m.userId] ?? "0").trim();
      const val = Number(raw === "" ? "0" : raw);
      if (!Number.isFinite(val) || val < 0 || val > 100) {
        validPrecision = false;
        continue;
      }
      const scaled = val * 100;
      const bps = Math.round(scaled);
      if (Math.abs(scaled - bps) > 1e-6) validPrecision = false;
      bpsSum += bps;
    }
    return { totalBps: bpsSum, hasValidPctPrecision: validPrecision };
  }, [activeMembers, percentagesByUser]);

  const totalShareUnits = React.useMemo(
    () =>
      activeMembers.reduce((sum, m) => {
        const val = Number.parseFloat(sharesByUser[m.userId] ?? "0");
        return sum + (Number.isFinite(val) ? val : 0);
      }, 0),
    [activeMembers, sharesByUser],
  );

  const handleDistributeEqually = () => {
    const next: Record<string, string> = {};
    for (const m of activeMembers) {
      next[m.userId] = String(equalShareMap.get(m.userId) ?? 0);
    }
    setPercentagesByUser(next);
    setValidationError(null);
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving || savingRef.current) return;
    setValidationError(null);

    const trimmedName = groupName.trim();
    if (!trimmedName) {
      setValidationError("Group name is required.");
      return;
    }

    const activeIds = activeMembers.map((m) => m.userId);
    const updatedShareMap = new Map<string, { pct: number; units: number }>();

    if (splitMethod === "EQUAL") {
      for (const id of activeIds) {
        updatedShareMap.set(id, { pct: equalShareMap.get(id) ?? 0, units: 1 });
      }
    } else if ((splitMethod === "PERCENTAGE" || splitMethod === "CUSTOM") && activeIds.length > 0) {
      const check = validateCustomRatios(
        activeMembers.map((m) => ({
          userId: m.userId,
          sharePercentage: Number.parseFloat(
            percentagesByUser[m.userId] ?? "0",
          ),
        })),
        activeIds,
      );
      if (!check.ok) {
        setValidationError(check.message);
        return;
      }
      for (const id of activeIds) {
        updatedShareMap.set(id, {
          pct: check.normalized.get(id) ?? 0,
          units: 1,
        });
      }
    } else if (splitMethod === "SHARES" && activeIds.length > 0) {
      const check = validateShareUnits(
        activeMembers.map((m) => ({
          userId: m.userId,
          shareUnits: Number.parseInt(sharesByUser[m.userId] ?? "0", 10),
        })),
        activeIds,
      );
      if (!check.ok) {
        setValidationError(check.message);
        return;
      }
      for (const id of activeIds) {
        updatedShareMap.set(id, {
          pct: check.percentagesByUser.get(id) ?? 0,
          units: check.unitsByUser.get(id) ?? 1,
        });
      }
    }

    const { cycleResetDay, autoSettleOnReset } =
      parseCycleResetValue(cycleResetOption);

    savingRef.current = true;
    setSaving(true);
    onSavingChange?.(true);
    try {
      const encodedId = encodeURIComponent(group.id);
      const [groupRes, settingsRes] = await Promise.all([
        fetchResponse(`/api/groups/${encodedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: trimmedName,
            category,
            splitMode: splitMethod,
            baseCurrency: currency,
            cycleResetDay,
          }),
        }),
        fetchResponse(`/api/groups/${encodedId}/settings`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            autoSettleOnReset,
            allowAnyMemberAddExpense,
            requireReceiptOver100,
            sendCycleCloseReminders,
          }),
        }),
      ]);

      const groupPayload = await parseJsonSafe<{
        data?: GroupResource;
        error?: string;
      }>(groupRes, {}, "use-groups-rules-form:group");
      const settingsPayload = await parseJsonSafe<{
        data?: GroupSettingResource;
        error?: string;
      }>(settingsRes, {}, "use-groups-rules-form:settings");

      if (
        !groupRes.ok ||
        !groupPayload.data ||
        !settingsRes.ok ||
        !settingsPayload.data
      ) {
        const errMsg =
          groupPayload.error ||
          settingsPayload.error ||
          "Could not save split rules.";
        setValidationError(errMsg);
        onNotify({ tone: "error", title: "Save failed", description: errMsg });
        return;
      }

      const nextGroup: ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      } = {
        ...group,
        ...groupPayload.data,
        autoSettleOnReset: settingsPayload.data.autoSettleOnReset,
        allowAnyMemberAddExpense: settingsPayload.data.allowAnyMemberAddExpense,
        requireReceiptOver100: settingsPayload.data.requireReceiptOver100,
        sendCycleCloseReminders: settingsPayload.data.sendCycleCloseReminders,
        members: group.members.map((m) => {
          const nextShare = updatedShareMap.get(m.userId);
          return nextShare
            ? {
                ...m,
                sharePercentage: nextShare.pct,
                shareUnits: nextShare.units,
              }
            : m;
        }),
      };

      onRulesSaved(nextGroup, toShellGroupSummary(nextGroup));
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : "Network error while saving split rules.";
      setValidationError(errMsg);
      onNotify({ tone: "error", title: "Network error", description: errMsg });
    } finally {
      savingRef.current = false;
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  return {
    activeMembers,
    groupName,
    setGroupName,
    category,
    setCategory,
    splitMethod,
    setSplitMethod,
    percentagesByUser,
    setPercentagesByUser,
    sharesByUser,
    setSharesByUser,
    currency,
    setCurrency,
    cycleResetOption,
    setCycleResetOption,
    cycleResetOptions,
    allowAnyMemberAddExpense,
    setAllowAnyMemberAddExpense,
    requireReceiptOver100,
    setRequireReceiptOver100,
    sendCycleCloseReminders,
    setSendCycleCloseReminders,
    validationError,
    setValidationError,
    saving,
    equalShareMap,
    totalPercentage: totalBps / 100,
    isPctBalanced: hasValidPctPrecision && totalBps === 10_000,
    totalShareUnits,
    isSharesValid: totalShareUnits > 0,
    handleDistributeEqually,
    handleSaveRules,
  };
}
