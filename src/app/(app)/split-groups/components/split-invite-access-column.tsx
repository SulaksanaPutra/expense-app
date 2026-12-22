"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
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
  autoSaveStatus: "idle" | "pending" | "saving" | "saved" | "invalid" | "error";
  onRetryAutoSave: () => void;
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
  autoSaveStatus,
  onRetryAutoSave,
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
      <Card
        variant="section"
        padding="md"
        data-helper-inspect="group-invite-card"
        className="space-y-4"
      >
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

      <Card
        variant="section"
        padding="md"
        data-helper-inspect="group-members-card"
        className="space-y-3"
      >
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
        <Card
          variant="section"
          padding="md"
          data-helper-inspect="group-maintenance-card"
          className="space-y-3"
        >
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
        <div
          id={`${idPrefix}-autosave-status-${group.id}`}
          role="status"
          aria-live="polite"
          className="flex min-h-7 items-center justify-end gap-2 text-xs"
        >
          {autoSaveStatus === "pending" && (
            <span className="inline-flex items-center gap-1.5 text-outline">
              <span
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"
                aria-hidden="true"
              />
              Auto-saving changes...
            </span>
          )}
          {autoSaveStatus === "saving" && (
            <span className="inline-flex items-center gap-1.5 text-outline">
              <Loader2
                className="h-3.5 w-3.5 animate-spin"
                aria-hidden="true"
              />
              Saving changes...
            </span>
          )}
          {autoSaveStatus === "saved" && (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              All changes saved
            </span>
          )}
          {autoSaveStatus === "invalid" && (
            <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Pending changes · Fix validation to auto-save
            </span>
          )}
          {autoSaveStatus === "error" && (
            <span className="inline-flex items-center gap-2 font-medium text-danger">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Auto-save failed
              <Button
                id={`${idPrefix}-retry-autosave-${group.id}`}
                type="button"
                variant="ghost"
                size="sm"
                onClick={onRetryAutoSave}
                className="h-6 px-2 text-xs text-primary hover:bg-primary/10"
              >
                Retry
              </Button>
            </span>
          )}
          {autoSaveStatus === "idle" && (
            <span className="text-outline">Changes auto-save</span>
          )}
        </div>
      )}
    </div>
  );
}
