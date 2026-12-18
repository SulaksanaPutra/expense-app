"use client";

import * as React from "react";
import { buildInviteJoinPath } from "@/app/(app)/split-groups/utils/group-ui-helpers";
import type { EmailInviteResource } from "@/dto/group-invites";
import { fetchJsonOrEmptyList, parseJsonSafe } from "@/utils/http";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function useGroupsInvites({
  groupId,
  groupSlug,
  canEdit,
  onNotify,
}: {
  groupId: string;
  groupSlug?: string;
  canEdit: boolean;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}) {
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = React.useState<{
    message: string;
    link: string | null;
  } | null>(null);
  const [copiedEmailInviteLink, setCopiedEmailInviteLink] =
    React.useState(false);
  const [sendingInvite, setSendingInvite] = React.useState(false);
  const [invitesState, setInvitesState] = React.useState<{
    groupId: string;
    invites: EmailInviteResource[];
    error: string | null;
  }>({
    groupId,
    invites: [],
    error: null,
  });
  const [revokingInviteId, setRevokingInviteId] = React.useState<string | null>(
    null,
  );
  const sendingInviteRef = React.useRef(false);

  const pendingInvites =
    invitesState.groupId === groupId ? invitesState.invites : [];
  const invitesLoadError =
    invitesState.groupId === groupId ? invitesState.error : null;

  React.useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const payload = await fetchJsonOrEmptyList<{
          data: EmailInviteResource[];
        }>(
          `/api/group-invites?groupId=${encodeURIComponent(groupId)}`,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const rows = Array.isArray(payload.data) ? payload.data : [];
        setInvitesState({
          groupId,
          invites: rows
            .filter((inv) => inv.status === "PENDING")
            .map((inv) => ({
              ...inv,
              invitePath:
                inv.invitePath ??
                (groupSlug ? buildInviteJoinPath(groupSlug, inv.token) : null),
            })),
          error: null,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        setInvitesState({
          groupId,
          invites: [],
          error:
            err instanceof Error
              ? err.message
              : "Unable to load pending invitations.",
        });
      }
    })();

    return () => {
      controller.abort();
    };
  }, [groupId, groupSlug]);

  const handleSendEmailInvite = async () => {
    if (!canEdit || sendingInvite || sendingInviteRef.current) return;
    const trimmed = inviteEmail.trim();
    if (!trimmed) {
      setInviteError("Please enter an email address.");
      return;
    }
    if (!EMAIL_REGEX.test(trimmed)) {
      setInviteError("Please enter a valid email address.");
      return;
    }

    sendingInviteRef.current = true;
    setInviteError(null);
    setInviteSuccess(null);
    setSendingInvite(true);

    try {
      const response = await fetch("/api/group-invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId, email: trimmed }),
      });
      const payload = await parseJsonSafe<{
        error?: string;
        data?: EmailInviteResource;
      }>(response, {}, "use-groups-invites:create");

      if (!response.ok || !payload.data) {
        const msg = payload.error || "Failed to create invite link.";
        setInviteError(msg);
        onNotify({
          tone: "error",
          title: "Could not create invite",
          description: msg,
        });
        return;
      }

      const resolvedInvitePath =
        payload.data.invitePath ??
        (groupSlug ? buildInviteJoinPath(groupSlug, payload.data.token) : null);
      const createdInvite: EmailInviteResource = {
        ...payload.data,
        invitePath: resolvedInvitePath,
      };
      const fullInviteLink =
        resolvedInvitePath && typeof window !== "undefined"
          ? `${window.location.origin}${resolvedInvitePath}`
          : resolvedInvitePath;

      setInvitesState((prev) => ({
        groupId,
        invites: [
          createdInvite,
          ...(prev.groupId === groupId ? prev.invites : []),
        ],
        error: null,
      }));
      setInviteEmail("");
      setCopiedEmailInviteLink(false);
      setInviteSuccess({
        message: `Invite link created for ${createdInvite.invitedEmail} (14-day expiry). Share this link with them directly:`,
        link: fullInviteLink,
      });
      onNotify({
        tone: "success",
        title: "Invite link created",
        description: `Created a 14-day invite link for ${createdInvite.invitedEmail}.`,
      });
    } catch (err) {
      setInviteError(
        err instanceof Error
          ? err.message
          : "Network error while sending email invite.",
      );
    } finally {
      sendingInviteRef.current = false;
      setSendingInvite(false);
    }
  };

  const handleRevokeInvite = async (invite: EmailInviteResource) => {
    if (!canEdit || revokingInviteId) return;
    setRevokingInviteId(invite.id);
    try {
      const res = await fetch(
        `/api/group-invites/${encodeURIComponent(invite.id)}?groupId=${encodeURIComponent(groupId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const payload = await parseJsonSafe<{ error?: string }>(
          res,
          {},
          "use-groups-invites:revoke",
        );
        onNotify({
          tone: "error",
          title: "Could not revoke invite",
          description: payload.error || "Failed to revoke invitation.",
        });
        return;
      }
      setInvitesState((prev) => ({
        groupId,
        invites: (prev.groupId === groupId ? prev.invites : []).filter(
          (item) => item.id !== invite.id,
        ),
        error: prev.groupId === groupId ? prev.error : null,
      }));
      onNotify({
        tone: "success",
        title: "Invitation revoked",
        description: `Revoked pending invitation for ${invite.invitedEmail}.`,
      });
    } catch (err) {
      onNotify({
        tone: "error",
        title: "Network error",
        description:
          err instanceof Error
            ? err.message
            : "Unable to revoke invitation right now.",
      });
    } finally {
      setRevokingInviteId(null);
    }
  };

  return {
    inviteEmail,
    setInviteEmail,
    inviteError,
    setInviteError,
    invitesLoadError,
    inviteSuccess,
    setInviteSuccess,
    copiedEmailInviteLink,
    setCopiedEmailInviteLink,
    sendingInvite,
    pendingInvites,
    revokingInviteId,
    handleSendEmailInvite,
    handleRevokeInvite,
  };
}
