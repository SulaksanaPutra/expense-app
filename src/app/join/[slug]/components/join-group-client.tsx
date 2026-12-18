"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, KeyRound, RefreshCw } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  GroupInvitePreviewResource,
  GroupInvitePreviewStatusResource,
} from "@/dto/group-invites";
import { InvalidInviteCard } from "@/app/join/[slug]/components/invalid-invite-card";
import { InviteSummaryCard } from "@/app/join/[slug]/components/invite-summary-card";
import { UnauthenticatedJoinActions } from "@/app/join/[slug]/components/unauthenticated-join-actions";
import {
  buildInviteJoinPath,
  GROUP_TYPE_LABEL,
} from "@/app/join/[slug]/utils/join-group-helpers";
import { useJoinGroupActions } from "../hooks/use-join-group-actions";

export interface JoinGroupClientProps {
  state:
    | {
        status: "invalid";
        code: string;
        message: string;
        slug: string;
        isAuthenticated?: boolean;
      }
    | {
        status: "valid";
        invite: GroupInvitePreviewResource;
        token: string;
        isAuthenticated: boolean;
        userEmail: string | null;
      };
}

export function JoinGroupClient({ state }: JoinGroupClientProps) {
  const [refreshedState, setRefreshedState] = React.useState<{
    source: JoinGroupClientProps["state"];
    value: JoinGroupClientProps["state"];
  } | null>(null);

  const previewState =
    refreshedState && refreshedState.source === state
      ? refreshedState.value
      : state;

  const validInvite =
    previewState.status === "valid" ? previewState.invite : null;
  const token = previewState.status === "valid" ? previewState.token : "";
  const isAuthenticated =
    previewState.status === "valid" ? previewState.isAuthenticated : false;
  const userEmail =
    previewState.status === "valid" ? previewState.userEmail : null;
  const joinPath = validInvite
    ? buildInviteJoinPath(validInvite.slug, token)
    : "";

  const handlePreviewRefreshed = React.useCallback(
    (next: GroupInvitePreviewStatusResource) => {
      if (next.status === "invalid" || !next.invite) {
        setRefreshedState({
          source: state,
          value: {
            status: "invalid",
            code: next.code ?? "INVALID_TOKEN",
            message: next.message ?? "This invite link is invalid.",
            slug: next.slug || validInvite?.slug || "",
            isAuthenticated: next.isAuthenticated,
          },
        });
        return;
      }
      setRefreshedState({
        source: state,
        value: {
          status: "valid",
          invite: next.invite,
          token,
          isAuthenticated: next.isAuthenticated,
          userEmail: next.userEmail,
        },
      });
    },
    [state, token, validInvite?.slug],
  );

  const actions = useJoinGroupActions({
    slug: validInvite?.slug ?? "",
    token,
    joinPath,
    isAuthenticated,
    onPreviewRefreshed: handlePreviewRefreshed,
  });

  if (previewState.status === "invalid" || !validInvite) {
    return (
      <InvalidInviteCard
        code={
          previewState.status === "invalid"
            ? previewState.code
            : "INVALID_TOKEN"
        }
        message={
          previewState.status === "invalid"
            ? previewState.message
            : "This invite link is invalid."
        }
        slug={previewState.status === "invalid" ? previewState.slug : ""}
        isAuthenticated={previewState.isAuthenticated}
      />
    );
  }

  const typeMeta = GROUP_TYPE_LABEL[validInvite.groupType];
  const loginHref = `/login?next=${encodeURIComponent(joinPath)}`;
  const isAuthBusy =
    actions.isSendingMagicLink ||
    actions.isSendingGoogle ||
    actions.isPasskeyBusy ||
    actions.isJoining ||
    actions.isRefreshingPreview;

  return (
    <Card padding="lg" className="w-full max-w-md">
      <div className="mb-5 flex items-center justify-between gap-2">
        <span className="font-display text-body-sm font-semibold tracking-tight text-primary">
          LedgerSplit
        </span>
        <div className="flex items-center gap-2">
          <Button
            id="join-group-refresh-btn"
            type="button"
            variant="ghost"
            size="sm"
            loading={actions.isRefreshingPreview}
            disabled={isAuthBusy}
            aria-label="Refresh invite details"
            onClick={actions.refreshPreview}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Refresh
          </Button>
          <Badge tone={typeMeta.tone} size="sm" dot>
            {typeMeta.label}
          </Badge>
        </div>
      </div>

      <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-ink">
        Join {validInvite.name}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted-48">
        You have been invited to collaborate on shared expenses in{" "}
        <span className="font-medium text-ink">{validInvite.baseCurrency}</span>
        .
      </p>

      <InviteSummaryCard invite={validInvite} />

      {actions.joinError && (
        <AlertBanner
          tone="error"
          title="Could not join group"
          description={actions.joinError}
          className="mt-5"
        />
      )}

      {actions.magicLinkSentTo && (
        <AlertBanner
          tone="success"
          title="Check your email"
          description={`We sent a magic sign-in link to ${actions.magicLinkSentTo}. Open it to return here and join ${validInvite.name}.`}
          className="mt-5"
        />
      )}

      {actions.passkeyRegisteredNotice && (
        <AlertBanner
          tone="success"
          title="Passkey ready"
          description={actions.passkeyRegisteredNotice}
          className="mt-5"
        />
      )}

      {validInvite.alreadyMember ? (
        <div className="mt-5 flex flex-col gap-4">
          <AlertBanner
            tone="info"
            title="Already a member"
            description={`You are already an active member of ${validInvite.name}.`}
          />
          <Link
            id="join-group-open-existing-link"
            href={`/split-groups?group=${encodeURIComponent(validInvite.groupId)}`}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-primary px-6 text-headline-sm font-medium text-on-primary transition-colors hover:bg-primary-focus focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            <span>Open Split Group</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      ) : !isAuthenticated ? (
        <UnauthenticatedJoinActions
          groupName={validInvite.name}
          loginHref={loginHref}
          authEmail={actions.authEmail}
          emailError={actions.emailError}
          emailInputRef={actions.emailInputRef}
          isPasskeyBusy={actions.isPasskeyBusy}
          isSendingGoogle={actions.isSendingGoogle}
          isSendingMagicLink={actions.isSendingMagicLink}
          isJoining={actions.isJoining}
          isAuthBusy={isAuthBusy}
          onPasskeyClick={actions.handlePasskeyOnboarding}
          onGoogleClick={actions.handleGoogleOnboarding}
          onMagicLinkSubmit={actions.handleMagicLinkOnboarding}
          onEmailChange={actions.handleEmailChange}
        />
      ) : (
        <div className="mt-5 flex flex-col gap-3">
          {userEmail && (
            <p className="flex items-center gap-2 text-xs text-ink-muted-48">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <span>
                Signed in as{" "}
                <strong className="font-medium text-ink">{userEmail}</strong>
              </span>
            </p>
          )}
          <Button
            id="join-group-confirm-btn"
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            loading={actions.isJoining}
            disabled={actions.isPasskeyBusy}
            aria-label={`Join ${validInvite.name}`}
            onClick={actions.submitJoinGroup}
          >
            {actions.isJoining
              ? "Joining Group..."
              : `Join ${validInvite.name}`}
          </Button>
          <Button
            id="join-group-register-passkey-btn"
            type="button"
            variant="secondary"
            size="md"
            fullWidth
            loading={actions.isPasskeyBusy}
            disabled={actions.isJoining}
            aria-label="Register Passkey & Join"
            onClick={actions.handlePasskeyOnboarding}
            leftIcon={<KeyRound className="h-4 w-4 text-primary" />}
          >
            {actions.isPasskeyBusy
              ? "Registering Passkey..."
              : "Register Passkey & Join"}
          </Button>
          <Link
            id="join-group-cancel-link"
            href="/split-groups"
            className="inline-flex h-10 w-full items-center justify-center rounded-pill border border-hairline bg-canvas px-5 text-sm font-medium text-ink transition-colors hover:bg-surface-pearl focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Cancel
          </Link>
        </div>
      )}
    </Card>
  );
}
