export type PageId = "/expenses" | "/dashboard" | "/split-groups" | "/settings";

export type GroupScope =
  | "all-groups"
  | "usd-group"
  | "non-usd-group"
  | "archived-group"
  | "locked-cycle";

export type UserRole = "owner" | "member" | "viewer";

export type DataState = "empty" | "seeded" | "multi-group" | "mixed-currency";

export type Perturbation =
  | "none"
  | "cancel-and-restart"
  | "switch-group-mid-flow"
  | "close-reopen-panel"
  | "reload-mid-flow"
  | "abort-in-flight";

export type UserGoal =
  | "create-expense"
  | "edit-expense"
  | "create-group"
  | "recover-from-perturbation"
  | "guard-locked-or-archived"
  | "cross-currency-expense";

export interface EntryState {
  pageId: PageId;
  scope: GroupScope;
  role: UserRole;
  dataState: DataState;
  activeGroupId: string | null;
  cycle?: string;
}

export interface ExpectedSlots {
  merchant?: string;
  category?: string;
  amount?: string;
  date?: string;
  currency?: string;
  groupId?: string;
}

export interface JourneyHypothesis {
  id: string;
  title: string;
  goal: UserGoal;
  entryState: EntryState;
  utterance: string;
  followUpUtterances?: string[];
  expectsLiveAi: boolean;
  expectsGuidedStep?: number;
  expectsGuardOutcome?: boolean;
  expectedSlots: ExpectedSlots;
  perturbation: Perturbation;
  tags: string[];
}

export interface NetworkEvent {
  url: string;
  method: string;
  status: number;
  aborted?: boolean;
  responseBodySnippet?: string;
  timestampMs?: number;
}

export type OracleName =
  | "routing"
  | "slot-preservation"
  | "terminal-outcome"
  | "persistence";

export interface OracleResult {
  oracle: OracleName;
  passed: boolean;
  reason: string;
  details?: Record<string, unknown>;
}

export interface JourneyStepRecord {
  action: string;
  input?: string;
  observedText?: string;
  url?: string;
  timestampMs: number;
}

export interface ReproducerReport {
  seed: number;
  hypothesisId: string;
  title: string;
  entryState: EntryState;
  utterance: string;
  perturbation: Perturbation;
  steps: JourneyStepRecord[];
  networkTrace: NetworkEvent[];
  failedOracles: OracleResult[];
  createdAt: string;
}
