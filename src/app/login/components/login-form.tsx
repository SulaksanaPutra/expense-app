"use client";

import * as React from "react";
import { KeyRound, Mail, Wallet } from "lucide-react";
import { GoogleMark } from "@/components/shared/google-mark";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isPasskeyDisabledError } from "@/utils/auth-errors";
import { parseJsonSafe, fetchResponse} from "@/utils/http";
import { DEFAULT_AUTH_REDIRECT, sanitizeRedirectPath } from "@/utils/url-state";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSKEY_DISABLED_SIGNIN_MESSAGE =
  "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.";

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
      const response = await fetchResponse("/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          redirectTo: safeNext,
        }),
      });

      const payload = await parseJsonSafe<{
        data?: { sent?: boolean };
        error?: string;
      }>(response, {}, "login-form:magicLink");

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
      const response = await fetchResponse("/api/auth/oauth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirectTo: safeNext }),
      });

      const payload = await parseJsonSafe<{
        data?: { url?: string; redirectUrl?: string };
        error?: string;
      }>(response, {}, "login-form:googleSignIn");

      const targetUrl = payload.data?.url ?? payload.data?.redirectUrl;
      if (!response.ok || !targetUrl) {
        setAuthError(
          payload.error || "Unable to start Google sign-in. Please try again.",
        );
        setIsSendingGoogle(false);
        return;
      }

      window.location.assign(targetUrl);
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

    if (typeof window === "undefined" || !("PublicKeyCredential" in window)) {
      setAuthError(
        "Passkeys are not supported in this browser. Sign in with Magic Link or Google instead.",
      );
      return;
    }

    isSigningInPasskeyRef.current = true;
    setIsSigningInPasskey(true);
    try {
      const response = await fetchResponse("/api/auth/passkey/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirectTo: safeNext }),
      });

      const payload = await parseJsonSafe<{
        data?: { redirectUrl?: string };
        error?: string;
        code?: string;
        details?: { code?: string };
      }>(response, {}, "login-form:passkeySignIn");

      if (!response.ok) {
        const errInfo = {
          status: response.status,
          code: payload.details?.code ?? payload.code,
          message: payload.error,
        };
        setAuthError(
          isPasskeyDisabledError(errInfo)
            ? isPasskeyDisabledError(payload.error)
              ? payload.error || PASSKEY_DISABLED_SIGNIN_MESSAGE
              : PASSKEY_DISABLED_SIGNIN_MESSAGE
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
          id="login-auth-error-banner"
          tone="error"
          title="Sign-in failed"
          description={authError}
          onDismiss={() => setAuthError(undefined)}
          className="mb-5"
        />
      )}

      {magicLinkSentTo && (
        <AlertBanner
          id="login-magic-link-sent-banner"
          tone="success"
          title="Check your email"
          description={`We sent a magic sign-in link to ${magicLinkSentTo}. Open the link in your inbox to continue.`}
          className="mb-5"
        />
      )}

      <form
        id="login-magic-link-form"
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
          leftIcon={<Mail className="h-4 w-4" aria-hidden="true" />}
          aria-label={
            isSendingMagicLink ? "Sending Magic Link..." : "Send Magic Link"
          }
        >
          {isSendingMagicLink ? "Sending Magic Link..." : "Send Magic Link"}
        </Button>
      </form>

      <div
        id="login-methods-separator"
        className="my-5 flex items-center gap-3 text-xs font-medium text-ink-muted-48"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Or sign in another way"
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
          aria-label={
            isSendingGoogle ? "Connecting to Google..." : "Continue with Google"
          }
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
          leftIcon={
            <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
          }
          aria-label={
            isSigningInPasskey ? "Verifying Passkey..." : "Sign in with Passkey"
          }
        >
          {isSigningInPasskey ? "Verifying Passkey..." : "Sign in with Passkey"}
        </Button>
      </div>
    </Card>
  );
}
