"use client";

import * as React from "react";
import { KeyRound, Mail, Wallet } from "lucide-react";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/utils/url-state";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSKEY_DISABLED_SIGNIN_MESSAGE =
  "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.";

function isPasskeyDisabledError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return typeof error === "string"
      ? /404|501|not found|not enabled|disabled|unsupported/i.test(error)
      : false;
  }
  const maybeErr = error as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (maybeErr.status === 404 || maybeErr.status === 501) {
    return true;
  }
  const text = [maybeErr.code, maybeErr.message]
    .filter((v): v is string => typeof v === "string")
    .join(" ");
  return /404|501|not found|not enabled|disabled|unsupported/i.test(text);
}

function validateEmail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Enter your email address.";
  }
  if (!EMAIL_PATTERN.test(trimmed)) {
    return "Enter an email address in the format you@example.com.";
  }
  return undefined;
}

function GoogleMark() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export interface LoginFormProps {
  nextPath?: string;
  initialError?: string;
}

export function LoginForm({ nextPath, initialError }: LoginFormProps) {
  const safeNext = React.useMemo(
    () => sanitizeRedirectPath(nextPath, DEFAULT_AUTH_REDIRECT),
    [nextPath],
  );
  const isInviteRedirect = safeNext.startsWith("/join/");

  const emailInputRef = React.useRef<HTMLInputElement>(null);
  const isSendingMagicLinkRef = React.useRef(false);
  const isSendingGoogleRef = React.useRef(false);
  const isSigningInPasskeyRef = React.useRef(false);

  const [email, setEmail] = React.useState("");
  const [hasEditedEmail, setHasEditedEmail] = React.useState(false);
  const [emailError, setEmailError] = React.useState<string | undefined>();
  const [authError, setAuthError] = React.useState<string | undefined>(
    initialError || undefined,
  );
  const [magicLinkSentTo, setMagicLinkSentTo] = React.useState<
    string | undefined
  >();
  const [isSendingMagicLink, setIsSendingMagicLink] = React.useState(false);
  const [isSendingGoogle, setIsSendingGoogle] = React.useState(false);
  const [isSigningInPasskey, setIsSigningInPasskey] = React.useState(false);

  const isBusy = isSendingMagicLink || isSendingGoogle || isSigningInPasskey;

  const handleEmailChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value;
    setEmail(nextValue);
    if (!hasEditedEmail) {
      setHasEditedEmail(true);
    }
    if (emailError) {
      setEmailError(undefined);
    }
    if (authError) {
      setAuthError(undefined);
    }
    if (magicLinkSentTo) {
      setMagicLinkSentTo(undefined);
    }
  };

  const handleEmailBlur = () => {
    if (!hasEditedEmail) {
      return;
    }
    setEmailError(validateEmail(email));
  };

  const handleMagicLinkSubmit = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (isSendingMagicLinkRef.current) {
      return;
    }
    setAuthError(undefined);

    const validationError = validateEmail(email);
    if (validationError) {
      setEmailError(validationError);
      emailInputRef.current?.focus();
      return;
    }

    const trimmedEmail = email.trim();
    isSendingMagicLinkRef.current = true;
    setIsSendingMagicLink(true);
    setMagicLinkSentTo(undefined);

    try {
      const response = await fetch("/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          redirectTo: safeNext,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        data?: { sent?: boolean };
        error?: string;
      };

      if (!response.ok || !payload.data?.sent) {
        setAuthError(
          payload.error || "Unable to send magic link. Please try again.",
        );
        return;
      }

      setMagicLinkSentTo(trimmedEmail);
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : "Unable to send magic link. Please try again.",
      );
    } finally {
      isSendingMagicLinkRef.current = false;
      setIsSendingMagicLink(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isSendingGoogleRef.current) {
      return;
    }
    isSendingGoogleRef.current = true;
    setAuthError(undefined);
    setMagicLinkSentTo(undefined);
    setIsSendingGoogle(true);

    try {
      const response = await fetch("/api/auth/oauth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirectTo: safeNext }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        data?: { redirectUrl?: string };
        error?: string;
      };

      if (!response.ok || !payload.data?.redirectUrl) {
        setAuthError(
          payload.error || "Unable to start Google sign-in. Please try again.",
        );
        setIsSendingGoogle(false);
        return;
      }

      window.location.assign(payload.data.redirectUrl);
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : "Unable to start Google sign-in. Please try again.",
      );
      setIsSendingGoogle(false);
    } finally {
      isSendingGoogleRef.current = false;
    }
  };

  const handlePasskeySignIn = async () => {
    if (isSigningInPasskeyRef.current) {
      return;
    }
    setAuthError(undefined);
    setMagicLinkSentTo(undefined);

    if (
      typeof window === "undefined" ||
      !("PublicKeyCredential" in window)
    ) {
      setAuthError(
        "Passkeys are not supported in this browser. Sign in with Magic Link or Google instead.",
      );
      return;
    }

    isSigningInPasskeyRef.current = true;
    setIsSigningInPasskey(true);
    try {
      const response = await fetch("/api/auth/passkey/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirectTo: safeNext }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        data?: { redirectUrl?: string };
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        const errInfo = {
          status: response.status,
          code: payload.code,
          message: payload.error,
        };
        setAuthError(
          isPasskeyDisabledError(errInfo)
            ? payload.error || PASSKEY_DISABLED_SIGNIN_MESSAGE
            : payload.error || "Passkey sign-in failed. Please try again.",
        );
        setIsSigningInPasskey(false);
        return;
      }

      window.location.assign(payload.data?.redirectUrl || safeNext);
    } catch (error) {
      if (isPasskeyDisabledError(error)) {
        setAuthError(PASSKEY_DISABLED_SIGNIN_MESSAGE);
      } else if (
        error instanceof Error &&
        (error.name === "NotAllowedError" || error.name === "AbortError")
      ) {
        setAuthError("Passkey sign-in was cancelled or timed out.");
      } else {
        setAuthError(
          error instanceof Error
            ? error.message
            : "Unable to sign in with passkey. Please try again.",
        );
      }
      setIsSigningInPasskey(false);
    } finally {
      isSigningInPasskeyRef.current = false;
    }
  };

  return (
    <Card padding="lg" className="w-full max-w-md">
      <div className="mb-6">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-white"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </span>
          <p className="font-display text-body-sm font-semibold tracking-tight text-primary">
            LedgerSplit
          </p>
        </div>
        <h1 className="mt-2 font-display text-2xl font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
          Sign in to your ledger
        </h1>
        <p className="mt-2 text-sm font-normal leading-relaxed text-ink-muted-48">
          {isInviteRedirect
            ? "Sign in with Email, Google, or a Passkey to accept your group invitation."
            : "Track shared household expenses and settle up with your group."}
        </p>
      </div>

      {authError && (
        <AlertBanner
          tone="error"
          title="Sign-in failed"
          description={authError}
          onDismiss={() => setAuthError(undefined)}
          className="mb-5"
        />
      )}

      {magicLinkSentTo && (
        <AlertBanner
          tone="success"
          title="Check your email"
          description={`We sent a magic sign-in link to ${magicLinkSentTo}. Open the link in your inbox to continue.`}
          className="mb-5"
        />
      )}

      <form
        noValidate
        onSubmit={handleMagicLinkSubmit}
        className="flex flex-col gap-4"
        aria-label="Sign in with magic link"
      >
        <Input
          ref={emailInputRef}
          id="login-email"
          name="email"
          type="email"
          label="Email address"
          placeholder="you@example.com"
          hint="We will email you a one-time link for passwordless sign-in."
          autoComplete="email"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint="done"
          required
          value={email}
          onChange={handleEmailChange}
          onBlur={handleEmailBlur}
          error={emailError}
          readOnly={isBusy}
        />

        <Button
          id="login-magic-link-submit-button"
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isSendingMagicLink}
          disabled={isSendingGoogle || isSigningInPasskey}
          leftIcon={<Mail className="h-4 w-4" />}
        >
          {isSendingMagicLink ? "Sending Magic Link..." : "Send Magic Link"}
        </Button>
      </form>

      <div
        className="my-5 flex items-center gap-3 text-xs font-medium text-ink-muted-48"
        role="separator"
        aria-orientation="horizontal"
      >
        <span className="h-px flex-1 bg-hairline" aria-hidden="true" />
        <span>or</span>
        <span className="h-px flex-1 bg-hairline" aria-hidden="true" />
      </div>

      <div className="flex flex-col gap-3">
        <Button
          id="login-google-signin-button"
          type="button"
          variant="secondary"
          size="lg"
          fullWidth
          loading={isSendingGoogle}
          disabled={isSendingMagicLink || isSigningInPasskey}
          onClick={handleGoogleSignIn}
          leftIcon={<GoogleMark />}
        >
          {isSendingGoogle ? "Connecting to Google..." : "Continue with Google"}
        </Button>

        <Button
          id="login-passkey-signin-button"
          type="button"
          variant="secondary"
          size="lg"
          fullWidth
          loading={isSigningInPasskey}
          disabled={isSendingMagicLink || isSendingGoogle}
          onClick={handlePasskeySignIn}
          leftIcon={<KeyRound className="h-4 w-4 text-primary" />}
        >
          {isSigningInPasskey ? "Verifying Passkey..." : "Sign in with Passkey"}
        </Button>
      </div>
    </Card>
  );
}
