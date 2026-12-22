import { NextResponse, type NextRequest } from "next/server";
import { authController } from "@/controllers/auth.controller";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import {
  AUTH_ERROR_CODES,
  AdminServiceNotConfiguredError,
  DOMAIN_ERROR_CODES,
  DomainError,
  ServiceNotConfiguredError,
  type AuthErrorCode,
} from "@/lib/errors";

const SAFE_AUTH_ERROR_CODES = new Set<string>(Object.values(AUTH_ERROR_CODES));

function resolveCallbackErrorCode(err: unknown): AuthErrorCode {
  if (
    err instanceof ServiceNotConfiguredError ||
    err instanceof AdminServiceNotConfiguredError
  ) {
    return AUTH_ERROR_CODES.TEMPORARILY_UNAVAILABLE;
  }

  if (err instanceof DomainError) {
    switch (err.code) {
      case DOMAIN_ERROR_CODES.ACCESS_DENIED:
        return AUTH_ERROR_CODES.ACCESS_DENIED;
      case DOMAIN_ERROR_CODES.SERVICE_NOT_CONFIGURED:
      case DOMAIN_ERROR_CODES.ADMIN_SERVICE_NOT_CONFIGURED:
      case DOMAIN_ERROR_CODES.QUERY_TIMEOUT:
        return AUTH_ERROR_CODES.TEMPORARILY_UNAVAILABLE;
      case DOMAIN_ERROR_CODES.DATABASE_OPERATION_ERROR:
        return AUTH_ERROR_CODES.SERVER_ERROR;
      case DOMAIN_ERROR_CODES.VALIDATION_ERROR:
        return AUTH_ERROR_CODES.INVALID_CODE;
      default:
        break;
    }
  }

  if (err && typeof err === "object" && "code" in err) {
    const rawCode = (err as { code?: unknown }).code;
    if (typeof rawCode === "string") {
      const normalizedCode = rawCode.trim().toLowerCase();
      if (SAFE_AUTH_ERROR_CODES.has(normalizedCode)) {
        return normalizedCode as AuthErrorCode;
      }
    }
  }

  if (err instanceof Error) {
    const msg = err.message.trim().toLowerCase();
    if (SAFE_AUTH_ERROR_CODES.has(msg)) {
      return msg as AuthErrorCode;
    }
    if (
      msg.includes("access_denied") ||
      msg.includes("access denied") ||
      msg.includes("cancelled") ||
      msg.includes("canceled")
    ) {
      return AUTH_ERROR_CODES.ACCESS_DENIED;
    }
    if (msg.includes("otp_expired") || msg.includes("expired")) {
      return AUTH_ERROR_CODES.OTP_EXPIRED;
    }
    if (
      msg.includes("invalid_code") ||
      msg.includes("invalid code") ||
      msg.includes("invalid_grant") ||
      msg.includes("invalid grant") ||
      msg.includes("code verifier") ||
      msg.includes("pkce")
    ) {
      return AUTH_ERROR_CODES.INVALID_CODE;
    }
    if (
      msg.includes("temporarily_unavailable") ||
      msg.includes("temporarily unavailable") ||
      msg.includes("service unavailable") ||
      msg.includes("timeout") ||
      msg.includes("timed out") ||
      msg.includes("econnreset")
    ) {
      return AUTH_ERROR_CODES.TEMPORARILY_UNAVAILABLE;
    }
    if (
      msg.includes("server_error") ||
      msg.includes("server error") ||
      msg.includes("internal error")
    ) {
      return AUTH_ERROR_CODES.SERVER_ERROR;
    }
  }

  return AUTH_ERROR_CODES.AUTH_FAILED;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const oauthError = requestUrl.searchParams.get("error");
  const rawNext =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");
  const next = rawNext
    ? sanitizeRedirectPath(rawNext, DEFAULT_AUTH_REDIRECT)
    : null;

  try {
    const result = await authController.handleCallback({
      code,
      oauthError,
      next,
      origin: requestUrl.origin,
    });

    const parsedTarget = new URL(result.redirectUrl, requestUrl.origin);
    const safeLocation =
      parsedTarget.origin === requestUrl.origin
        ? parsedTarget.toString()
        : new URL("/login", requestUrl.origin).toString();
    return new NextResponse(null, {
      status: 307,
      headers: { Location: safeLocation },
    });
  } catch (err) {
    const fallbackUrl = new URL("/login", requestUrl.origin);
    fallbackUrl.searchParams.set("error", resolveCallbackErrorCode(err));
    return NextResponse.redirect(fallbackUrl);
  }
}
