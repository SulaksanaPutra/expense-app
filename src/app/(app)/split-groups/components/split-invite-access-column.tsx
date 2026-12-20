"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { Check } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
  saving: boolean;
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
  saving,
  copiedGroupId,
  copyStatusText,
  onCopyInviteLink,
  onArchiveGroup,
  onLeaveGroup,
  onRemoveMember,
  onNotify,
}: SplitInviteAccessColumnProps) {
  return (
    <div data-tour="split-rules-invite" className="flex min-w-0 flex-col gap-6">
      <Card variant="section" padding="md" className="space-y-4">
        <div>
          <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
            Invite &amp; Member Access
          </h3>
          <p className="mt-0.5 truncate text-xs text-outline">
            Share an invite link or send email invitations.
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
      </Card>

      <Card variant="section" padding="md" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
              Group Members
            </h3>
            <p className="mt-0.5 truncate text-xs text-outline">
              Manage active members and their roles in this group.
            </p>
          </div>
          <Badge tone="neutral" size="sm" className="tabular-nums">
            {group.members.length}{" "}
            {group.members.length === 1 ? "member" : "members"}
          </Badge>
        </div>

        <div className="divide-y divide-divider-soft">
          {group.members.map((member) => (
            <div
              key={member.userId}
              className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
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
                      variant="danger-subtle"
                      size="sm"
                      aria-label={`Remove ${member.user.fullName}`}
                      onClick={() => onRemoveMember(group, member)}
                      className="h-7 px-2 text-xs"
                    >
                      Remove
                    </Button>
                  )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {!isArchived && (
        <Card variant="section" padding="md" className="space-y-3">
          <div>
            <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
              Group Maintenance
            </h3>
            <p className="mt-0.5 truncate text-xs text-outline">
              Archive this group or leave when you are done.
            </p>
          </div>
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <div className="text-body-sm font-medium text-on-surface-variant">
                Archive or Leave Group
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
        </Card>
      )}

      {canEdit && (
        <div className="flex items-center justify-end">
          <Button
            id={`${idPrefix}-save-rules-${group.id}`}
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            disabled={!canEdit || saving}
            leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Save Rules
          </Button>
        </div>
      )}
    </div>
  );
}
