import { createTransformer } from "@/lib/transform";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface RunCycleResetCronRequest {
  bearerToken?: string | null;
  runDate?: string;
  groupId?: string;
  nowIso?: string;
}

export type CycleReminderAction =
  | "SENT"
  | "ALREADY_SENT"
  | "SKIPPED_DISABLED"
  | "SKIPPED_CYCLE_CLOSED"
  | "NOT_DUE";

export type CycleResetAction =
  | "AUTO_CLOSED_AND_SETTLED"
  | "AUTO_CLOSED_ZERO_BALANCE"
  | "ALREADY_CLOSED"
  | "SKIPPED_MANUAL_CLOSE"
  | "NOT_DUE";

export interface CycleResetGroupOutcome {
  groupId: Uuid;
  groupName: string;
  cycleResetDay: number;
  autoSettleOnReset: boolean;
  sendCycleCloseReminders: boolean;
  reminderAction: CycleReminderAction;
  remindersSentCount: number;
  cycleResetAction: CycleResetAction;
  billingCycleId?: Uuid | null;
  periodStart?: IsoDateString | null;
  periodEnd?: IsoDateString | null;
  lockedExpenseCount: number;
  autoSettlementsCreated: number;
  autoSettledTotalCents: number;
}

export interface CycleResetSummaryOutput {
  runDate: IsoDateString;
  evaluatedGroups: number;
  remindersSent: number;
  reminderGroupsNotified: number;
  reminderGroupsSkippedAlreadySent: number;
  reminderGroupsSkippedDisabled: number;
  cyclesClosed: number;
  cyclesAlreadyClosed: number;
  manualGroupsLeftOpen: number;
  lockedExpenses: number;
  autoSettlementsCreated: number;
  autoSettledTotalCents: number;
  outcomes: CycleResetGroupOutcome[];
}

export type CycleResetRunOutput = CycleResetSummaryOutput;

export interface CronCycleResetGroupOutcomeResource {
  groupId: Uuid;
  groupName: string;
  cycleResetDay: number;
  autoSettleOnReset: boolean;
  sendCycleCloseReminders: boolean;
  reminderAction: CycleReminderAction;
  remindersSentCount: number;
  cycleResetAction: CycleResetAction;
  billingCycleId?: Uuid | null;
  periodStart?: IsoDateString | null;
  periodEnd?: IsoDateString | null;
  lockedExpenseCount: number;
  autoSettlementsCreated: number;
  autoSettledTotalCents: number;
}

export const CronCycleResetGroupOutcomeResource = createTransformer<
  CycleResetGroupOutcome,
  CronCycleResetGroupOutcomeResource
>("CronCycleResetGroupOutcomeResource", {
  groupId: "groupId",
  groupName: "groupName",
  cycleResetDay: "cycleResetDay",
  autoSettleOnReset: "autoSettleOnReset",
  sendCycleCloseReminders: "sendCycleCloseReminders",
  reminderAction: "reminderAction",
  remindersSentCount: "remindersSentCount",
  cycleResetAction: "cycleResetAction",
  billingCycleId: (src) => src.billingCycleId ?? null,
  periodStart: (src) => src.periodStart ?? null,
  periodEnd: (src) => src.periodEnd ?? null,
  lockedExpenseCount: "lockedExpenseCount",
  autoSettlementsCreated: "autoSettlementsCreated",
  autoSettledTotalCents: "autoSettledTotalCents",
});

export type CycleResetGroupOutcomeResource = CronCycleResetGroupOutcomeResource;
export const CycleResetGroupOutcomeResource = CronCycleResetGroupOutcomeResource;

export interface CycleResetSummaryResource {
  runDate: IsoDateString;
  evaluatedGroups: number;
  remindersSent: number;
  reminderGroupsNotified: number;
  reminderGroupsSkippedAlreadySent: number;
  reminderGroupsSkippedDisabled: number;
  cyclesClosed: number;
  cyclesAlreadyClosed: number;
  manualGroupsLeftOpen: number;
  lockedExpenses: number;
  autoSettlementsCreated: number;
  autoSettledTotalCents: number;
  outcomes: CronCycleResetGroupOutcomeResource[];
}

export const CycleResetSummaryResource = createTransformer<
  CycleResetSummaryOutput,
  CycleResetSummaryResource
>("CycleResetSummaryResource", {
  runDate: "runDate",
  evaluatedGroups: "evaluatedGroups",
  remindersSent: "remindersSent",
  reminderGroupsNotified: "reminderGroupsNotified",
  reminderGroupsSkippedAlreadySent: "reminderGroupsSkippedAlreadySent",
  reminderGroupsSkippedDisabled: "reminderGroupsSkippedDisabled",
  cyclesClosed: "cyclesClosed",
  cyclesAlreadyClosed: "cyclesAlreadyClosed",
  manualGroupsLeftOpen: "manualGroupsLeftOpen",
  lockedExpenses: "lockedExpenses",
  autoSettlementsCreated: "autoSettlementsCreated",
  autoSettledTotalCents: "autoSettledTotalCents",
  outcomes: (src) => CronCycleResetGroupOutcomeResource.fromMany(src.outcomes),
});

export type CycleResetRunResource = CycleResetSummaryResource;
export const CycleResetRunResource = CycleResetSummaryResource;

export type RunCycleResetCronResponse = ApiResponse<CycleResetRunResource>;
