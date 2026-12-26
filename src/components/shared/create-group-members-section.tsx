"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { GroupMemberResource } from "@/dto/group-members";

export interface CreateGroupMembersSectionProps {
  isEdit: boolean;
  visibleMemberCount: number;
  currentUserName: string;
  existingActiveMembers: GroupMemberResource[];
  memberEmailInput: string;
  guestNameInput: string;
  addedEmails: string[];
  addedGuests: string[];
  memberEmailError?: string;
  onMemberEmailChange: (value: string) => void;
  onAddMemberEmail: () => void;
  onRemoveAddedEmail: (email: string) => void;
  onGuestNameChange: (value: string) => void;
  onAddGuestName: () => void;
  onRemoveGuestName: (guestName: string) => void;
  onRemoveExistingMember: (userId: string) => void;
}

export function CreateGroupMembersSection({
  isEdit,
  visibleMemberCount,
  currentUserName,
  existingActiveMembers,
  memberEmailInput,
  guestNameInput,
  addedEmails,
  addedGuests,
  memberEmailError,
  onMemberEmailChange,
  onAddMemberEmail,
  onRemoveAddedEmail,
  onGuestNameChange,
  onAddGuestName,
  onRemoveGuestName,
  onRemoveExistingMember,
}: CreateGroupMembersSectionProps) {
  return (
    <div data-modal-tour="members" className="flex flex-col gap-2">
      <span className="text-body-sm font-medium text-on-surface tabular-nums">
        Members ({visibleMemberCount})
      </span>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="w-full min-w-0 sm:flex-1">
          <Input
            id="create-group-member-email-input"
            type="email"
            name="member_email"
            aria-label="Add member by email"
            placeholder="Add member by email..."
            value={memberEmailInput}
            onChange={(e) => onMemberEmailChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onAddMemberEmail();
              }
            }}
            error={memberEmailError}
          />
        </div>
        <Button
          id="create-group-add-member-btn"
          type="button"
          variant="secondary"
          size="lg"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onAddMemberEmail}
          className="w-full shrink-0 bg-surface-container-low sm:w-auto"
        >
          Add
        </Button>
      </div>

      {!isEdit && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="w-full min-w-0 sm:flex-1">
            <Input
              id="create-group-guest-name-input"
              type="text"
              name="guest_name"
              aria-label="Add friend by name (no account needed)"
              placeholder="Or add friend by name (e.g., Budi)..."
              value={guestNameInput}
              onChange={(e) => onGuestNameChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onAddGuestName();
                }
              }}
            />
          </div>
          <Button
            id="create-group-add-guest-btn"
            type="button"
            variant="secondary"
            size="lg"
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onAddGuestName}
            className="w-full shrink-0 bg-surface-container-low sm:w-auto"
          >
            Add Guest
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isEdit ? (
          existingActiveMembers.map((member) => {
            const isOwner = member.role === "ADMIN" || member.isCurrentUser;
            return (
              <div
                key={member.userId}
                className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-0 pr-0 pl-2 text-xs text-on-surface sm:py-1 sm:pr-2.5 sm:pl-1.5"
              >
                <Avatar
                  name={member.user.fullName}
                  src={member.user.avatarUrl}
                  size="sm"
                  className="h-5 w-5 text-label-sm"
                />
                <span className="max-w-35 truncate">
                  {member.user.fullName}
                </span>
                {!isOwner && (
                  <Button
                    id={`create-group-remove-member-${member.userId}`}
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${member.user.fullName}`}
                    onClick={() => onRemoveExistingMember(member.userId)}
                    className="h-11 w-11 rounded-full p-0 text-outline hover:bg-surface-container-high hover:text-on-surface sm:h-6 sm:w-6"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </Button>
                )}
              </div>
            );
          })
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-1 pr-3 pl-1.5 text-xs text-on-surface">
            <Avatar
              name={currentUserName}
              size="sm"
              className="h-5 w-5 text-label-sm"
            />
            <span className="max-w-35 truncate">{currentUserName}</span>
          </div>
        )}

        {addedGuests.map((guestName) => (
          <div
            key={`guest-${guestName}`}
            className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-0 pr-0 pl-2 text-xs text-on-surface sm:py-1 sm:pr-2 sm:pl-1.5"
          >
            <Avatar
              name={guestName}
              size="sm"
              className="h-5 w-5 text-label-sm"
            />
            <span className="max-w-36 truncate">{guestName}</span>
            <span className="rounded-pill bg-surface-pearl px-1.5 py-0.5 text-label-sm font-semibold text-outline">
              Guest
            </span>
            <Button
              id={`create-group-remove-guest-${guestName.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove guest ${guestName}`}
              onClick={() => onRemoveGuestName(guestName)}
              className="h-11 w-11 rounded-full p-0 text-outline hover:bg-surface-container-high hover:text-on-surface sm:h-6 sm:w-6"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </Button>
          </div>
        ))}

        {addedEmails.map((email) => (
          <div
            key={email}
            className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-0 pr-0 pl-2 text-xs text-on-surface sm:py-1 sm:pr-2 sm:pl-1.5"
          >
            <Avatar name={email} size="sm" className="h-5 w-5 text-label-sm" />
            <span className="max-w-45 truncate">{email}</span>
            <Button
              id={`create-group-remove-email-${email.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${email}`}
              onClick={() => onRemoveAddedEmail(email)}
              className="h-11 w-11 rounded-full p-0 text-outline hover:bg-surface-container-high hover:text-on-surface sm:h-6 sm:w-6"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
