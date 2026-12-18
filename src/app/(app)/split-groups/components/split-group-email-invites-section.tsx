"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Check, Copy, Link2, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useGroupsInvites } from "@/app/(app)/split-groups/hooks/use-groups-invites";

export interface SplitGroupEmailInvitesSectionProps {
  idPrefix: string;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  inviteLinkUrl: string;
  canEdit: boolean;
  copiedGroupId: string | null;
  copyStatusText: string;
  onCopyInviteLink: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function SplitGroupEmailInvitesSection({
  idPrefix,
  group,
  inviteLinkUrl,
  canEdit,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
  onNotify,
}: SplitGroupEmailInvitesSectionProps) {
  const invites = useGroupsInvites({
    groupId: group.id,
    groupSlug: group.slug,
    canEdit,
    onNotify,
  });

  const handleCopyEmailInvite = async () => {
    const link = invites.inviteSuccess?.link;
    if (!link) return;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(link);
      invites.setCopiedEmailInviteLink(true);
      onNotify({
        tone: "success",
        title: "Invite link copied",
        description: "Shareable invite link copied to clipboard.",
      });
    } catch (err) {
      console.warn("Clipboard write failed:", err);
      onNotify({
        tone: "info",
        title: "Copy failed",
        description: "Select and copy the invite link manually.",
      });
    }
  };

  return (
    <>
      <div data-testid="member-invitation-gateway" className="space-y-2">
        <span className="block text-xs font-semibold tracking-wide text-on-surface-variant">
          Shareable Invite Link
        </span>
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <Input
              id={`${idPrefix}-invite-link-input`}
              type="text"
              readOnly
              aria-label="Group invite link"
              prefix={
                <Link2 className="h-4 w-4 text-outline" aria-hidden="true" />
              }
              value={inviteLinkUrl}
              className="rounded-full font-mono text-xs"
            />
          </div>
          <Button
            id={`${idPrefix}-copy-invite`}
            type="button"
            variant="secondary"
            size="md"
            aria-label="Copy invite link"
            onClick={() => onCopyInviteLink(group)}
            leftIcon={
              copiedGroupId === group.id ? (
                <Check
                  className="motion-check-pop h-3.5 w-3.5"
                  aria-hidden="true"
                />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
          >
            {copiedGroupId === group.id ? "Copied" : "Copy Link"}
          </Button>
          <span role="status" aria-live="polite" className="sr-only">
            {copyStatusText}
          </span>
        </div>
        <p className="pl-1 text-label-sm text-outline tabular-nums">
          Expires in 14 days · Single passkey registration
          {!canEdit && " · Member view · Copy only"}
        </p>
      </div>

      <div className="space-y-2">
        <span className="block text-xs font-semibold tracking-wide text-on-surface-variant">
          Invite by Email
        </span>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <Input
              id={`${idPrefix}-invite-email`}
              type="email"
              placeholder="email@example.com"
              aria-label="Invite by email"
              disabled={!canEdit}
              value={invites.inviteEmail}
              onChange={(ev) => {
                invites.setInviteEmail(ev.target.value);
                invites.setInviteError(null);
                invites.setInviteSuccess(null);
              }}
              error={invites.inviteError ?? undefined}
              className="rounded-full text-body-sm"
            />
          </div>
          <Button
            id={`${idPrefix}-send-invite`}
            type="button"
            variant="primary"
            size="md"
            disabled={!canEdit || invites.sendingInvite}
            loading={invites.sendingInvite}
            leftIcon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void invites.handleSendEmailInvite()}
            className="shrink-0"
          >
            Send Invite
          </Button>
        </div>

        {invites.inviteSuccess && (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <p className="font-medium text-emerald-800">
              {invites.inviteSuccess.message}
            </p>
            {invites.inviteSuccess.link && (
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                  <Input
                    id={`${idPrefix}-invite-email-link`}
                    type="text"
                    readOnly
                    aria-label="Created email invite link"
                    value={invites.inviteSuccess.link}
                    className="rounded-full font-mono text-xs"
                  />
                </div>
                <Button
                  id={`${idPrefix}-copy-email-invite`}
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label="Copy email invite link"
                  onClick={() => void handleCopyEmailInvite()}
                  leftIcon={
                    invites.copiedEmailInviteLink ? (
                      <Check
                        className="motion-check-pop h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )
                  }
                >
                  {invites.copiedEmailInviteLink ? "Copied" : "Copy Link"}
                </Button>
              </div>
            )}
          </div>
        )}

        {invites.invitesLoadError && (
          <p className="pl-1 text-label-sm text-danger" role="alert">
            {invites.invitesLoadError}
          </p>
        )}

        {invites.pendingInvites.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <span className="block px-1 text-label-sm font-semibold uppercase tracking-wider text-outline">
              Pending Invites ({invites.pendingInvites.length})
            </span>
            {invites.pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between gap-2 rounded-panel border border-outline-variant/60 bg-surface-container-low px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-on-surface">
                  {inv.invitedEmail}
                </span>
                {canEdit && (
                  <Button
                    id={`${idPrefix}-revoke-invite-${inv.id}`}
                    type="button"
                    variant="ghost"
                    size="sm"
                    loading={invites.revokingInviteId === inv.id}
                    aria-label={`Revoke invite for ${inv.invitedEmail}`}
                    leftIcon={<Trash2 className="h-3 w-3" aria-hidden="true" />}
                    onClick={() => void invites.handleRevokeInvite(inv)}
                    className="h-7 px-2 text-xs text-danger hover:bg-red-50"
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}

        {!canEdit && (
          <p className="pl-1 text-label-sm text-outline">
            Only Group Owners/Admins can send email invitations.
          </p>
        )}
      </div>
    </>
  );
}
