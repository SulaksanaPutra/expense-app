"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { fetchJsonOrNull, parseJsonSafe, fetchResponse} from "@/utils/http";
import type { ApiResponse } from "@/dto/common";
import type { GroupInvitePreviewStatusResource } from "@/dto/group-invites";
import {
  EMAIL_PATTERN,
  isPasskeyDisabledError,
  PASSKEY_DISABLED_ONBOARDING_MESSAGE,
} from "@/app/join/[slug]/utils/join-group-helpers";

export function useJoinGroupActions({
  slug,
  token,
  joinPath,
  isAuthenticated,
  onPreviewRefreshed,
}: {
  slug: string;
  token: string;
  joinPath: string;
  isAuthenticated: boolean;
  onPreviewRefreshed?: (preview: GroupInvitePreviewStatusResource) => void;
}) {
  const router = useRouter();
  const emailInputRef = React.useRef<HTMLInputElement>(null);
  const isJoiningRef = React.useRef(false);
  const isSendingMagicLinkRef = React.useRef(false);
  const isSendingGoogleRef = React.useRef(false);
  const isPasskeyBusyRef = React.useRef(false);
  const isRefreshingPreviewRef = React.useRef(false);

  const [isJoining, setIsJoining] = React.useState(false);
  const [joinError, setJoinError] = React.useState<string | null>(null);
  const [authEmail, setAuthEmail] = React.useState("");
  const [emailError, setEmailError] = React.useState<string | undefined>();
  const [magicLinkSentTo, setMagicLinkSentTo] = React.useState<string | null>(
    null,
  );
  const [isSendingMagicLink, setIsSendingMagicLink] = React.useState(false);
  const [isSendingGoogle, setIsSendingGoogle] = React.useState(false);
  const [isPasskeyBusy, setIsPasskeyBusy] = React.useState(false);
  const [isRefreshingPreview, setIsRefreshingPreview] = React.useState(false);
  const [passkeyRegisteredNotice, setPasskeyRegisteredNotice] = React.useState<
    string | null
  >(null);

  const submitJoinGroup = async () => {
    if (isJoiningRef.current) {
      return;
    }
    isJoiningRef.current = true;
    setJoinError(null);
    setIsJoining(true);

    try {
      const response = await fetchResponse("/api/group-invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, token }),
      });

      const payload = await parseJsonSafe<{
        data?: {
          groupId?: string;
          slug?: string;
          status?: string;
          joinedSharePercentage?: number;
        };
        error?: string;
        code?: string;
      }>(response, {}, "use-join-group-actions:accept");
      const joinData = payload.data;

      if (!response.ok || !joinData?.groupId) {
        setJoinError(
          payload.error || "Unable to join this group. Please try again.",
        );
        setIsJoining(false);
        return;
      }

      router.push(
        `/split-groups?group=${encodeURIComponent(joinData.groupId)}`,
      );
      router.refresh();
    } catch (err) {
      console.warn("Failed to join group", err);
      setJoinError("Network error while joining group. Please try again.");
      setIsJoining(false);
    } finally {
      isJoiningRef.current = false;
    }
  };

  const handleGoogleOnboarding = async () => {
    if (isSendingGoogleRef.current) {
      return;
    }
    isSendingGoogleRef.current = true;
    setJoinError(null);
    setIsSendingGoogle(true);
    try {
      const response = await fetchResponse("/api/auth/oauth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ redirectTo: joinPath }),
      });

      const payload = await parseJsonSafe<{
        data?: { url?: string; redirectUrl?: string };
        error?: string;
      }>(response, {}, "use-join-group-actions:googleOAuth");

      const targetUrl = payload.data?.url ?? payload.data?.redirectUrl;
      if (!response.ok || !targetUrl) {
        setJoinError(payload.error || "Unable to start Google sign-in.");
        setIsSendingGoogle(false);
        return;
      }

      window.location.assign(targetUrl);
    } catch (error) {
      setJoinError(
        error instanceof Error
          ? error.message
          : "Unable to start Google sign-in.",
      );
      setIsSendingGoogle(false);
    } finally {
      isSendingGoogleRef.current = false;
    }
  };

  const handleMagicLinkOnboarding = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (isSendingMagicLinkRef.current) {
      return;
    }
    setJoinError(null);
    const trimmed = authEmail.trim();
    if (!trimmed || !EMAIL_PATTERN.test(trimmed)) {
      setEmailError(
        !trimmed
          ? "Enter your email address."
          : "Enter an email address in the format you@example.com.",
      );
      emailInputRef.current?.focus();
      return;
    }

    isSendingMagicLinkRef.current = true;
    setIsSendingMagicLink(true);
    setMagicLinkSentTo(null);
    try {
      const response = await fetchResponse("/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmed,
          redirectTo: joinPath,
        }),
      });

      const payload = await parseJsonSafe<{
        data?: { sent?: boolean };
        error?: string;
      }>(response, {}, "use-join-group-actions:magicLink");

      if (!response.ok || !payload.data?.sent) {
        setJoinError(payload.error || "Unable to send magic sign-in link.");
        return;
      }

      setMagicLinkSentTo(trimmed);
    } catch (error) {
      setJoinError(
        error instanceof Error
          ? error.message
          : "Unable to send magic sign-in link.",
      );
    } finally {
      isSendingMagicLinkRef.current = false;
      setIsSendingMagicLink(false);
    }
  };

  const handlePasskeyOnboarding = async () => {
    if (isPasskeyBusyRef.current) {
      return;
    }
    setJoinError(null);
    setPasskeyRegisteredNotice(null);

    if (typeof window === "undefined" || !("PublicKeyCredential" in window)) {
      setJoinError(
        "Passkeys are not supported in this browser. Continue with Google or Email Magic Link instead.",
      );
      return;
    }

    isPasskeyBusyRef.current = true;
    setIsPasskeyBusy(true);
    try {
      const endpoint = isAuthenticated
        ? "/api/auth/passkey/register"
        : "/api/auth/passkey/sign-in";
      const response = await fetchResponse(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isAuthenticated
            ? { friendlyName: "Invite Onboarding Passkey" }
            : { redirectTo: joinPath },
        ),
      });

      const payload = await parseJsonSafe<{
        data?: { ok?: boolean };
        error?: string;
        code?: string;
        details?: { code?: string };
      }>(response, {}, "use-join-group-actions:passkey");

      if (!response.ok) {
        const errInfo = {
          status: response.status,
          code: payload.details?.code ?? payload.code,
          message: payload.error,
        };
        setJoinError(
          isPasskeyDisabledError(errInfo)
            ? isPasskeyDisabledError(payload.error)
              ? payload.error || PASSKEY_DISABLED_ONBOARDING_MESSAGE
              : PASSKEY_DISABLED_ONBOARDING_MESSAGE
            : payload.error ||
                (isAuthenticated
                  ? "Unable to register passkey."
                  : "No passkey matched. Sign in with Google or Magic Link to create one."),
        );
        setIsPasskeyBusy(false);
        return;
      }

      if (isAuthenticated) {
        setPasskeyRegisteredNotice(
          "Passkey registered for your account. Joining group...",
        );
      }

      setIsPasskeyBusy(false);
      await submitJoinGroup();
    } catch (error) {
      if (isPasskeyDisabledError(error)) {
        setJoinError(PASSKEY_DISABLED_ONBOARDING_MESSAGE);
      } else if (
        error instanceof Error &&
        (error.name === "NotAllowedError" || error.name === "AbortError")
      ) {
        setJoinError("Passkey verification was cancelled or timed out.");
      } else {
        setJoinError(
          error instanceof Error
            ? error.message
            : "Unable to complete passkey authentication.",
        );
      }
      setIsPasskeyBusy(false);
    } finally {
      isPasskeyBusyRef.current = false;
    }
  };

  const handleEmailChange = (value: string) => {
    setAuthEmail(value);
    if (emailError) {
      setEmailError(undefined);
    }
    if (joinError) {
      setJoinError(null);
    }
    if (magicLinkSentTo) {
      setMagicLinkSentTo(null);
    }
  };

  const refreshPreview = async () => {
    if (isRefreshingPreviewRef.current || !slug) {
      return;
    }
    isRefreshingPreviewRef.current = true;
    setJoinError(null);
    setIsRefreshingPreview(true);
    try {
      const params = new URLSearchParams({ slug });
      if (token) {
        params.set("token", token);
      }
      const payload = await fetchJsonOrNull<
        ApiResponse<GroupInvitePreviewStatusResource>
      >(`/api/group-invites/preview?${params.toString()}`);
      if (payload) {
        onPreviewRefreshed?.(payload.data);
      }
    } catch (error) {
      setJoinError(
        error instanceof Error
          ? error.message
          : "Unable to refresh invite details. Please try again.",
      );
    } finally {
      isRefreshingPreviewRef.current = false;
      setIsRefreshingPreview(false);
    }
  };

  return {
    emailInputRef,
    isJoining,
    joinError,
    authEmail,
    emailError,
    magicLinkSentTo,
    isSendingMagicLink,
    isSendingGoogle,
    isPasskeyBusy,
    isRefreshingPreview,
    passkeyRegisteredNotice,
    submitJoinGroup,
    handleGoogleOnboarding,
    handleMagicLinkOnboarding,
    handlePasskeyOnboarding,
    handleEmailChange,
    refreshPreview,
  };
}
