export const HEALTH_STATUS = {
  OK: "ok",
  READY: "ready",
  DEGRADED: "degraded",
  ERROR: "error",
  MISSING: "missing",
  SKIPPED: "skipped",
} as const;

export type HealthStatus =
  (typeof HEALTH_STATUS)[keyof typeof HEALTH_STATUS];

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

export type DeviceType =
  (typeof DEVICE_TYPE)[keyof typeof DEVICE_TYPE];

export const SESSION_REVOKE_SCOPE = {
  LOCAL: "local",
  OTHERS: "others",
} as const;

export type SessionRevokeScope =
  (typeof SESSION_REVOKE_SCOPE)[keyof typeof SESSION_REVOKE_SCOPE];
