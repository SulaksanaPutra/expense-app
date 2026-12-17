"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, KeyRound, Mail } from "lucide-react";
import { GoogleMark } from "@/components/shared/google-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
        aria-label="Continue with Passkey"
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
        aria-label="Continue with Google"
        onClick={onGoogleClick}
        leftIcon={<GoogleMark />}
      >
        {isSendingGoogle ? "Connecting to Google..." : "Continue with Google"}
      </Button>

      <form
        id="join-group-magic-link-form"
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
          aria-label="Send Magic Link"
          leftIcon={<Mail className="h-4 w-4" />}
        >
          {isSendingMagicLink ? "Sending Magic Link..." : "Send Magic Link"}
        </Button>
      </form>

      <Link
        id="join-group-signin-link"
        href={loginHref}
        aria-label={`Sign in to Join ${groupName}`}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-primary px-6 text-headline-sm font-medium text-on-primary transition-colors hover:bg-primary-focus focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
      >
        <span>Sign in to Join {groupName}</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
