"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SplitGroupEmailInvitesSection } from "@/app/(app)/split-groups/components/split-group-email-invites-section";

export interface SplitInviteAccessColumnProps {
  idPrefix: string;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  inviteLinkUrl: string;
  isAdmin: boolean;
  isArchived: boolean;
  canEdit: boolean;
  copiedGroupId: string | null;
  copyStatusText: string;
  onCopyInviteLink: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onArchiveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onLeaveGroup: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
  ) => void;
  onRemoveMember: (
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    },
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
  ) => void;
  onNotify: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}

export function SplitInviteAccessColumn({
  idPrefix,
  group,
  inviteLinkUrl,
  isAdmin,
  isArchived,
  canEdit,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
  onArchiveGroup,
  onLeaveGroup,
  onRemoveMember,
  onNotify,
}: SplitInviteAccessColumnProps) {
  return (
    <div data-tour="split-rules-invite" className="min-w-0 space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-on-surface">
          Invite &amp; Member Access
        </h3>
        <p className="mt-0.5 text-xs text-outline">
          Manage invites, shareable links, and member permissions.
        </p>
      </div>

      <SplitGroupEmailInvitesSection
        idPrefix={idPrefix}
        group={group}
        inviteLinkUrl={inviteLinkUrl}
        canEdit={canEdit}
        copiedGroupId={copiedGroupId}
        copyStatusText={copyStatusText}
        onCopyInviteLink={onCopyInviteLink}
        onNotify={onNotify}
      />

      <div className="space-y-2.5 pt-1">
        <span className="block px-1 text-label-sm font-semibold uppercase tracking-wider text-outline tabular-nums">
          Group Members ({group.members.length})
        </span>

        {group.members.map((member) => (
          <div
            key={member.userId}
            className="flex items-center justify-between gap-3 rounded-panel border border-outline-variant/60 bg-surface-container-lowest p-3"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar
                name={member.user.fullName}
                src={member.user.avatarUrl}
                size="md"
                className="shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-body-sm font-semibold text-on-surface">
                  {member.user.fullName}
                  {member.isCurrentUser ? " (You)" : ""}
                </div>
                <div className="truncate text-label-sm text-outline">
                  {member.isGuest
                    ? "Guest member (unclaimed)"
                    : member.user.email}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {member.status === "FORMER_MEMBER" ? (
                <Badge tone="warning" size="sm">
                  Former
                </Badge>
              ) : member.isGuest ? (
                <Badge tone="info" size="sm">
                  Guest
                </Badge>
              ) : member.role === "ADMIN" ? (
                <Badge tone="neutral" size="sm">
                  Owner
                </Badge>
              ) : (
                <Badge tone="neutral" size="sm">
                  Member
                </Badge>
              )}

              {canEdit &&
                !member.isCurrentUser &&
                member.status === "ACTIVE" && (
                  <Button
                    id={`${idPrefix}-remove-member-${member.userId}`}
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${member.user.fullName}`}
                    onClick={() => onRemoveMember(group, member)}
                    className="h-7 px-2 text-xs text-danger hover:bg-red-50"
                  >
                    Remove
                  </Button>
                )}
            </div>
          </div>
        ))}
      </div>

      {!isArchived && (
        <div className="space-y-3 border-t border-outline-variant/40 pt-4">
          <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
            Group Maintenance
          </span>
          <div className="flex flex-col justify-between gap-3 rounded-panel border border-outline-variant/60 bg-surface-container-low p-3.5 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <div className="text-body-sm font-semibold text-on-surface">
                Archive or Leave Group
              </div>
              <div className="text-label-sm text-outline">
                Archive to read-only or leave this split entity
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <Button
                  id={`${idPrefix}-archive-group`}
                  type="button"
                  variant="danger-soft"
                  size="sm"
                  onClick={() => onArchiveGroup(group)}
                >
                  Archive Group
                </Button>
              )}
              <Button
                id={`${idPrefix}-leave-group`}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onLeaveGroup(group)}
              >
                Leave Group
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
