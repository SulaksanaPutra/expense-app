"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, KeyRound, Mail } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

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

interface UnauthenticatedJoinActionsProps {
  groupName: string;
  loginHref: string;
  authEmail: string;
  emailError?: string;
  emailInputRef: React.RefObject<HTMLInputElement | null>;
  isPasskeyBusy: boolean;
  isSendingGoogle: boolean;
  isSendingMagicLink: boolean;
  isJoining: boolean;
  isAuthBusy: boolean;
  onPasskeyClick: () => void;
  onGoogleClick: () => void;
  onMagicLinkSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onEmailChange: (value: string) => void;
}

export function UnauthenticatedJoinActions({
  groupName,
  loginHref,
  authEmail,
  emailError,
  emailInputRef,
  isPasskeyBusy,
  isSendingGoogle,
  isSendingMagicLink,
  isJoining,
  isAuthBusy,
  onPasskeyClick,
  onGoogleClick,
  onMagicLinkSubmit,
  onEmailChange,
}: UnauthenticatedJoinActionsProps) {
  return (
    <div className="mt-5 flex flex-col gap-3.5">
      <p className="text-body-sm leading-relaxed text-ink-muted-48">
        Sign in with a Passkey, Google, or Magic Link to accept this 14-day
        invitation and join{" "}
        <span className="font-medium text-ink">{groupName}</span>.
      </p>

      <Button
        id="join-group-passkey-btn"
        type="button"
        variant="secondary"
        size="md"
        fullWidth
        loading={isPasskeyBusy}
        disabled={isSendingGoogle || isSendingMagicLink || isJoining}
        onClick={onPasskeyClick}
        leftIcon={<KeyRound className="h-4 w-4 text-primary" />}
      >
        {isPasskeyBusy ? "Verifying Passkey..." : "Continue with Passkey"}
      </Button>

      <Button
        id="join-group-google-btn"
        type="button"
        variant="secondary"
        size="md"
        fullWidth
        loading={isSendingGoogle}
        disabled={isPasskeyBusy || isSendingMagicLink || isJoining}
        onClick={onGoogleClick}
        leftIcon={<GoogleMark />}
      >
        {isSendingGoogle ? "Connecting to Google..." : "Continue with Google"}
      </Button>

      <form
        noValidate
        onSubmit={onMagicLinkSubmit}
        className="flex flex-col gap-2.5 border-t border-hairline pt-3"
        aria-label="Sign in with magic link"
      >
        <Input
          ref={emailInputRef}
          id="join-magic-email"
          name="email"
          type="email"
          label="Email for Magic Link"
          placeholder="you@example.com"
          autoComplete="email"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint="done"
          required
          value={authEmail}
          onChange={(e) => onEmailChange(e.target.value)}
          error={emailError}
          disabled={isAuthBusy}
        />
        <Button
          id="join-group-magic-link-btn"
          type="submit"
          variant="secondary"
          size="md"
          fullWidth
          loading={isSendingMagicLink}
          disabled={isPasskeyBusy || isSendingGoogle || isJoining}
          leftIcon={<Mail className="h-4 w-4" />}
        >
          {isSendingMagicLink ? "Sending Magic Link..." : "Send Magic Link"}
        </Button>
      </form>

      <Link
        id="join-group-signin-link"
        href={loginHref}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-primary px-6 text-headline-sm font-medium text-on-primary transition-colors hover:bg-primary-focus focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
      >
        <span>Sign in to Join {groupName}</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
