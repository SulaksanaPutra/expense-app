import type {
  AiBuilderChatDataResource,
  AiBuilderChatRequest,
  AiBuilderChatResponse,
  AiQuickChatDataResource,
  AiQuickChatRequest,
  AiQuickChatResponse,
} from "@/dto/ai-reports";
import type {
  ReportSpecRequest,
  ReportSpecResource,
  ReportTemplateResource,
} from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";

export { REPORT_TEMPLATE_LIMITS } from "@/dto/report-templates";

export const AI_REPORT_RESPONSE_SOURCE = {
  GEMINI: "GEMINI",
  INTERNAL: "INTERNAL",
} as const;

export type AiReportResponseSource =
  (typeof AI_REPORT_RESPONSE_SOURCE)[keyof typeof AI_REPORT_RESPONSE_SOURCE];

export const AI_REPORT_FALLBACK_REASON = {
  OFFLINE: "OFFLINE",
  NETWORK_ERROR: "NETWORK_ERROR",
  TIMEOUT: "TIMEOUT",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
} as const;

export type AiReportFallbackReason =
  (typeof AI_REPORT_FALLBACK_REASON)[keyof typeof AI_REPORT_FALLBACK_REASON];

export const AI_REPORT_INTERNAL_OUTCOME = {
  HANDLED: "HANDLED",
  NEEDS_AI: "NEEDS_AI",
  UNSUPPORTED: "UNSUPPORTED",
  CLARIFY: "CLARIFY",
} as const;

export type AiReportInternalOutcome =
  (typeof AI_REPORT_INTERNAL_OUTCOME)[keyof typeof AI_REPORT_INTERNAL_OUTCOME];

export const AI_REPORT_CLIENT_LIMITS = {
  CLIENT_TIMEOUT_MS: 20_000,
  PROBE_TIMEOUT_MS: 8_000,
  FALLBACK_COOLDOWN_MS: 60_000,
  PREVIEW_CAPTURE_TIMEOUT_MS: 800,
  MAX_CONTEXT_HANDSHAKE_ENTRIES: 6,
} as const;

export const AI_REPORT_CLIENT_MESSAGES = {
  INTERNAL_MODE_OFFLINE_LABEL: "Offline mode",
  INTERNAL_MODE_BADGE: "Internal",
  RECONNECT_LABEL: "Reconnect",
  RECONNECTING_LABEL: "Reconnecting...",
  STILL_OFFLINE_LABEL: "Still offline",
  OFFLINE_UNRECOGNIZED_MESSAGE:
    "I couldn't understand that request while live AI is unavailable. Pick from the deterministic filters and behaviors below to update your report.",
  OFFLINE_QUICK_CHAT_UNRECOGNIZED_MESSAGE:
    "Live AI is unavailable right now. Try asking for total spend this month, spend by category, or spend by payer.",
  INSPECT_BANNER_TEXT:
    "Click any section of the report preview to attach it to your next message.",
  INSPECT_CANCEL_LABEL: "Cancel inspect",
} as const;

export const AI_REPORT_INSPECT_TARGET_ID = {
  TITLE_SUMMARY: "report-title-summary",
  FILTER_BAR: "report-filter-bar",
  TIME_WINDOW: "report-time-window",
  GROUPING_METRICS: "report-grouping-metrics",
  TABLE_COLUMNS_SORT: "report-table-columns-sort",
  DATA_TABLE: "report-data-table",
} as const;

export type AiReportInspectTargetId =
  (typeof AI_REPORT_INSPECT_TARGET_ID)[keyof typeof AI_REPORT_INSPECT_TARGET_ID];

export type AiReportInspectTargetKind =
  "section" | "filter" | "control" | "table" | "column";

export interface AiReportInspectTargetEntry {
  id: AiReportInspectTargetId;
  label: string;
  kind: AiReportInspectTargetKind;
  targetKey?: string;
}

export interface ReportInspectTargetEntry {
  id: AiReportInspectTargetId;
  selector: string;
  label: string;
  kind: AiReportInspectTargetKind;
}

export interface AiReportInspectedTarget {
  id: AiReportInspectTargetId;
  label: string;
  kind: AiReportInspectTargetKind;
  targetKey?: string;
  textSnippet?: string;
  previewImageDataUrl?: string;
}

export interface AiReportCooldownState {
  untilMs: number;
  reason: AiReportFallbackReason | null;
}

export type DeterministicOptionGroupKey =
  | "categories"
  | "paidByIds"
  | "splitMethods"
  | "isLocked"
  | "search"
  | "timeWindow"
  | "groupBy"
  | "metrics"
  | "sortField"
  | "sortDirection";

export type DeterministicOptionSection = "filter" | "behavior";

export interface DeterministicOptionItem {
  value: string;
  label: string;
  selected: boolean;
  inferred?: boolean;
  disabled?: boolean;
}

export interface DeterministicOptionGroup {
  key: DeterministicOptionGroupKey;
  section: DeterministicOptionSection;
  label: string;
  selectionMode: "single" | "multi" | "toggle" | "text";
  maxSelections?: number;
  options: DeterministicOptionItem[];
  textValue?: string;
}

export interface DeterministicReportOptionCatalog {
  filters: DeterministicOptionGroup[];
  behaviors: DeterministicOptionGroup[];
  summary: string;
}

export interface AiReportContextHandshakeEntry {
  source: "INTERNAL" | "USER_SELECTION" | "INSPECT_TARGET";
  summary: string;
  timestamp: string;
}

export const REPORT_TIME_WINDOW = {
  SINGLE_CYCLE: "SINGLE_CYCLE",
  TRAILING_3_CYCLES: "TRAILING_3_CYCLES",
  TRAILING_6_CYCLES: "TRAILING_6_CYCLES",
  YEAR_TO_DATE: "YEAR_TO_DATE",
} as const;

export type ReportTimeWindow =
  (typeof REPORT_TIME_WINDOW)[keyof typeof REPORT_TIME_WINDOW];

export const REPORT_GROUP_BY = {
  GROUP_ID: "group_id",
  PAID_BY: "paid_by",
  CATEGORY: "category",
  CYCLE_SLUG: "cycle_slug",
  SPLIT_METHOD: "split_method",
  IS_LOCKED: "is_locked",
} as const;

export type ReportGroupBy =
  (typeof REPORT_GROUP_BY)[keyof typeof REPORT_GROUP_BY];

export const REPORT_METRIC = {
  SUM_AMOUNT: "SUM_AMOUNT",
  COUNT: "COUNT",
  AVG_AMOUNT: "AVG_AMOUNT",
  MAX_EXPENSE_DATE: "MAX_EXPENSE_DATE",
} as const;

export type ReportMetric = (typeof REPORT_METRIC)[keyof typeof REPORT_METRIC];

export const REPORT_SORT_FIELD = {
  EXPENSE_DATE: "expense_date",
  AMOUNT_CENTS: "amount_cents",
  CATEGORY: "category",
  DESCRIPTION: "description",
  CYCLE_SLUG: "cycle_slug",
  SPLIT_METHOD: "split_method",
  IS_LOCKED: "is_locked",
  CURRENCY: "currency",
  SUM_AMOUNT: "SUM_AMOUNT",
  COUNT: "COUNT",
  AVG_AMOUNT: "AVG_AMOUNT",
  MAX_EXPENSE_DATE: "MAX_EXPENSE_DATE",
} as const;

export type ReportSortField =
  (typeof REPORT_SORT_FIELD)[keyof typeof REPORT_SORT_FIELD];

export const REPORT_SORT_DIRECTION = {
  ASC: "ASC",
  DESC: "DESC",
} as const;

export type ReportSortDirection =
  (typeof REPORT_SORT_DIRECTION)[keyof typeof REPORT_SORT_DIRECTION];

export const SPLIT_METHOD = {
  EQUAL: "EQUAL",
  PERCENTAGE: "PERCENTAGE",
  EXACT: "EXACT",
  SHARES: "SHARES",
} as const;

export type SplitMethod = (typeof SPLIT_METHOD)[keyof typeof SPLIT_METHOD];

export const EXPENSE_CATEGORY = {
  GROCERIES: "Groceries",
  HOUSING_UTILITIES: "Housing & Utilities",
  DINING_SOCIAL: "Dining & Social",
  TRAVEL_FUEL: "Travel & Fuel",
  SUPPLIES_MISC: "Supplies & Misc",
  ENTERTAINMENT: "Entertainment",
  GENERAL: "General",
} as const;

export const AI_REPORT_LIMITS = {
  MAX_MESSAGES: 50,
  MAX_MESSAGE_LENGTH: 2000,
  MAX_SEARCH_LENGTH: 200,
  MAX_CATEGORIES: 50,
  MAX_CATEGORY_LENGTH: 80,
  MAX_METRICS: 4,
} as const;

export const AI_REPORT_PENDING_ACTION = {
  ADD_FILTER: "ADD_FILTER",
  REMOVE_FILTER: "REMOVE_FILTER",
  ADD_COLUMN: "ADD_COLUMN",
  REMOVE_COLUMN: "REMOVE_COLUMN",
  RENAME_REPORT: "RENAME_REPORT",
} as const;

export type AiReportPendingAction =
  (typeof AI_REPORT_PENDING_ACTION)[keyof typeof AI_REPORT_PENDING_ACTION];

export interface InternalReportTurnInput {
  message: string;
  currentSpec: ReportSpecRequest;
  anchorCycleSlug: string;
  availablePayers?: Array<{ id: string; label: string }>;
  selectedTarget?: AiReportInspectedTarget | null;
  pendingAction?: AiReportPendingAction | null;
}

export interface InternalReportTurnResult {
  outcome: AiReportInternalOutcome;
  assistantMessage: string;
  suggestedName: string | null;
  suggestedDescription: string | null;
  spec: ReportSpecRequest | null;
  clarificationCandidates: Array<{
    id: string;
    label: string;
    entityType: "USER" | "GROUP";
  }>;
  optionCatalog: DeterministicReportOptionCatalog;
  changeSummary: string | null;
  quickChips?: string[];
  pendingAction?: AiReportPendingAction | null;
}

export interface ReportClientErrorResult {
  ok: false;
  status: number;
  code?: string;
  tone: "warning" | "error";
  title: string;
  description: string;
}

export interface ReportBuilderClientSuccess {
  ok: true;
  responseSource: AiReportResponseSource;
  fallbackReason: AiReportFallbackReason | null;
  data: AiBuilderChatDataResource;
  optionCatalog: DeterministicReportOptionCatalog;
  changeSummary?: string | null;
  quickChips?: string[];
  pendingAction?: AiReportPendingAction | null;
  rejectedOffline?: boolean;
  meta?: AiBuilderChatResponse["meta"];
}

export type ReportBuilderClientResult =
  ReportBuilderClientSuccess | ReportClientErrorResult;

export interface QuickReportChatClientSuccess {
  ok: true;
  responseSource: AiReportResponseSource;
  fallbackReason: AiReportFallbackReason | null;
  data: AiQuickChatDataResource;
  optionCatalog: DeterministicReportOptionCatalog;
  changeSummary?: string | null;
  quickChips?: string[];
  pendingAction?: AiReportPendingAction | null;
  rejectedOffline?: boolean;
  meta?: AiQuickChatResponse["meta"];
}

export type QuickReportChatClientResult =
  QuickReportChatClientSuccess | ReportClientErrorResult;

export type ReportProbeResult =
  { ok: true } | { ok: false; reason: AiReportFallbackReason };

export interface SendReportBuilderMessageParams {
  messages: AiBuilderChatRequest["messages"];
  currentSpec: ReportSpecRequest;
  anchorCycleSlug: string;
  groupId?: string;
  groups?: AiBuilderChatRequest["groups"];
  availablePayers?: Array<{ id: string; label: string }>;
  handshakeEntries?: AiReportContextHandshakeEntry[];
  selectedTarget?: AiReportInspectedTarget | null;
  pendingAction?: AiReportPendingAction | null;
  forceLive?: boolean;
  timeoutMs?: number;
  cooldownMs?: number;
  cooldownState?: AiReportCooldownState;
  now?: () => number;
  isOnline?: () => boolean;
  signal?: AbortSignal;
}

export interface SendQuickReportChatMessageParams {
  messages: AiQuickChatRequest["messages"];
  currentSpec?: ReportSpecRequest | null;
  activeGroupId?: string | null;
  anchorCycleSlug?: string;
  groups?: AiQuickChatRequest["groups"];
  availablePayers?: Array<{ id: string; label: string }>;
  handshakeEntries?: AiReportContextHandshakeEntry[];
  selectedTarget?: AiReportInspectedTarget | null;
  pendingAction?: AiReportPendingAction | null;
  forceLive?: boolean;
  timeoutMs?: number;
  cooldownMs?: number;
  cooldownState?: AiReportCooldownState;
  now?: () => number;
  isOnline?: () => boolean;
  signal?: AbortSignal;
}

export interface ProbeReportLiveAiParams {
  anchorCycleSlug?: string;
  groupId?: string;
  currentSpec?: ReportSpecRequest | null;
  timeoutMs?: number;
  cooldownMs?: number;
  cooldownState?: AiReportCooldownState;
  now?: () => number;
  isOnline?: () => boolean;
  signal?: AbortSignal;
}

export interface QuickReportChatTurn {
  id: string;
  role: AiQuickChatRequest["messages"][number]["role"];
  content: string;
  data?: AiQuickChatDataResource | null;
  meta?: Partial<NonNullable<ReportExecutionResponse["meta"]>> | null;
  isSaved?: boolean;
  responseSource?: AiReportResponseSource;
  fallbackReason?: AiReportFallbackReason | null;
  changeSummary?: string | null;
  rejectedOffline?: boolean;
  quickChips?: string[];
  snapshot?: {
    currentSpec: ReportSpecRequest;
    handshakeEntries: AiReportContextHandshakeEntry[];
  };
}

export interface QuickReportChatBanner {
  tone: "error" | "warning" | "success" | "info";
  title: string;
  description?: string;
}

export interface AiReportBuilderMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  responseSource?: AiReportResponseSource;
  interpretedSpec?: ReportSpecResource | null;
  resolvedEntities?: AiBuilderChatDataResource["resolvedEntities"];
  clarificationCandidates?: AiBuilderChatDataResource["clarificationCandidates"];
}

export interface UseAiReportBuilderParams {
  open: boolean;
  mode: "create" | "edit" | "handoff";
  initialTemplate?: ReportTemplateResource | null;
  initialSpec?: ReportSpecRequest | null;
  initialName?: string | null;
  activeGroupId: string;
  groupIds?: string[];
  groups?: AiBuilderChatRequest["groups"];
  cycle: string;
  navHrefForReport: (templateId: string) => string;
  onClose: () => void;
  onSaved?: (template: ReportTemplateResource) => void;
}

export interface UseQuickReportChatParams {
  groupId?: string;
  cycleSlug?: string;
  groups?: AiQuickChatRequest["groups"];
  onSavedTemplate?: () => void;
}
