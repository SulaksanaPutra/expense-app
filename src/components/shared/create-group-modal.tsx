"use client";

import * as React from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Dialog, useModalInstanceKey } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import {
  ModalGuideReplayButton,
  ModalInlineGuide,
} from "@/components/shared/modal-inline-guide";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import {
  CURRENCY_OPTIONS,
  SPLIT_METHOD_OPTIONS,
} from "./utils/create-group-helpers";
import { CreateGroupCategoryPicker } from "./create-group-category-picker";
import { CreateGroupMembersSection } from "./create-group-members-section";
import { useCreateGroupState } from "./hooks/use-create-group-state";

export interface CreateGroupModalProps {
  open: boolean;
  mode?: "create" | "edit";
  group?: GroupResource | null;
  members?: GroupMemberResource[];
  currentUserName?: string;
  currentUserEmail?: string;
  onClose: () => void;
  defaultCurrency?: string;
  onCreated?: (result: {
    group: GroupResource;
    shellGroup: (Pick<
      GroupResource,
      "id" | "name" | "status" | "groupType" | "baseCurrency"
    > &
      Partial<
        Pick<
          GroupResource,
          "slug" | "category" | "splitMode" | "currentUserRole"
        >
      > & {
        currentUserStatus?: ShellMembershipResource["status"] | null;
        activeSplitCount: number;
      }) & {
      members?: Array<{
        id: string;
        fullName: string;
        email?: string;
        avatarUrl?: string | null;
        sharePercentage?: number;
        shareUnits?: number;
      }>;
      allowAnyMemberAddExpense?: boolean;
      requireReceiptOver100?: boolean;
    };
  }) => void;
  onUpdated?: (result: {
    group: GroupResource;
    shellGroup: (Pick<
      GroupResource,
      "id" | "name" | "status" | "groupType" | "baseCurrency"
    > &
      Partial<
        Pick<
          GroupResource,
          "slug" | "category" | "splitMode" | "currentUserRole"
        >
      > & {
        currentUserStatus?: ShellMembershipResource["status"] | null;
        activeSplitCount: number;
      }) & {
      members?: Array<{
        id: string;
        fullName: string;
        email?: string;
        avatarUrl?: string | null;
        sharePercentage?: number;
        shareUnits?: number;
      }>;
      allowAnyMemberAddExpense?: boolean;
      requireReceiptOver100?: boolean;
    };
    invitedEmails: string[];
    removedMemberIds: string[];
  }) => void;
}

export function CreateGroupModal(props: CreateGroupModalProps) {
  const isEdit = props.mode === "edit" && Boolean(props.group);
  const activeKey = isEdit && props.group ? `edit-${props.group.id}` : "create";
  const modalKey = useModalInstanceKey(props.open, activeKey);
  return <CreateGroupModalInner key={modalKey} {...props} />;
}

function CreateGroupModalInner({
  open,
  mode = "create",
  group = null,
  members: providedMembers,
  currentUserName = "You",
  currentUserEmail = "",
  onClose,
  defaultCurrency = "USD",
  onCreated,
  onUpdated,
}: CreateGroupModalProps) {
  const formId = React.useId();
  const nameInputRef = React.useRef<HTMLInputElement>(null);
  const [guideReplayEpoch, setGuideReplayEpoch] = React.useState(0);
  const isEdit = mode === "edit" && Boolean(group);

  const state = useCreateGroupState({
    open,
    isEdit,
    group,
    providedMembers,
    currentUserEmail,
    defaultCurrency,
    nameInputRef,
    onClose,
    onCreated,
    onUpdated,
  });

  const modalTitle =
    isEdit && group ? `Edit Group · ${group.name}` : "Create Group";

  return (
    <Dialog
      id="create-group-dialog"
      open={open}
      onClose={state.handleClose}
      title={modalTitle}
      aria-label={modalTitle}
      description={
        isEdit
          ? "Update group name and category."
          : "Configure group name, category, default split method, and members."
      }
      size="md"
      closeOnBackdropClick={!state.isSubmitting}
      closeOnEscape={!state.isSubmitting}
      headerActions={
        <ModalGuideReplayButton
          id="create-group-guide-replay-btn"
          scope="create-group"
          label="Show quick guide"
          onClick={() => setGuideReplayEpoch((n) => n + 1)}
        />
      }
      overlay={
        <ModalInlineGuide
          scope="create-group"
          open={open}
          replayEpoch={guideReplayEpoch}
        />
      }
      footer={
        <>
          <Button
            id="create-group-cancel-btn"
            type="button"
            variant="secondary"
            onClick={state.handleClose}
            disabled={state.isSubmitting}
          >
            Cancel
          </Button>
          <Button
            id="create-group-submit-btn"
            type="submit"
            form={formId}
            variant="primary"
            loading={state.isSubmitting}
            aria-label={isEdit ? "Save Group" : "Create Group"}
          >
            {isEdit ? "Save Group" : "Create Group"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={state.handleSubmit}
        aria-label={isEdit ? "Edit group form" : "Create group form"}
        className="flex flex-col gap-5"
      >
        {state.serverError && (
          <AlertBanner
            tone="error"
            title={isEdit ? "Unable to update group" : "Unable to create group"}
            description={state.serverError}
          />
        )}

        <div data-modal-tour="basics" className="flex flex-col gap-5">
          <Input
            id="create-group-name-input"
            ref={nameInputRef}
            label="Group Name"
            name="name"
            required
            autoFocus
            data-autofocus="true"
            placeholder="e.g. Apartment 4B Shared"
            value={state.name}
            onChange={(e) => {
              state.setName(e.target.value);
              if (state.errors.name)
                state.setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            onBlur={() => {
              state.setTouched((prev) => ({ ...prev, name: true }));
              state.setErrors((prev) => ({
                ...prev,
                name: state.validateName(state.name),
              }));
            }}
            error={state.touched.name ? state.errors.name : undefined}
          />
          <CreateGroupCategoryPicker
            value={state.category}
            onChange={state.setCategory}
          />
        </div>

        {!isEdit && (
          <>
            <div data-modal-tour="rules" className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-body-sm font-medium text-on-surface">
                    Default Split Method
                  </span>
                  <InfoTooltip
                    label="About Default Split Rule"
                    content="Pre-selects the split method for new expenses in this group. You can still override it on any individual expense."
                  />
                </span>
                <SegmentedControl
                  id="create-group-split-method"
                  idPrefix="create-group-split-method"
                  role="radiogroup"
                  ariaLabel="Default Split Method"
                  variant="pill-tabs"
                  fullWidth
                  options={SPLIT_METHOD_OPTIONS}
                  value={state.splitMethod}
                  onChange={state.setSplitMethod}
                  className="h-11"
                />
              </div>

              <Select
                id="create-group-currency-select"
                label="Currency"
                aria-label="Currency"
                options={CURRENCY_OPTIONS}
                value={state.baseCurrency}
                onChange={state.setBaseCurrency}
              />
            </div>

            <CreateGroupMembersSection
              isEdit={isEdit}
              visibleMemberCount={state.visibleMemberCount}
              currentUserName={currentUserName}
              existingActiveMembers={state.existingActiveMembers}
              memberEmailInput={state.memberEmailInput}
              guestNameInput={state.guestNameInput}
              addedEmails={state.addedEmails}
              addedGuests={state.addedGuests}
              memberEmailError={state.errors.memberEmail}
              onMemberEmailChange={(val) => {
                state.setMemberEmailInput(val);
                if (state.errors.memberEmail) {
                  state.setErrors((prev) => ({
                    ...prev,
                    memberEmail: undefined,
                  }));
                }
              }}
              onAddMemberEmail={state.handleAddMemberEmail}
              onRemoveAddedEmail={(email) =>
                state.setAddedEmails((prev) =>
                  prev.filter((item) => item !== email),
                )
              }
              onGuestNameChange={state.setGuestNameInput}
              onAddGuestName={state.handleAddGuestName}
              onRemoveGuestName={(guestName) =>
                state.setAddedGuests((prev) =>
                  prev.filter((g) => g !== guestName),
                )
              }
              onRemoveExistingMember={(userId) =>
                state.setRemovedMemberIds((prev) =>
                  prev.includes(userId) ? prev : [...prev, userId],
                )
              }
            />
          </>
        )}
      </form>
    </Dialog>
  );
}
