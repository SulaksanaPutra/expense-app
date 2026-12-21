export const HELPER_PAGE_ID = {
  DASHBOARD: "dashboard",
  EXPENSES: "expenses",
  SPLIT_GROUPS: "split-groups",
  SETTINGS: "settings",
  REPORTS: "reports",
} as const;

export type HelperPageId = (typeof HELPER_PAGE_ID)[keyof typeof HELPER_PAGE_ID];

export const HELPER_OPERATIONAL_PAGE_IDS = [
  HELPER_PAGE_ID.DASHBOARD,
  HELPER_PAGE_ID.EXPENSES,
  HELPER_PAGE_ID.SPLIT_GROUPS,
  HELPER_PAGE_ID.SETTINGS,
] as const;

export type HelperOperationalPageId =
  (typeof HELPER_OPERATIONAL_PAGE_IDS)[number];

export const HELPER_PAGE_PATH = {
  DASHBOARD: "/dashboard",
  EXPENSES: "/expenses",
  SPLIT_GROUPS: "/split-groups",
  SETTINGS: "/settings",
  REPORTS: "/reports",
} as const;

export type HelperPagePath =
  (typeof HELPER_PAGE_PATH)[keyof typeof HELPER_PAGE_PATH];

export const HELPER_HTTP_METHOD = {
  POST: "POST",
  PATCH: "PATCH",
} as const;

export type HelperHttpMethod =
  (typeof HELPER_HTTP_METHOD)[keyof typeof HELPER_HTTP_METHOD];

export const HELPER_RESPONSE_KIND = {
  EXPLANATION: "EXPLANATION",
  ACTION_PROPOSAL: "ACTION_PROPOSAL",
  REDIRECT_PROPOSAL: "REDIRECT_PROPOSAL",
} as const;

export type HelperResponseKind =
  (typeof HELPER_RESPONSE_KIND)[keyof typeof HELPER_RESPONSE_KIND];

export const HELPER_RESPONSE_SOURCE = {
  GEMINI: "GEMINI",
  INTERNAL: "INTERNAL",
} as const;

export type HelperResponseSource =
  (typeof HELPER_RESPONSE_SOURCE)[keyof typeof HELPER_RESPONSE_SOURCE];

export const HELPER_FALLBACK_REASON = {
  OFFLINE: "OFFLINE",
  NETWORK_ERROR: "NETWORK_ERROR",
  TIMEOUT: "TIMEOUT",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
} as const;

export type HelperFallbackReason =
  (typeof HELPER_FALLBACK_REASON)[keyof typeof HELPER_FALLBACK_REASON];

export const HELPER_CARD_STATUS = {
  READY: "READY",
  EXECUTING: "EXECUTING",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
} as const;

export type HelperCardStatus =
  (typeof HELPER_CARD_STATUS)[keyof typeof HELPER_CARD_STATUS];

export const HELPER_CHAT_ROLE = {
  USER: "user",
  ASSISTANT: "assistant",
} as const;

export type HelperChatRole =
  (typeof HELPER_CHAT_ROLE)[keyof typeof HELPER_CHAT_ROLE];

export const HELPER_ACTION_TYPE = {
  RECORD_SETTLEMENT: "RECORD_SETTLEMENT",
  CONFIRM_SETTLEMENT: "CONFIRM_SETTLEMENT",
  SEND_REMINDER: "SEND_REMINDER",
  CREATE_EXPENSE: "CREATE_EXPENSE",
  UPDATE_EXPENSE: "UPDATE_EXPENSE",
  ADD_EXPENSE_ADJUSTMENT: "ADD_EXPENSE_ADJUSTMENT",
  CREATE_GROUP: "CREATE_GROUP",
  UPDATE_GROUP: "UPDATE_GROUP",
  UPDATE_GROUP_SETTINGS: "UPDATE_GROUP_SETTINGS",
  INVITE_GROUP_MEMBER: "INVITE_GROUP_MEMBER",
  CLOSE_BILLING_CYCLE: "CLOSE_BILLING_CYCLE",
  UPDATE_USER_SETTINGS: "UPDATE_USER_SETTINGS",
  ADD_SETTLEMENT_HANDLE: "ADD_SETTLEMENT_HANDLE",
  UPDATE_SETTLEMENT_HANDLE: "UPDATE_SETTLEMENT_HANDLE",
  SET_DEFAULT_SETTLEMENT_HANDLE: "SET_DEFAULT_SETTLEMENT_HANDLE",
} as const;

export type HelperActionType =
  (typeof HELPER_ACTION_TYPE)[keyof typeof HELPER_ACTION_TYPE];

export const HELPER_PROPOSAL_REJECT_REASON = {
  DANGER_ZONE: "DANGER_ZONE",
  UNKNOWN_ACTION: "UNKNOWN_ACTION",
  OFF_PAGE: "OFF_PAGE",
  INVALID_PAYLOAD: "INVALID_PAYLOAD",
} as const;

export type HelperProposalRejectReason =
  (typeof HELPER_PROPOSAL_REJECT_REASON)[keyof typeof HELPER_PROPOSAL_REJECT_REASON];

export const HELPER_ERROR_REASON = {
  MISSING_API_KEY: "missing_api_key",
  DEADLINE_EXCEEDED: "deadline_exceeded",
  NETWORK_ERROR: "network_error",
  UPSTREAM_UNAVAILABLE: "upstream_unavailable",
  UPSTREAM_ERROR: "upstream_error",
  INVALID_JSON: "invalid_json",
  EMPTY_CANDIDATES: "empty_candidates",
  EMPTY_PARTS: "empty_parts",
  EMPTY_TEXT: "empty_text",
} as const;

export const HELPER_ENTITY_KIND = {
  GROUPS: "groups",
  MEMBERS: "members",
  EXPENSES: "expenses",
  SETTLEMENTS: "settlements",
  HANDLES: "handles",
} as const;

export type HelperEntityLookupKind =
  (typeof HELPER_ENTITY_KIND)[keyof typeof HELPER_ENTITY_KIND];

export const HELPER_LIMITS = {
  ENTITY_LIMIT: 10,
  MAX_TOOL_ROUNDS: 3,
  GEMINI_TIMEOUT_MS: 15_000,
  TOTAL_DEADLINE_MS: 35_000,
  CLIENT_TIMEOUT_MS: 45_000,
  FALLBACK_COOLDOWN_MS: 60_000,
  MAX_FOLLOW_UP_CHIPS: 4,
  MAX_HISTORY_TURNS: 10,
  MAX_MESSAGE_LENGTH: 1000,
  DEFAULT_TEMPERATURE: 0.2,
} as const;

export const HELPER_GEMINI_CONFIG = {
  DEFAULT_MODEL: "gemini-2.5-flash",
  THINKING_MODEL_PREFIX: "gemini-2.5",
  PING_PROMPT: "ping",
  ERROR_CODE_FIELD: "code",
  TELEMETRY_EVENT: "ai_helper_error",
  API_KEY_ENV: "GEMINI_API_KEY",
  MODEL_ENV: "GEMINI_MODEL",
  API_BASE: "https://generativelanguage.googleapis.com/v1beta/models",
  GENERATE_CONTENT_SUFFIX: ":generateContent",
  CONTENT_TYPE_HEADER: "Content-Type",
  CONTENT_TYPE_JSON: "application/json",
  API_KEY_HEADER: "x-goog-api-key",
  TOOL_NAME: "resolve_entities",
  ROLE_USER: "user",
  ROLE_MODEL: "model",
  PARAM_TYPE_OBJECT: "OBJECT",
  PARAM_TYPE_STRING: "STRING",
  ENTITY_KIND_FIELD: "entityKind",
  TOOL_DESCRIPTION:
    "Read-only RLS-scoped lookup returning up to 10 matching groups, members, expenses, settlements, or payout handles.",
  SYSTEM_PROMPT_INTRO: "You are the LedgerSplit Floating AI Helper.",
  SYSTEM_PROMPT_RULES:
    'Use resolve_entities when you need real UUIDs before proposing an action. Never invent UUIDs or propose destructive deletes/session revocations. Reply with a single JSON object: {"kind":"EXPLANATION"|"ACTION_PROPOSAL"|"REDIRECT_PROPOSAL","message":"concise reply","followUpChips":["chip1","chip2"],"actionType":"optional","payload":{},"previewFields":[{"label":"Field","value":"Value"}],"redirectPageId":"optional","redirectReason":"optional"}.',
  LIST_SEPARATOR: ", ",
  LINE_SEPARATOR: "\n",
  OPEN_BRACE: "{",
  CLOSE_BRACE: "}",
  EMPTY_STRING: "",
} as const;

export const HELPER_MESSAGES = {
  LIVE_AI_REACHABLE: "Live AI is reachable.",
  DANGER_ZONE_DECLINE:
    "Destructive danger-zone operations (deleting accounts, groups, or expenses, removing members, or revoking sessions) cannot be run through the AI helper. Use the dedicated controls in the app instead.",
  REPORTS_REDIRECT_REASON:
    "Analytics, spending breakdowns, and exportable reports are on the Reports page.",
  REPORTS_REDIRECT_MESSAGE:
    "You can view spending breakdowns and export printable or CSV reports on the Reports page.",
  ADMIN_ROLE_DECLINE:
    "That action requires an Admin role in this group. Your current role is Member, so please ask a group Admin to perform it.",
  ARCHIVED_GROUP_DECLINE:
    "This group is archived and read-only, so changes cannot be proposed while it is archived.",
  LOCKED_EXPENSE_DECLINE:
    "This billing cycle is locked, so existing expenses cannot be edited directly. You can add an offsetting ExpenseAdjustment instead.",
  LOCKED_CYCLE_DECLINE:
    "This billing cycle is already locked and cannot be modified directly.",
  LOCKED_CHIP_ADJUST: "Add an expense adjustment",
  LOCKED_CHIP_EXPLAIN: "Explain locked billing cycles",
  TOOL_LOOP_LIMIT_FALLBACK:
    "I reached the lookup limit while gathering details for that request. Please narrow down the group, member, or item name and try again.",
  INVALID_PROPOSAL_DECLINE:
    "I could not prepare a valid action proposal with the provided details. Please clarify the required fields and try again.",
  DEFAULT_EXPLANATION: "Here is what I can help you with on this page.",
  INTERNAL_MODE_OFFLINE_LABEL: "Offline mode",
  INTERNAL_MODE_ACTIVE_LABEL: "Internal helper",
  INTERNAL_MODE_BADGE: "Internal",
  RETRY_LIVE_LABEL: "Retry live AI",
  INTERNAL_OFFLINE_NOTICE:
    "You appear to be offline. Replies are generated locally by the built-in LedgerSplit helper.",
  INTERNAL_UNAVAILABLE_NOTICE:
    "Live AI is currently unavailable. Replies are generated locally by the built-in LedgerSplit helper.",
  INTERNAL_TIMEOUT_NOTICE:
    "Live AI took too long to respond. Replies are generated locally by the built-in LedgerSplit helper.",
  INTERNAL_NETWORK_NOTICE:
    "Could not reach live AI. Replies are generated locally by the built-in LedgerSplit helper.",
} as const;

export const HELPER_INTENT_PATTERN_SOURCE = {
  REPORT:
    "\\b(report|reports|export\\s+(?:csv|pdf)|download\\s+(?:csv|pdf|report)|monthly\\s+summary|spending\\s+chart|analytics|category\\s+breakdown|export\\s+expenses)\\b",
  DANGER_ZONE:
    "\\b(delete\\s+(?:my\\s+)?account|remove\\s+(?:my\\s+)?account|hard[\\s-]?delete|delete\\s+(?:the\\s+|this\\s+)?group|delete\\s+(?:the\\s+|this\\s+)?expense|remove\\s+(?:a\\s+|this\\s+)?member|kick\\s+member|revoke\\s+(?:all\\s+|other\\s+)?sessions?)\\b",
  ADMIN_ACTION:
    "\\b(close\\s+(?:the\\s+|this\\s+)?(?:billing\\s+)?cycle|update\\s+group\\s+settings|change\\s+group\\s+settings|rename\\s+(?:the\\s+|this\\s+)?group|update\\s+(?:the\\s+|this\\s+)?group|invite\\s+(?:a\\s+)?(?:new\\s+)?member|send\\s+(?:an?\\s+)?invite)\\b",
  MUTATION:
    "\\b(add|create|record|confirm|send|update|edit|change|close|invite|adjust|modify|set)\\b",
  EXPENSE_EDIT:
    "\\b(edit|update|change|modify|fix)\\s+(?:[^\\s]+\\s+){0,5}expenses?\\b",
  EXPENSE_ADJUSTMENT: "\\b(adjustment|adjust|offset)\\b",
  JSON_FENCE: "^```(?:json)?\\s*([\\s\\S]*?)\\s*```$",
} as const;

export const HELPER_REGEX_FLAGS = {
  CASE_INSENSITIVE: "i",
} as const;
