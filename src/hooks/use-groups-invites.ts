"use client";

import * as React from "react";
import type { EmailInviteResource } from "@/dto/group-invites";
import type { ToastPayload } from "@/app/(app)/split-groups/components/types";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function parseInviteJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch (err) {
    console.warn("Failed to parse group-invites JSON response:", err);
    return null;
  }
}

export function useGroupsInvites({
  groupId,
  canEdit,
  onNotify,
}: {
  groupId: string;
  canEdit: boolean;
  onNotify: (toast: ToastPayload) => void;
}) {
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [invitesLoadError, setInvitesLoadError] = React.useState<string | null>(
    null,
  );
  const [inviteSuccess, setInviteSuccess] = React.useState<{
    message: string;
    link: string | null;
  } | null>(null);
  const [copiedEmailInviteLink, setCopiedEmailInviteLink] =
    React.useState(false);
  const [sendingInvite, setSendingInvite] = React.useState(false);
  const [pendingInvites, setPendingInvites] = React.useState<
    EmailInviteResource[]
  >([]);
  const [revokingInviteId, setRevokingInviteId] = React.useState<string | null>(
    null,
  );
  const sendingInviteRef = React.useRef(false);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        setInvitesLoadError(null);
        const res = await fetch(
          `/api/group-invites?groupId=${encodeURIComponent(groupId)}`,
        );
        if (!res.ok) {
          if (!cancelled) {
            setInvitesLoadError("Unable to load pending invitations.");
          }
          return;
        }
        const payload = await parseInviteJson<{
          data?: EmailInviteResource[];
        }>(res);
        if (!cancelled && Array.isArray(payload?.data)) {
          setPendingInvites(
            payload.data.filter((inv) => inv.status === "PENDING"),
          );
        }
      } catch (err) {
        if (!cancelled) {
          setInvitesLoadError(
            err instanceof Error
              ? err.message
              : "Unable to load pending invitations.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [groupId]);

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
      const payload = await parseInviteJson<{
        error?: string;
        data?: EmailInviteResource;
      }>(response);

      if (!response.ok || !payload?.data) {
        const msg = payload?.error || "Failed to create invite link.";
        setInviteError(msg);
        onNotify({
          tone: "error",
          title: "Could not create invite",
          description: msg,
        });
        return;
      }

      const createdInvite = payload.data;
      const fullInviteLink =
        createdInvite.invitePath && typeof window !== "undefined"
          ? `${window.location.origin}${createdInvite.invitePath}`
          : (createdInvite.invitePath ?? null);

      setPendingInvites((prev) => [createdInvite, ...prev]);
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
        const payload = await parseInviteJson<{ error?: string }>(res);
        onNotify({
          tone: "error",
          title: "Could not revoke invite",
          description: payload?.error || "Failed to revoke invitation.",
        });
        return;
      }
      setPendingInvites((prev) => prev.filter((item) => item.id !== invite.id));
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
