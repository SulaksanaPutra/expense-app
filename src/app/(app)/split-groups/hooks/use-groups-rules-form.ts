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

const TYPING_DEBOUNCE_MS = 800;
const DISCRETE_DEBOUNCE_MS = 350;
const SAVED_BADGE_HOLD_MS = 3000;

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

function serializeDraft(
  draft: {
    groupName: string;
    category: GroupResource["category"];
    splitMethod: GroupResource["splitMode"];
    percentagesByUser: Record<string, string>;
    sharesByUser: Record<string, string>;
    currency: string;
    cycleResetOption: string;
    allowAnyMemberAddExpense: boolean;
    requireReceiptOver100: boolean;
    sendCycleCloseReminders: boolean;
  },
  memberIds: string[],
): string {
  return JSON.stringify({
    groupName: draft.groupName.trim(),
    category: draft.category,
    splitMethod: draft.splitMethod,
    percentages: memberIds.map((id) => [
      id,
      (draft.percentagesByUser[id] ?? "0").trim(),
    ]),
    shares: memberIds.map((id) => [id, (draft.sharesByUser[id] ?? "1").trim()]),
    currency: draft.currency,
    cycleResetOption: draft.cycleResetOption,
    allowAnyMemberAddExpense: draft.allowAnyMemberAddExpense,
    requireReceiptOver100: draft.requireReceiptOver100,
    sendCycleCloseReminders: draft.sendCycleCloseReminders,
  });
}

function reconcileSavedDraft(
  prevSaved: {
    groupName: string;
    category: GroupResource["category"];
    splitMethod: GroupResource["splitMode"];
    percentagesByUser: Record<string, string>;
    sharesByUser: Record<string, string>;
    currency: string;
    cycleResetOption: string;
    allowAnyMemberAddExpense: boolean;
    requireReceiptOver100: boolean;
    sendCycleCloseReminders: boolean;
  },
  nextDraft: {
    groupName: string;
    category: GroupResource["category"];
    splitMethod: GroupResource["splitMode"];
    percentagesByUser: Record<string, string>;
    sharesByUser: Record<string, string>;
    currency: string;
    cycleResetOption: string;
    allowAnyMemberAddExpense: boolean;
    requireReceiptOver100: boolean;
    sendCycleCloseReminders: boolean;
  },
  succeeded: { groupOk: boolean; settingsOk: boolean },
): {
  groupName: string;
  category: GroupResource["category"];
  splitMethod: GroupResource["splitMode"];
  percentagesByUser: Record<string, string>;
  sharesByUser: Record<string, string>;
  currency: string;
  cycleResetOption: string;
  allowAnyMemberAddExpense: boolean;
  requireReceiptOver100: boolean;
  sendCycleCloseReminders: boolean;
} {
  const prevCycle = parseCycleResetValue(prevSaved.cycleResetOption);
  const nextCycle = parseCycleResetValue(nextDraft.cycleResetOption);
  const mergedCycleResetDay = succeeded.groupOk
    ? nextCycle.cycleResetDay
    : prevCycle.cycleResetDay;
  const mergedAutoSettle = succeeded.settingsOk
    ? nextCycle.autoSettleOnReset
    : prevCycle.autoSettleOnReset;

  return {
    groupName: succeeded.groupOk ? nextDraft.groupName : prevSaved.groupName,
    category: succeeded.groupOk ? nextDraft.category : prevSaved.category,
    splitMethod: succeeded.groupOk
      ? nextDraft.splitMethod
      : prevSaved.splitMethod,
    percentagesByUser: succeeded.groupOk
      ? nextDraft.percentagesByUser
      : prevSaved.percentagesByUser,
    sharesByUser: succeeded.groupOk
      ? nextDraft.sharesByUser
      : prevSaved.sharesByUser,
    currency: succeeded.groupOk ? nextDraft.currency : prevSaved.currency,
    cycleResetOption: getCycleResetValue(mergedCycleResetDay, mergedAutoSettle),
    allowAnyMemberAddExpense: succeeded.settingsOk
      ? nextDraft.allowAnyMemberAddExpense
      : prevSaved.allowAnyMemberAddExpense,
    requireReceiptOver100: succeeded.settingsOk
      ? nextDraft.requireReceiptOver100
      : prevSaved.requireReceiptOver100,
    sendCycleCloseReminders: succeeded.settingsOk
      ? nextDraft.sendCycleCloseReminders
      : prevSaved.sendCycleCloseReminders,
  };
}

export function useGroupsRulesForm({
  group,
  canEdit,
  onRulesSaved,
  onSavingChange,
  onRegisterRulesGuard,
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
  onRegisterRulesGuard?: (
    guard: {
      hasPending: boolean;
      canFlush: boolean;
      flush: () => Promise<boolean>;
      discard: () => void;
    } | null,
  ) => void;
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
  const activeMemberIds = React.useMemo(
    () => activeMembers.map((m) => m.userId),
    [activeMembers],
  );

  const initialCycleResetOption = getCycleResetValue(
    group.cycleResetDay ?? group.billingCycleAnchorDay ?? 1,
    group.autoSettleOnReset ?? true,
  );
  const initialPercentages = Object.fromEntries(
    activeMembers.map((m) => [m.userId, String(m.sharePercentage)]),
  );
  const initialShares = Object.fromEntries(
    activeMembers.map((m) => [m.userId, String(m.shareUnits ?? 1)]),
  );
  const initialDraft: {
    groupName: string;
    category: GroupResource["category"];
    splitMethod: GroupResource["splitMode"];
    percentagesByUser: Record<string, string>;
    sharesByUser: Record<string, string>;
    currency: string;
    cycleResetOption: string;
    allowAnyMemberAddExpense: boolean;
    requireReceiptOver100: boolean;
    sendCycleCloseReminders: boolean;
  } = {
    groupName: group.name,
    category: group.category,
    splitMethod: group.splitMode,
    percentagesByUser: initialPercentages,
    sharesByUser: initialShares,
    currency: group.baseCurrency,
    cycleResetOption: initialCycleResetOption,
    allowAnyMemberAddExpense: group.allowAnyMemberAddExpense ?? true,
    requireReceiptOver100: group.requireReceiptOver100 ?? false,
    sendCycleCloseReminders: group.sendCycleCloseReminders ?? true,
  };

  const [groupName, setGroupNameState] = React.useState<string>(group.name);
  const [category, setCategoryState] = React.useState<
    GroupResource["category"]
  >(group.category);
  const [splitMethod, setSplitMethodState] = React.useState<
    GroupResource["splitMode"]
  >(group.splitMode);
  const [percentagesByUser, setPercentagesByUserState] = React.useState<
    Record<string, string>
  >(() => initialPercentages);
  const [sharesByUser, setSharesByUserState] = React.useState<
    Record<string, string>
  >(() => initialShares);
  const [currency, setCurrencyState] = React.useState<string>(
    group.baseCurrency,
  );
  const [cycleResetOption, setCycleResetOptionState] = React.useState<string>(
    () => initialCycleResetOption,
  );
  const [allowAnyMemberAddExpense, setAllowAnyMemberAddExpenseState] =
    React.useState<boolean>(group.allowAnyMemberAddExpense ?? true);
  const [requireReceiptOver100, setRequireReceiptOver100State] =
    React.useState<boolean>(group.requireReceiptOver100 ?? false);
  const [sendCycleCloseReminders, setSendCycleCloseRemindersState] =
    React.useState<boolean>(group.sendCycleCloseReminders ?? true);
  const [validationError, setValidationError] = React.useState<string | null>(
    null,
  );
  const [saving, setSaving] = React.useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = React.useState<
    "idle" | "pending" | "saving" | "saved" | "invalid" | "error"
  >("idle");

  const savingRef = React.useRef(false);
  const needsResaveRef = React.useRef(false);
  const debounceTimerRef = React.useRef<number | null>(null);
  const savedHoldTimerRef = React.useRef<number | null>(null);
  const mountedRef = React.useRef(true);
  const hasUnsavedRef = React.useRef(false);
  const latestDraftRef = React.useRef(initialDraft);
  const lastSavedDraftRef = React.useRef(initialDraft);
  const lastSavedSnapshotRef = React.useRef<string>(
    serializeDraft(initialDraft, activeMemberIds),
  );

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
    () => computeEqualSharePercentages(activeMemberIds),
    [activeMemberIds],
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

  const clearTimers = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (savedHoldTimerRef.current !== null) {
      window.clearTimeout(savedHoldTimerRef.current);
      savedHoldTimerRef.current = null;
    }
  }, []);

  const validateDraft = React.useCallback(
    (draft: {
      groupName: string;
      category: GroupResource["category"];
      splitMethod: GroupResource["splitMode"];
      percentagesByUser: Record<string, string>;
      sharesByUser: Record<string, string>;
      currency: string;
      cycleResetOption: string;
      allowAnyMemberAddExpense: boolean;
      requireReceiptOver100: boolean;
      sendCycleCloseReminders: boolean;
    }):
      | {
          ok: true;
          trimmedName: string;
          updatedShareMap: Map<string, { pct: number; units: number }>;
        }
      | { ok: false; message: string } => {
      const trimmedName = draft.groupName.trim();
      if (!trimmedName) {
        return { ok: false, message: "Group name is required." };
      }

      const updatedShareMap = new Map<string, { pct: number; units: number }>();

      if (draft.splitMethod === "EQUAL") {
        for (const id of activeMemberIds) {
          updatedShareMap.set(id, {
            pct: equalShareMap.get(id) ?? 0,
            units: 1,
          });
        }
      } else if (
        (draft.splitMethod === "PERCENTAGE" ||
          draft.splitMethod === "CUSTOM") &&
        activeMemberIds.length > 0
      ) {
        const check = validateCustomRatios(
          activeMembers.map((m) => ({
            userId: m.userId,
            sharePercentage: Number.parseFloat(
              draft.percentagesByUser[m.userId] ?? "0",
            ),
          })),
          activeMemberIds,
        );
        if (!check.ok) {
          return { ok: false, message: check.message };
        }
        for (const id of activeMemberIds) {
          updatedShareMap.set(id, {
            pct: check.normalized.get(id) ?? 0,
            units: 1,
          });
        }
      } else if (draft.splitMethod === "SHARES" && activeMemberIds.length > 0) {
        const check = validateShareUnits(
          activeMembers.map((m) => ({
            userId: m.userId,
            shareUnits: Number.parseInt(
              draft.sharesByUser[m.userId] ?? "0",
              10,
            ),
          })),
          activeMemberIds,
        );
        if (!check.ok) {
          return { ok: false, message: check.message };
        }
        for (const id of activeMemberIds) {
          updatedShareMap.set(id, {
            pct: check.percentagesByUser.get(id) ?? 0,
            units: check.unitsByUser.get(id) ?? 1,
          });
        }
      }

      return { ok: true, trimmedName, updatedShareMap };
    },
    [activeMemberIds, activeMembers, equalShareMap],
  );

  const discardPendingChanges = React.useCallback(() => {
    clearTimers();
    needsResaveRef.current = false;
    hasUnsavedRef.current = false;
    onRegisterRulesGuard?.(null);
    if (mountedRef.current) {
      setAutoSaveStatus("idle");
      setValidationError(null);
    }
  }, [clearTimers, onRegisterRulesGuard]);

  const persistDraft = React.useCallback(
    async function runPersist(draft: {
      groupName: string;
      category: GroupResource["category"];
      splitMethod: GroupResource["splitMode"];
      percentagesByUser: Record<string, string>;
      sharesByUser: Record<string, string>;
      currency: string;
      cycleResetOption: string;
      allowAnyMemberAddExpense: boolean;
      requireReceiptOver100: boolean;
      sendCycleCloseReminders: boolean;
    }): Promise<boolean> {
      const syncGuard = (hasPending: boolean, canFlush: boolean) => {
        hasUnsavedRef.current = hasPending;
        onRegisterRulesGuard?.(
          hasPending
            ? {
                hasPending,
                canFlush,
                flush: () => {
                  if (debounceTimerRef.current !== null) {
                    window.clearTimeout(debounceTimerRef.current);
                    debounceTimerRef.current = null;
                  }
                  return runPersist(latestDraftRef.current);
                },
                discard: discardPendingChanges,
              }
            : null,
        );
      };

      if (!canEdit) return true;

      const snapshot = serializeDraft(draft, activeMemberIds);
      if (snapshot === lastSavedSnapshotRef.current) {
        if (mountedRef.current) {
          setValidationError(null);
          setAutoSaveStatus("idle");
        }
        syncGuard(false, false);
        return true;
      }

      const check = validateDraft(draft);
      if (!check.ok) {
        if (mountedRef.current) {
          setValidationError(check.message);
          setAutoSaveStatus("invalid");
        }
        syncGuard(true, false);
        return false;
      }

      if (savingRef.current) {
        needsResaveRef.current = true;
        return false;
      }

      const { cycleResetDay, autoSettleOnReset } = parseCycleResetValue(
        draft.cycleResetOption,
      );

      savingRef.current = true;
      if (mountedRef.current) {
        setValidationError(null);
        setSaving(true);
        setAutoSaveStatus("saving");
      }
      onSavingChange?.(true);
      syncGuard(true, true);

      try {
        const encodedId = encodeURIComponent(group.id);
        const [groupSettled, settingsSettled] = await Promise.allSettled([
          fetchResponse(`/api/groups/${encodedId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: check.trimmedName,
              category: draft.category,
              splitMode: draft.splitMethod,
              baseCurrency: draft.currency,
              cycleResetDay,
            }),
          }),
          fetchResponse(`/api/groups/${encodedId}/settings`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              autoSettleOnReset,
              allowAnyMemberAddExpense: draft.allowAnyMemberAddExpense,
              requireReceiptOver100: draft.requireReceiptOver100,
              sendCycleCloseReminders: draft.sendCycleCloseReminders,
            }),
          }),
        ]);

        let groupPayload: { data?: GroupResource; error?: string } = {};
        let groupOk = false;
        let groupError: string | null = null;
        if (groupSettled.status === "fulfilled") {
          groupPayload = await parseJsonSafe<{
            data?: GroupResource;
            error?: string;
          }>(groupSettled.value, {}, "use-groups-rules-form:group");
          if (groupSettled.value.ok && groupPayload.data) {
            groupOk = true;
          } else {
            groupError = groupPayload.error || "Could not save group details.";
          }
        } else {
          groupError =
            groupSettled.reason instanceof Error
              ? groupSettled.reason.message
              : "Network error while saving group details.";
        }

        let settingsPayload: { data?: GroupSettingResource; error?: string } =
          {};
        let settingsOk = false;
        let settingsError: string | null = null;
        if (settingsSettled.status === "fulfilled") {
          settingsPayload = await parseJsonSafe<{
            data?: GroupSettingResource;
            error?: string;
          }>(settingsSettled.value, {}, "use-groups-rules-form:settings");
          if (settingsSettled.value.ok && settingsPayload.data) {
            settingsOk = true;
          } else {
            settingsError =
              settingsPayload.error || "Could not save group settings.";
          }
        } else {
          settingsError =
            settingsSettled.reason instanceof Error
              ? settingsSettled.reason.message
              : "Network error while saving group settings.";
        }

        if (groupOk || settingsOk) {
          const reconciledDraft = reconcileSavedDraft(
            lastSavedDraftRef.current,
            draft,
            { groupOk, settingsOk },
          );
          lastSavedDraftRef.current = reconciledDraft;
          lastSavedSnapshotRef.current = serializeDraft(
            reconciledDraft,
            activeMemberIds,
          );

          const nextGroup: ReturnType<typeof composeSplitGroupViewModel> & {
            isCurrentCycleClosed?: boolean;
            auditLogs?: GroupAuditLogResource[];
          } = {
            ...group,
            ...(groupOk && groupPayload.data ? groupPayload.data : {}),
            ...(settingsOk && settingsPayload.data
              ? {
                  autoSettleOnReset: settingsPayload.data.autoSettleOnReset,
                  allowAnyMemberAddExpense:
                    settingsPayload.data.allowAnyMemberAddExpense,
                  requireReceiptOver100:
                    settingsPayload.data.requireReceiptOver100,
                  sendCycleCloseReminders:
                    settingsPayload.data.sendCycleCloseReminders,
                }
              : {}),
            members: groupOk
              ? group.members.map((m) => {
                  const nextShare = check.updatedShareMap.get(m.userId);
                  return nextShare
                    ? {
                        ...m,
                        sharePercentage: nextShare.pct,
                        shareUnits: nextShare.units,
                      }
                    : m;
                })
              : group.members,
          };

          onRulesSaved(nextGroup, toShellGroupSummary(nextGroup));
        }

        if (!groupOk || !settingsOk) {
          const errMsg =
            groupOk && !settingsOk
              ? `Group details saved, but group settings failed: ${settingsError}`
              : !groupOk && settingsOk
                ? `Group settings saved, but group details failed: ${groupError}`
                : groupError === settingsError
                  ? (groupError ?? "Could not save split rules.")
                  : `Group details failed: ${groupError} Group settings failed: ${settingsError}`;
          const toastTitle =
            groupOk || settingsOk
              ? "Partial auto-save failure"
              : "Auto-save failed";
          if (mountedRef.current) {
            setValidationError(errMsg);
            setAutoSaveStatus("error");
          }
          onNotify({
            tone: "error",
            title: toastTitle,
            description: errMsg,
          });
          syncGuard(true, true);
          return false;
        }

        const latestSnapshot = serializeDraft(
          latestDraftRef.current,
          activeMemberIds,
        );
        const stillDirty = latestSnapshot !== lastSavedSnapshotRef.current;

        if (!stillDirty) {
          syncGuard(false, false);
          if (mountedRef.current) {
            setAutoSaveStatus("saved");
            if (savedHoldTimerRef.current !== null) {
              window.clearTimeout(savedHoldTimerRef.current);
            }
            savedHoldTimerRef.current = window.setTimeout(() => {
              savedHoldTimerRef.current = null;
              if (mountedRef.current && !hasUnsavedRef.current) {
                setAutoSaveStatus("idle");
              }
            }, SAVED_BADGE_HOLD_MS);
          }
        }
        return true;
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : "Network error while saving split rules.";
        if (mountedRef.current) {
          setValidationError(errMsg);
          setAutoSaveStatus("error");
        }
        onNotify({
          tone: "error",
          title: "Network error",
          description: errMsg,
        });
        syncGuard(true, true);
        return false;
      } finally {
        savingRef.current = false;
        if (mountedRef.current) {
          setSaving(false);
        }
        onSavingChange?.(false);

        if (needsResaveRef.current && mountedRef.current) {
          needsResaveRef.current = false;
          const latestSnapshot = serializeDraft(
            latestDraftRef.current,
            activeMemberIds,
          );
          if (latestSnapshot !== lastSavedSnapshotRef.current) {
            const recheck = validateDraft(latestDraftRef.current);
            if (recheck.ok) {
              if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
              }
              debounceTimerRef.current = window.setTimeout(() => {
                debounceTimerRef.current = null;
                void runPersist(latestDraftRef.current);
              }, 150);
            } else {
              setValidationError(recheck.message);
              setAutoSaveStatus("invalid");
              syncGuard(true, false);
            }
          }
        }
      }
    },
    [
      activeMemberIds,
      canEdit,
      discardPendingChanges,
      group,
      onNotify,
      onRegisterRulesGuard,
      onRulesSaved,
      onSavingChange,
      validateDraft,
    ],
  );

  const flushPendingSave = React.useCallback(async (): Promise<boolean> => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    return persistDraft(latestDraftRef.current);
  }, [persistDraft]);

  const scheduleAutoSave = React.useCallback(
    (
      nextDraft: {
        groupName: string;
        category: GroupResource["category"];
        splitMethod: GroupResource["splitMode"];
        percentagesByUser: Record<string, string>;
        sharesByUser: Record<string, string>;
        currency: string;
        cycleResetOption: string;
        allowAnyMemberAddExpense: boolean;
        requireReceiptOver100: boolean;
        sendCycleCloseReminders: boolean;
      },
      delayMs: number,
    ) => {
      latestDraftRef.current = nextDraft;
      if (!canEdit) return;

      clearTimers();

      const nextSnapshot = serializeDraft(nextDraft, activeMemberIds);
      if (nextSnapshot === lastSavedSnapshotRef.current) {
        setValidationError(null);
        setAutoSaveStatus("idle");
        hasUnsavedRef.current = false;
        onRegisterRulesGuard?.(null);
        return;
      }

      const check = validateDraft(nextDraft);
      if (!check.ok) {
        setValidationError(
          nextDraft.groupName.trim().length === 0 ? check.message : null,
        );
        setAutoSaveStatus("invalid");
        hasUnsavedRef.current = true;
        onRegisterRulesGuard?.({
          hasPending: true,
          canFlush: false,
          flush: flushPendingSave,
          discard: discardPendingChanges,
        });
        return;
      }

      setValidationError(null);
      setAutoSaveStatus("pending");
      hasUnsavedRef.current = true;
      onRegisterRulesGuard?.({
        hasPending: true,
        canFlush: true,
        flush: flushPendingSave,
        discard: discardPendingChanges,
      });

      if (savingRef.current) {
        needsResaveRef.current = true;
        return;
      }

      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void persistDraft(latestDraftRef.current);
      }, delayMs);
    },
    [
      activeMemberIds,
      canEdit,
      clearTimers,
      discardPendingChanges,
      flushPendingSave,
      onRegisterRulesGuard,
      persistDraft,
      validateDraft,
    ],
  );

  const setGroupName = React.useCallback(
    (value: string) => {
      setGroupNameState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, groupName: value },
        TYPING_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setCategory = React.useCallback(
    (value: GroupResource["category"]) => {
      setCategoryState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, category: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setSplitMethod = React.useCallback(
    (value: GroupResource["splitMode"]) => {
      setSplitMethodState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, splitMethod: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setPercentagesByUser = React.useCallback(
    (
      updater:
        | Record<string, string>
        | ((prev: Record<string, string>) => Record<string, string>),
    ) => {
      const next =
        typeof updater === "function"
          ? updater(latestDraftRef.current.percentagesByUser)
          : updater;
      setPercentagesByUserState(next);
      scheduleAutoSave(
        { ...latestDraftRef.current, percentagesByUser: next },
        TYPING_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setSharesByUser = React.useCallback(
    (
      updater:
        | Record<string, string>
        | ((prev: Record<string, string>) => Record<string, string>),
    ) => {
      const next =
        typeof updater === "function"
          ? updater(latestDraftRef.current.sharesByUser)
          : updater;
      setSharesByUserState(next);
      scheduleAutoSave(
        { ...latestDraftRef.current, sharesByUser: next },
        TYPING_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setCurrency = React.useCallback(
    (value: string) => {
      setCurrencyState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, currency: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setCycleResetOption = React.useCallback(
    (value: string) => {
      setCycleResetOptionState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, cycleResetOption: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setAllowAnyMemberAddExpense = React.useCallback(
    (value: boolean) => {
      setAllowAnyMemberAddExpenseState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, allowAnyMemberAddExpense: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setRequireReceiptOver100 = React.useCallback(
    (value: boolean) => {
      setRequireReceiptOver100State(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, requireReceiptOver100: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const setSendCycleCloseReminders = React.useCallback(
    (value: boolean) => {
      setSendCycleCloseRemindersState(value);
      scheduleAutoSave(
        { ...latestDraftRef.current, sendCycleCloseReminders: value },
        DISCRETE_DEBOUNCE_MS,
      );
    },
    [scheduleAutoSave],
  );

  const handleDistributeEqually = React.useCallback(() => {
    const next: Record<string, string> = {};
    for (const m of activeMembers) {
      next[m.userId] = String(equalShareMap.get(m.userId) ?? 0);
    }
    setPercentagesByUserState(next);
    scheduleAutoSave(
      { ...latestDraftRef.current, percentagesByUser: next },
      DISCRETE_DEBOUNCE_MS,
    );
  }, [activeMembers, equalShareMap, scheduleAutoSave]);

  const handleSaveRules = React.useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      await flushPendingSave();
    },
    [flushPendingSave],
  );

  const autoSaveLifecycleRef = React.useCallback(
    (node: HTMLFormElement | null) => {
      if (!node) return;
      mountedRef.current = true;
      const handleBeforeUnload = (event: BeforeUnloadEvent) => {
        if (!hasUnsavedRef.current) return;
        event.preventDefault();
        event.returnValue = "";
      };
      window.addEventListener("beforeunload", handleBeforeUnload);
      return () => {
        mountedRef.current = false;
        window.removeEventListener("beforeunload", handleBeforeUnload);
        clearTimers();
        hasUnsavedRef.current = false;
        onRegisterRulesGuard?.(null);
      };
    },
    [clearTimers, onRegisterRulesGuard],
  );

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
    autoSaveStatus,
    equalShareMap,
    totalPercentage: totalBps / 100,
    isPctBalanced: hasValidPctPrecision && totalBps === 10_000,
    totalShareUnits,
    isSharesValid: totalShareUnits > 0,
    handleDistributeEqually,
    handleSaveRules,
    flushPendingSave,
    autoSaveLifecycleRef,
  };
}
