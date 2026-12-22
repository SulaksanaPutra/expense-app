export const HEALTH_STATUS = {
  OK: "ok",
  READY: "ready",
  DEGRADED: "degraded",
  ERROR: "error",
  MISSING: "missing",
  SKIPPED: "skipped",
} as const;

export type HealthStatus = (typeof HEALTH_STATUS)[keyof typeof HEALTH_STATUS];

export const BOOLEAN_STRING = {
  TRUE: "true",
  FALSE: "false",
} as const;

export type BooleanString =
  (typeof BOOLEAN_STRING)[keyof typeof BOOLEAN_STRING];

export const RESPONSE_FORMAT = {
  JSON: "json",
  REDIRECT: "redirect",
} as const;

export type ResponseFormat =
  (typeof RESPONSE_FORMAT)[keyof typeof RESPONSE_FORMAT];

export const OAUTH_PROVIDER = {
  GOOGLE: "google",
} as const;

export type OAuthProvider =
  (typeof OAUTH_PROVIDER)[keyof typeof OAUTH_PROVIDER];

export const DEVICE_TYPE = {
  DESKTOP: "desktop",
  MOBILE: "mobile",
  TABLET: "tablet",
} as const;

export type DeviceType = (typeof DEVICE_TYPE)[keyof typeof DEVICE_TYPE];

export const SESSION_REVOKE_SCOPE = {
  LOCAL: "local",
  OTHERS: "others",
} as const;

export type SessionRevokeScope =
  (typeof SESSION_REVOKE_SCOPE)[keyof typeof SESSION_REVOKE_SCOPE];

export const COMMON_DEFAULT = {
  GROUP_NAME: "Split Group",
  CURRENCY: "USD",
  USER_FULL_NAME: "LedgerSplit User",
} as const;

export const COMMON_CHAR = {
  SPACE: " ",
  ZERO: "0",
  AT: "@",
  DOT: ".",
  COMMA: ",",
} as const;

export const COMMON_RUNTIME = {
  ABORT_EVENT: "abort",
  ABORT_ERROR: "AbortError",
  TIMEOUT_ERROR: "TimeoutError",
} as const;

export const COMMON_ENCODING = {
  BASE64URL: "base64url",
  UTF8: "utf8",
} as const;

export const COMMON_HTTP_METHOD = {
  GET: "GET",
  HEAD: "HEAD",
} as const;

export const COMMON_FETCH_CACHE = {
  NO_STORE: "no-store",
} as const;

export const COMMON_DB_SELECT = {
  ALL: "*",
} as const;

export const COMMON_DB_COUNT = {
  EXACT: "exact",
} as const;

export const COMMON_AUTH_ROUTE = {
  CALLBACK: "/auth/callback",
  LOGIN: "/login",
  DASHBOARD: "/dashboard",
} as const;

export const COMMON_AUTH_QUERY_PARAM = {
  NEXT: "next",
  ERROR: "error",
} as const;

export const COMMON_HEALTH_LOG_EVENT = {
  CANCEL_BODY_FAILED: "healthService.cancelBodyFailed",
  PROBE_FAILED: "healthService.probeFailed",
} as const;

export const COMMON_SESSION_DEVICE_LABEL = {
  DEFAULT_CURRENT: "Web Browser · Current Session",
  CURRENT_LOCATION: "Current session",
  LOCALHOST_IP: "127.0.0.1",
} as const;

export const COMMON_SESSION_BROWSER = {
  DEFAULT: "Browser",
  EDGE: "Edge",
  FIREFOX: "Firefox",
  CHROME: "Chrome",
  SAFARI: "Safari",
  SAFARI_MOBILE: "Safari Mobile",
} as const;

export const COMMON_SESSION_OS = {
  UNKNOWN: "Unknown OS",
  DESKTOP: "Desktop",
  IOS: "iOS",
  IPADOS: "iPadOS",
  ANDROID: "Android",
  MACOS: "macOS",
  WINDOWS: "Windows",
  LINUX: "Linux",
} as const;

export const COMMON_SESSION_HARDWARE = {
  DESKTOP: "Desktop",
  IPHONE: "iPhone",
  IPAD: "iPad",
  ANDROID_DEVICE: "Android Device",
  MAC: "Mac",
  WINDOWS_PC: "Windows PC",
  LINUX_WORKSTATION: "Linux Workstation",
} as const;

export const COMMON_SSO_LABEL = {
  GOOGLE_WORKSPACE: "Google Workspace SSO",
} as const;

export const COMMON_SSO_STATUS_LABEL = {
  ACTIVE: "Active",
  AVAILABLE: "Available",
} as const;

export const COMMON_DEMO_AUTH = {
  DEFAULT_EMAIL: "demo@ledgersplit.test",
  DEFAULT_PASSWORD: "LedgerSplitDemo!2026",
  NODE_ENV_PRODUCTION: "production",
  ENABLED_FLAG: "true",
} as const;

export const COMMON_HEALTH_PROBE = {
  AUTH_HEALTH_PATH: "/auth/v1/health",
  REST_ROOT_PATH: ["", "rest", "v1", ""].join("/"),
  BEARER_PREFIX: "Bearer ",
} as const;

export const COMMON_POSTGREST_FILTER = {
  ILIKE_PREFIX: ".ilike.%",
  ILIKE_SUFFIX: "%",
  OR_SEPARATOR: ",",
} as const;

export const COMMON_SESSION_ID = {
  CURRENT_PREFIX: "session-current-",
} as const;

export const COMMON_SESSION_LOG_EVENT = {
  DECODE_TOKEN_FAILED: "security-sessions.service.decode_token_failed",
} as const;
