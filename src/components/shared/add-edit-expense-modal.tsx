"use client";

import * as React from "react";
import { Dialog, useModalInstanceKey } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import {
  ModalGuideReplayButton,
  ModalInlineGuide,
} from "@/components/shared/modal-inline-guide";
import { useIsDesktop } from "@/components/shell/hooks/use-is-desktop";
import type { ShellMembershipResource, ShellUserResource } from "@/dto/shell";
import type { UserSettingResource } from "@/dto/user-settings";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import type { ExpenseResource } from "@/dto/expenses";
import { formatMinorUnits, getCurrencySymbol } from "@/utils/money";
import { CreateGroupModal } from "./create-group-modal";
import { ExpenseEmptyGroupsCard } from "./expense-empty-groups-card";
import { SPLIT_METHOD_OPTIONS } from "./utils/expense-modal-helpers";
import { ExpenseBasicsFields } from "./expense-basics-fields";
import {
  ExpenseModalFooter,
  RequiredReceiptCard,
} from "./expense-receipt-section";
import { ExpenseSplitAllocationCard } from "./expense-split-allocation-card";
import { useExpenseModalState } from "./hooks/use-expense-modal-state";

export interface AddEditExpenseModalProps {
  open: boolean;
  onClose: () => void;
  mode?: "create" | "edit" | "adjustment";
  expense?: ExpenseResource | null;
  onSwitchToAdjustment?: () => void;
  groups: Array<
    (Pick<GroupResource, "id" | "name" | "status" | "groupType" | "baseCurrency"> &
      Partial<Pick<GroupResource, "slug" | "category" | "splitMode" | "currentUserRole">> & {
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
    }
  >;
  activeGroupId: string;
  currentUser:
    | (ShellUserResource & {
        autoIncludeInExpenses?: boolean;
        receiptStorageUsedBytes?: number;
        defaultSplitMethod?: UserSettingResource["notificationPrefs"]["defaultSplitMethod"];
      })
    | null;
  cycle?: string;
  onReceiptStorageUsedBytesChange?: (usedBytes: number) => void;
  onCreated?: (expense: ExpenseResource) => void;
  onAdjustmentCreated?: (adjustment: ExpenseAdjustmentResource) => void;
  onUpdated?: (payload: {
    expense: ExpenseResource;
    revisionId?: string | null;
    notificationCount?: number;
  }) => void;
}

export function AddEditExpenseModal(props: AddEditExpenseModalProps) {
  const isEditMode = props.mode === "edit" && Boolean(props.expense);
  const isAdjustmentMode = props.mode === "adjustment" && Boolean(props.expense);
  const activeKey =
    isEditMode && props.expense
      ? `edit-${props.expense.id}`
      : isAdjustmentMode && props.expense
        ? `adjustment-${props.expense.id}`
        : `create-${props.activeGroupId}-${String(props.currentUser?.autoIncludeInExpenses ?? true)}`;
  const modalKey = useModalInstanceKey(props.open, activeKey);
  return <AddEditExpenseModalInner key={modalKey} {...props} />;
}

function AddEditExpenseModalInner({
  open,
  onClose,
  mode = "create",
  expense = null,
  onSwitchToAdjustment,
  groups,
  activeGroupId,
  currentUser,
  onCreated,
  onAdjustmentCreated,
  onUpdated,
}: AddEditExpenseModalProps) {
  const formId = "add-edit-expense-form";
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [guideReplayEpoch, setGuideReplayEpoch] = React.useState(0);
  const [wizardStep, setWizardStep] = React.useState<1 | 2 | 3>(1);
  const isDesktop = useIsDesktop();
  const state = useExpenseModalState({
    open,
    onClose,
    mode,
    expense,
    groups,
    activeGroupId,
    currentUser,
    onCreated,
    onAdjustmentCreated,
    onUpdated,
  });

  const isEmptyGroupGate =
    !state.isEditMode && !state.isAdjustmentMode && state.nonArchivedGroups.length === 0;
  const isMobileCreateWizard =
    !isDesktop && !state.isEditMode && !state.isAdjustmentMode && !isEmptyGroupGate;
  const isStep1Valid =
    state.trimmedDescription.length > 0 &&
    state.trimmedDescription.length <= 200 &&
    state.parsedInputAmountCents !== null &&
    state.parsedInputAmountCents > 0 &&
    state.isDateValid;
  const isStep2Valid =
    state.selectedGroup !== null &&
    state.selectedGroup.status !== "ARCHIVED" &&
    Boolean(state.paidBy) &&
    state.groupMembers.some((m) => m.id === state.paidBy) &&
    !state.isFormerMemberInSelectedGroup &&
    !state.isExpenseCreationBlockedByPolicy &&
    !state.isLoadingMembers;

  const handleNextFromStep1 = () => {
    state.setTouched((prev) => ({ ...prev, description: true, amount: true, date: true }));
    if (isStep1Valid) setWizardStep(2);
  };
  const handleNextFromStep2 = () => {
    state.setTouched((prev) => ({ ...prev, group: true, paidBy: true }));
    if (isStep2Valid) setWizardStep(3);
  };
  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    if (isMobileCreateWizard && wizardStep === 1) {
      e.preventDefault();
      handleNextFromStep1();
      return;
    }
    if (isMobileCreateWizard && wizardStep === 2) {
      e.preventDefault();
      handleNextFromStep2();
      return;
    }
    void state.handleSubmit(e);
  };

  const amountError =
    !state.touched.amount ||
    (state.parsedInputAmountCents !== null &&
      (state.isAdjustmentMode
        ? state.parsedInputAmountCents !== 0
        : state.parsedInputAmountCents > 0))
      ? undefined
      : state.isAdjustmentMode
        ? "Enter a non-zero adjustment amount (e.g. -25.00)."
        : "Enter an amount greater than 0.";
  const descriptionError =
    state.trimmedDescription.length > 200
      ? "Merchant or description must be 200 characters or fewer."
      : state.touched.description && state.trimmedDescription.length === 0
        ? "Please enter a merchant or description."
        : undefined;
  const dateError =
    state.touched.date && !state.isDateValid ? "Enter a valid YYYY-MM-DD date." : undefined;
  const paidByError =
    state.touched.paidBy &&
    (!state.paidBy || !state.groupMembers.some((m) => m.id === state.paidBy))
      ? "Select who paid for this expense."
      : undefined;
  const saveLabel = state.isAdjustmentMode
    ? "Save Adjustment"
    : state.isEditMode
      ? "Save Changes"
      : "Add Expense";

  const distributionSummary =
    state.selectedMemberIds.length === 0
      ? state.isLoadingMembers
        ? "Loading members..."
        : "No members selected"
      : state.splitMethod === "EQUAL"
        ? `${state.selectedMemberIds.length}-Way Equal (${(100 / state.selectedMemberIds.length).toFixed(1)}%)`
        : state.splitMethod === "PERCENTAGE"
          ? `${(state.splitEvaluation.totalBps / 100).toFixed(2)}% of 100%`
          : state.splitMethod === "SHARES"
            ? `${state.splitEvaluation.totalShares} Total ${state.splitEvaluation.totalShares === 1 ? "Share" : "Shares"}`
            : `${formatMinorUnits(state.splitEvaluation.assignedCents, state.baseCurrency)} Assigned`;

  const closeSafely = () => {
    if (!state.isSubmitting) onClose();
  };
  const showBasics = !isMobileCreateWizard || wizardStep === 1 || wizardStep === 2;
  const showSplitSection = !isMobileCreateWizard || wizardStep === 3;

  const dialogTitle = state.isAdjustmentMode
    ? "Log Offsetting Adjustment"
    : state.isEditMode
      ? "Edit Expense"
      : "Add Expense";
  const dialogDescription = isEmptyGroupGate
    ? undefined
    : state.isAdjustmentMode && expense
      ? `Creating an offsetting adjustment for "${expense.description}" (${formatMinorUnits(expense.amountCents, expense.currency)})`
      : state.isEditMode
        ? state.selectedGroup
          ? `Editing expense in ${state.selectedGroup.name} · keeps an edit history`
          : "Editing shared expense"
        : "Log a shared expense and split it with group members.";
  const dialogHeaderActions = (
    <div className="flex items-center gap-1.5">
      {isMobileCreateWizard && (
        <span
          data-testid="expense-modal-step-indicator"
          className="inline-flex shrink-0 items-center rounded-pill border border-hairline bg-surface-container-low px-2.5 py-0.5 text-label-sm font-semibold text-primary tabular-nums"
        >
          Step {wizardStep} of 3
        </span>
      )}
      <ModalGuideReplayButton
        id="add-edit-expense-guide-replay-btn"
        scope="add-expense"
        label="Show quick guide"
        onClick={() => setGuideReplayEpoch((n) => n + 1)}
      />
    </div>
  );
  const dialogOverlay = (
    <ModalInlineGuide
      scope="add-expense"
      open={open && !isEmptyGroupGate}
      replayEpoch={guideReplayEpoch}
    />
  );
  const dialogFooter = isEmptyGroupGate ? undefined : (
    <ExpenseModalFooter
      formId={formId}
      fileInputRef={fileInputRef}
      receiptError={state.receiptError}
      onDismissReceiptError={() => state.setReceiptError(null)}
      onReceiptFileChange={(ev) => {
        const file = ev.target.files?.[0] ?? null;
        ev.target.value = "";
        state.handleSelectReceiptFile(file);
      }}
      isReceiptRequired={state.isReceiptRequired}
      attachedFile={state.attachedFile}
      existingReceiptUrl={state.existingReceiptUrl}
      onAttachReceiptClick={() => fileInputRef.current?.click()}
      onRemoveAttachedFile={state.handleRemoveAttachedFile}
      onRemoveExistingReceipt={() => state.setExistingReceiptUrl(null)}
      isSubmitting={state.isSubmitting}
      isDisabled={
        state.isSubmitting ||
        state.isReadOnly ||
        state.isFormerMemberInSelectedGroup ||
        state.isLoadingMembers
      }
      saveLabel={saveLabel}
      onClose={closeSafely}
      showAttachReceipt={!isMobileCreateWizard || wizardStep === 3}
      secondaryLabel={isMobileCreateWizard && wizardStep > 1 ? "Back" : "Cancel"}
      onSecondaryClick={
        !isMobileCreateWizard || wizardStep === 1
          ? closeSafely
          : () => setWizardStep(wizardStep === 3 ? 2 : 1)
      }
      primaryActionLabel={isMobileCreateWizard && wizardStep < 3 ? "Next" : undefined}
      onPrimaryAction={
        isMobileCreateWizard && wizardStep === 1
          ? handleNextFromStep1
          : isMobileCreateWizard && wizardStep === 2
            ? handleNextFromStep2
            : undefined
      }
    />
  );

  return (
    <>
      <Dialog
        id="add-edit-expense-dialog"
        open={open}
        onClose={closeSafely}
        title={dialogTitle}
        description={dialogDescription}
        size="md"
        closeOnBackdropClick={!state.isSubmitting}
        closeOnEscape={!state.isSubmitting}
        headerActions={dialogHeaderActions}
        overlay={dialogOverlay}
        footer={dialogFooter}
      >
        {isEmptyGroupGate ? (
          <ExpenseEmptyGroupsCard
            onCreateGroup={() => state.setCreateGroupOpen(true)}
            onBack={closeSafely}
            disabled={state.isSubmitting}
          />
        ) : (
          <form
            id="add-edit-expense-form"
            noValidate
            onSubmit={handleFormSubmit}
            aria-label="Expense details form"
            className="flex flex-col gap-4 tabular-nums"
          >
            {showBasics && (
              <ExpenseBasicsFields
                isEditMode={state.isEditMode}
                isAdjustmentMode={state.isAdjustmentMode}
                isLockedExpense={state.isLockedExpense}
                isFormerMemberInSelectedGroup={state.isFormerMemberInSelectedGroup}
                isExpenseCreationBlockedByPolicy={state.isExpenseCreationBlockedByPolicy}
                isReadOnly={state.isReadOnly}
                expense={expense}
                selectedGroup={state.selectedGroup}
                nonArchivedGroupCount={state.nonArchivedGroups.length}
                serverError={state.serverError}
                description={state.description}
                descriptionError={descriptionError}
                amountInput={state.amountInput}
                amountError={amountError}
                expenseDate={state.expenseDate}
                dateError={dateError}
                effectiveEntryCurrency={state.effectiveEntryCurrency}
                baseCurrency={state.baseCurrency}
                isForeignEntry={state.isForeignEntry}
                effectiveBaseAmountCents={state.effectiveBaseAmountCents}
                activeFxRate={state.activeFxRate}
                isLoadingFx={state.isLoadingFx}
                selectedGroupId={state.selectedGroupId}
                groupOptions={state.groupOptions}
                groupTouched={Boolean(state.touched.group)}
                category={state.category}
                categoryOptions={state.categoryOptions}
                paidBy={state.paidBy}
                paidByError={paidByError}
                memberOptions={state.memberOptions}
                stepFilter={
                  isMobileCreateWizard ? (wizardStep === 1 ? "step1" : "step2") : "all"
                }
                onSwitchToAdjustment={onSwitchToAdjustment}
                onDescriptionChange={(val) => {
                  state.setDescription(val);
                  state.setServerError(null);
                }}
                onDescriptionBlur={() =>
                  state.setTouched((prev) => ({ ...prev, description: true }))
                }
                onAmountChange={(val) => {
                  state.setAmountInput(val);
                  state.setServerError(null);
                }}
                onAmountBlur={() => state.setTouched((prev) => ({ ...prev, amount: true }))}
                onDateChange={state.setExpenseDate}
                onDateBlur={() => state.setTouched((prev) => ({ ...prev, date: true }))}
                onGroupChange={state.handleGroupChange}
                onCategoryChange={state.setCategory}
                onPaidByChange={state.setPaidBy}
              />
            )}

            {showSplitSection && (
              <>
                {state.isReceiptRequired && (
                  <RequiredReceiptCard
                    baseCurrency={state.baseCurrency}
                    hasReceipt={state.hasReceipt}
                    attachedFile={state.attachedFile}
                    touchedReceipt={Boolean(state.touched.receipt)}
                    disabled={state.isSubmitting || state.isReadOnly}
                    onUploadClick={() => fileInputRef.current?.click()}
                    onRemoveReceipt={state.handleRemoveAllReceipts}
                  />
                )}
                <div data-modal-tour="split-method" className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-on-surface-variant">
                        Split Method
                      </span>
                      <InfoTooltip
                        label="About Split Methods"
                        content="Choose Equal, Percentage, Exact amounts, or Shares. Any leftover pennies are assigned automatically using deterministic rounding."
                      />
                    </span>
                    <span className="text-label-sm font-semibold text-primary tabular-nums">
                      {distributionSummary}
                    </span>
                  </div>
                  <SegmentedControl
                    id="expense-modal-split-method"
                    idPrefix="expense-modal-split-method"
                    ariaLabel="Split Method"
                    variant="split-method"
                    size="sm"
                    fullWidth
                    options={SPLIT_METHOD_OPTIONS.map((opt) => ({
                      ...opt,
                      disabled: state.isReadOnly,
                    }))}
                    value={state.splitMethod}
                    onChange={state.handleSplitMethodChange}
                  />
                </div>
                <ExpenseSplitAllocationCard
                  selectedGroup={state.selectedGroup}
                  groupMembers={state.groupMembers}
                  isLoadingMembers={state.isLoadingMembers}
                  selectedMemberIds={state.selectedMemberIds}
                  includedSet={state.includedSet}
                  currentUserId={currentUser?.id}
                  paidBy={state.paidBy}
                  splitMethod={state.splitMethod}
                  baseCurrency={state.baseCurrency}
                  baseCurrencySymbol={getCurrencySymbol(state.baseCurrency)}
                  effectiveBaseAmountCents={state.effectiveBaseAmountCents}
                  isAmountValid={state.isAmountValid}
                  isAdjustmentMode={state.isAdjustmentMode}
                  isReadOnly={state.isReadOnly}
                  splitEvaluation={state.splitEvaluation}
                  breakdownByUser={state.breakdownByUser}
                  percentageInputs={state.percentageInputs}
                  exactInputs={state.exactInputs}
                  shareInputs={state.shareInputs}
                  taxTipOpen={state.taxTipOpen}
                  taxInput={state.taxInput}
                  taxMode={state.taxMode}
                  tipInput={state.tipInput}
                  tipMode={state.tipMode}
                  onToggleMember={(memberId) =>
                    state.setIncludedMemberIds((prev) =>
                      prev.includes(memberId)
                        ? prev.filter((id) => id !== memberId)
                        : [...prev, memberId],
                    )
                  }
                  onDistributeEvenly={state.handleDistributeEvenly}
                  onToggleTaxTip={() => state.setTaxTipOpen((prev) => !prev)}
                  onTaxInputChange={state.setTaxInput}
                  onToggleTaxMode={() =>
                    state.setTaxMode((m) => (m === "percent" ? "amount" : "percent"))
                  }
                  onTipInputChange={state.setTipInput}
                  onToggleTipMode={() =>
                    state.setTipMode((m) => (m === "percent" ? "amount" : "percent"))
                  }
                  onTaxTipApplied={(nextExact, newTotalFormatted) => {
                    state.setExactInputs(nextExact);
                    state.setEntryCurrency(state.baseCurrency);
                    state.setAmountInput(newTotalFormatted);
                    state.setServerError(null);
                    state.setTaxTipOpen(false);
                  }}
                  onTaxTipError={state.setServerError}
                  onPercentageChange={state.handlePercentageChange}
                  onExactChange={(memberId, val) =>
                    state.setExactInputs((prev) => ({ ...prev, [memberId]: val }))
                  }
                  onShareChange={(memberId, val) =>
                    state.setShareInputs((prev) => ({ ...prev, [memberId]: val }))
                  }
                />
              </>
            )}
          </form>
        )}
      </Dialog>

      <CreateGroupModal
        open={state.createGroupOpen}
        mode="create"
        currentUserName={currentUser?.fullName ?? "You"}
        currentUserEmail={currentUser?.email ?? ""}
        defaultCurrency={currentUser?.displayCurrency ?? "USD"}
        onClose={() => state.setCreateGroupOpen(false)}
        onCreated={({ shellGroup }) => state.handleGroupCreated(shellGroup)}
      />
    </>
  );
}
