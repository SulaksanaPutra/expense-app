"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import { useGroupsRatiosForm } from "@/app/(app)/split-groups/hooks/use-groups-ratios-form";
import { EditRatiosMemberList } from "@/app/(app)/split-groups/components/edit-ratios-member-list";

export interface EditRatiosModalProps {
  open: boolean;
  onClose: () => void;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  onSaved: (result: {
    groupId: string;
    groupStatus: GroupResource["status"];
    splitMode: GroupResource["splitMode"];
    memberShares: Array<{ userId: string; sharePercentage: number }>;
    auditEntry?: GroupAuditLogResource;
  }) => void;
}

export function EditRatiosModal({
  open,
  onClose,
  group,
  onSaved,
}: EditRatiosModalProps) {
  const formId = React.useId();
  const form = useGroupsRatiosForm({ group, onClose, onSaved });

  const modeOptions = React.useMemo(
    () =>
      (
        [
          { value: "EQUAL", label: "Equal Split" },
          { value: "PERCENTAGE", label: "Percentage" },
          { value: "CUSTOM", label: "Exact" },
          { value: "SHARES", label: "Shares" },
        ] as Array<{ value: GroupResource["splitMode"]; label: string }>
      ).map((option) => ({ ...option, disabled: !form.isAdmin })),
    [form.isAdmin],
  );

  return (
    <Dialog
      id="edit-ratios-dialog"
      open={open}
      onClose={form.handleClose}
      title={
        form.isAdmin
          ? "Edit Split Rules & Ratios"
          : "Split Rules & Ratios (View Only)"
      }
      description={
        form.isAdmin
          ? `Configure default split mode and active member shares for ${group.name}. Past expense snapshots are never modified.`
          : `Inspect default split mode and active member shares for ${group.name}. Future expenses use these ratios; historical snapshots remain immutable.`
      }
      size="md"
      closeOnBackdropClick={!form.isSubmitting}
      closeOnEscape={!form.isSubmitting}
      footer={
        form.isAdmin ? (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-end">
            <Button
              id="edit-ratios-cancel-btn"
              type="button"
              variant="secondary"
              size="lg"
              onClick={form.handleClose}
              disabled={form.isSubmitting}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              id="edit-ratios-save-btn"
              type="submit"
              form={formId}
              variant="primary"
              size="lg"
              loading={form.isSubmitting}
              disabled={
                (form.isPercentageMode && !form.isCustomBalanced) ||
                (form.splitMode === "SHARES" && !form.isSharesValid) ||
                form.isSubmitting
              }
              className="w-full sm:w-auto"
            >
              Save Ratios
            </Button>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <Button
              id="edit-ratios-close-btn"
              type="button"
              variant="primary"
              onClick={form.handleClose}
              className="w-full sm:w-auto"
            >
              Close
            </Button>
          </div>
        )
      }
    >
      <form
        id={formId}
        aria-label="Edit split ratios"
        noValidate
        onSubmit={form.handleSubmit}
        className="flex flex-col gap-5"
      >
        {!form.isAdmin && (
          <AlertBanner
            tone="info"
            title="View-only split ratios"
            description={
              group.status === "ARCHIVED"
                ? "This archived group is read-only. Split rules and ratios cannot be modified."
                : "Only a Group Admin can modify split modes or member ratios. You can review the active allocation below."
            }
          />
        )}

        {form.error && (
          <AlertBanner
            tone="error"
            title="Could not update split ratios"
            description={form.error}
          />
        )}

        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-ink-muted-80">
            Default Split Mode
          </span>
          <SegmentedControl
            id="edit-ratios-split-mode"
            ariaLabel="Default Split Mode"
            options={modeOptions}
            value={form.splitMode}
            onChange={(val) => {
              if (!form.isAdmin) return;
              form.setSplitMode(val);
              form.setError(null);
            }}
          />
        </div>

        <EditRatiosMemberList
          activeMembers={form.activeMembers}
          splitMode={form.splitMode}
          isAdmin={form.isAdmin}
          equalShares={form.equalShares}
          ratioInputs={form.ratioInputs}
          shareUnitInputs={form.shareUnitInputs}
          totalShareUnits={form.totalShareUnits}
          customTotalBps={form.customTotalBps}
          hasValidCustomPrecision={form.hasValidCustomPrecision}
          isCustomBalanced={form.isCustomBalanced}
          isSharesValid={form.isSharesValid}
          onRatioChange={(userId, val) => {
            form.setRatioInputs((prev) => ({ ...prev, [userId]: val }));
            form.setError(null);
          }}
          onShareUnitChange={(userId, val) => {
            form.setShareUnitInputs((prev) => ({ ...prev, [userId]: val }));
            form.setError(null);
          }}
        />
      </form>
    </Dialog>
  );
}
