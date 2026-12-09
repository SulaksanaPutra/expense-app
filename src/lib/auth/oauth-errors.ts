export const SAFE_OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled or denied. Please try again.",
  otp_expired:
    "Your sign-in link is invalid or has expired. Please request a new one.",
  server_error:
    "Authentication service is temporarily unavailable. Please try again.",
  temporarily_unavailable:
    "Authentication service is temporarily unavailable. Please try again.",
};

export const GENERIC_AUTH_ERROR_MESSAGE =
  "Authentication failed. Please try signing in again.";

export function resolveSafeOAuthError(
  oauthError: string | null | undefined,
): string {
  const code = (oauthError ?? "").trim().toLowerCase();
  if (!Object.hasOwn(SAFE_OAUTH_ERROR_MESSAGES, code)) {
    return GENERIC_AUTH_ERROR_MESSAGE;
  }
  return SAFE_OAUTH_ERROR_MESSAGES[code] ?? GENERIC_AUTH_ERROR_MESSAGE;
}
