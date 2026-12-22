"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { buildInviteJoinPath } from "@/app/(app)/split-groups/utils/group-ui-helpers";
import { GROUP_QUERY_STALE_TIME_MS } from "@/components/shared/hooks/use-group-queries";
import type { EmailInviteResource } from "@/dto/group-invites";
import { groupKeys, invalidateGroupDomain } from "@/utils/query-keys";
import {
  fetchJsonOrEmptyList,
  parseJsonSafe,
  fetchResponse,
} from "@/utils/http";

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
  const queryClient = useQueryClient();
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = React.useState<{
    message: string;
    link: string | null;
  } | null>(null);
  const [copiedEmailInviteLink, setCopiedEmailInviteLink] =
    React.useState(false);
  const [sendingInvite, setSendingInvite] = React.useState(false);
  const [revokingInviteId, setRevokingInviteId] = React.useState<string | null>(
    null,
  );
  const sendingInviteRef = React.useRef(false);

  const invitesQueryKey = React.useMemo(
    () => groupKeys.invites(groupId),
    [groupId],
  );

  const invitesQuery = useQuery<EmailInviteResource[]>({
    queryKey: invitesQueryKey,
    enabled: Boolean(groupId),
    staleTime: GROUP_QUERY_STALE_TIME_MS,
    queryFn: async ({ signal }) => {
      const payload = await fetchJsonOrEmptyList<{
        data: EmailInviteResource[];
      }>(`/api/group-invites?groupId=${encodeURIComponent(groupId)}`, signal);
      const rows = Array.isArray(payload.data) ? payload.data : [];
      return rows
        .filter((inv) => inv.status === "PENDING")
        .map((inv) => ({
          ...inv,
          invitePath:
            inv.invitePath ??
            (groupSlug ? buildInviteJoinPath(groupSlug, inv.token) : null),
        }));
    },
  });

  const pendingInvites = invitesQuery.data ?? [];
  const invitesLoadError = invitesQuery.error
    ? invitesQuery.error instanceof Error
      ? invitesQuery.error.message
      : "Unable to load pending invitations."
    : null;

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
      const response = await fetchResponse("/api/group-invites", {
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

      queryClient.setQueryData<EmailInviteResource[]>(
        invitesQueryKey,
        (prev = []) => [createdInvite, ...prev],
      );
      void invalidateGroupDomain(queryClient, {
        groupId,
        scope: "detail",
      });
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
      const res = await fetchResponse(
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
      queryClient.setQueryData<EmailInviteResource[]>(
        invitesQueryKey,
        (prev = []) => prev.filter((item) => item.id !== invite.id),
      );
      void invalidateGroupDomain(queryClient, {
        groupId,
        scope: "detail",
      });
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
    isLoading: invitesQuery.isLoading,
    revokingInviteId,
    handleSendEmailInvite,
    handleRevokeInvite,
  };
}
