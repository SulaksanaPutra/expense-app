import { redirect } from "next/navigation";
import { LoginForm } from "./components/login-form";
import { getAuthenticatedUser } from "@/lib/auth/guards";
import {
  DEFAULT_AUTH_REDIRECT,
  resolveRedirectParam,
} from "@/lib/auth/redirects";

const SAFE_LOGIN_ERRORS: Record<string, string> = {
  access_denied: "Sign-in was cancelled or denied. Please try again.",
  otp_expired:
    "Your sign-in link is invalid or has expired. Please request a new one.",
  invalid_code:
    "Your sign-in link is invalid or has expired. Please request a new one.",
  server_error:
    "Authentication service is temporarily unavailable. Please try again.",
  temporarily_unavailable:
    "Authentication service is temporarily unavailable. Please try again.",
  auth_failed: "Authentication failed. Please try signing in again.",
};

const ALLOWED_LOGIN_ERROR_MESSAGES = new Set<string>([
  ...Object.values(SAFE_LOGIN_ERRORS),
  "Your sign-in link is invalid or has expired. Please request a new one.",
  "Authentication failed. Please try signing in again.",
]);

function resolveSafeLoginError(
  rawError: string | string[] | undefined,
): string | undefined {
  const candidate =
    typeof rawError === "string"
      ? rawError.trim()
      : Array.isArray(rawError) && typeof rawError[0] === "string"
        ? rawError[0].trim()
        : "";

  if (!candidate) {
    return undefined;
  }

  if (Object.hasOwn(SAFE_LOGIN_ERRORS, candidate)) {
    return SAFE_LOGIN_ERRORS[candidate];
  }

  if (ALLOWED_LOGIN_ERROR_MESSAGES.has(candidate)) {
    return candidate;
  }

  return "Authentication failed. Please try signing in again.";
}

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = resolveRedirectParam(params, DEFAULT_AUTH_REDIRECT);
  const user = await getAuthenticatedUser();

  if (user) {
    redirect(nextPath);
  }

  const initialError = resolveSafeLoginError(params.error);

  return (
    <main
      id="login-page"
      data-testid="login-page"
      className="flex min-h-dvh w-full items-center justify-center bg-canvas-parchment px-4 py-6 sm:py-12"
    >
      <LoginForm nextPath={nextPath} initialError={initialError} />
    </main>
  );
}
