"use client";

import * as React from "react";
import {
  AlertBanner,
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  SegmentedControl,
} from "@/components/ui";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";
import {
  computeEqualSharePercentages,
  validateShareUnits,
} from "./group-ui-helpers";

type GroupAuditLogEntry = GroupAuditLogResource;
type SplitGroupDetail = GroupResource;
type GroupStatus = GroupResource["status"];
type SplitMode = GroupResource["defaultSplitMode"];

export interface EditRatiosModalProps {
  open: boolean;
  onClose: () => void;
  group: SplitGroupDetail;
  onSaved: (result: {
    groupId: string;
    groupStatus: GroupStatus;
    defaultSplitMode: SplitMode;
    memberShares: Array<{ userId: string; sharePercentage: number }>;
    auditEntry?: GroupAuditLogEntry;
  }) => void;
}

function isPercentageBasedMode(mode: SplitMode): boolean {
  return mode === "CUSTOM_RATIOS" || mode === "PERCENTAGE" || mode === "CUSTOM";
}

export function EditRatiosModal({
  open,
  onClose,
  group,
  onSaved,
}: EditRatiosModalProps) {
  const formId = React.useId();
  const isAdmin =
    group.currentUserRole === "ADMIN" && group.status !== "ARCHIVED";

  const activeMembers = React.useMemo(
    () => group.members.filter((m) => m.status === "ACTIVE"),
    [group.members],
  );

  const percentageModeValue: SplitMode =
    group.defaultSplitMode === "CUSTOM_RATIOS" ? "CUSTOM_RATIOS" : "PERCENTAGE";

  const [splitMode, setSplitMode] = React.useState<SplitMode>(
    group.defaultSplitMode,
  );
  const [ratioInputs, setRatioInputs] = React.useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        activeMembers.map((member) => [
          member.userId,
          String(member.sharePercentage),
        ]),
      ),
  );
  const [shareUnitInputs, setShareUnitInputs] = React.useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      activeMembers.map((member) => [
        member.userId,
        String(member.shareUnits ?? 1),
      ]),
    ),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  const resetForm = React.useCallback(() => {
    setSplitMode(group.defaultSplitMode);
    setRatioInputs(
      Object.fromEntries(
        activeMembers.map((member) => [
          member.userId,
          String(member.sharePercentage),
        ]),
      ),
    );
    setShareUnitInputs(
      Object.fromEntries(
        activeMembers.map((member) => [
          member.userId,
          String(member.shareUnits ?? 1),
        ]),
      ),
    );
    setError(null);
    submittingRef.current = false;
    setIsSubmitting(false);
  }, [activeMembers, group.defaultSplitMode]);

  const equalShares = React.useMemo(
    () => computeEqualSharePercentages(activeMembers.map((m) => m.userId)),
    [activeMembers],
  );

  const { customTotalBps, hasValidCustomPrecision } = React.useMemo(() => {
    let sumBps = 0;
    let validPrecision = true;
    for (const member of activeMembers) {
      const raw = (ratioInputs[member.userId] ?? "0").trim();
      const num = Number(raw === "" ? "0" : raw);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        validPrecision = false;
        continue;
      }
      const scaled = num * 100;
      const bps = Math.round(scaled);
      if (Math.abs(scaled - bps) > 1e-6) {
        validPrecision = false;
      }
      sumBps += bps;
    }
    return { customTotalBps: sumBps, hasValidCustomPrecision: validPrecision };
  }, [activeMembers, ratioInputs]);

  const isCustomBalanced =
    hasValidCustomPrecision && customTotalBps === 10_000;

  const totalShareUnits = React.useMemo(() => {
    return activeMembers.reduce((sum, member) => {
      const num = Number.parseFloat(shareUnitInputs[member.userId] ?? "0");
      return sum + (Number.isFinite(num) && num >= 0 ? num : 0);
    }, 0);
  }, [activeMembers, shareUnitInputs]);

  const isSharesValid = totalShareUnits > 0;

  const handleClose = () => {
    if (isSubmitting || submittingRef.current) return;
    resetForm();
    onClose();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || submittingRef.current) return;
    if (!isAdmin) {
      setError("Only active group admins can update split ratios.");
      return;
    }
    setError(null);

    const activeIds = activeMembers.map((m) => m.userId);
    let allocations: Array<{
      userId: string;
      sharePercentage: number;
      shareUnits?: number;
    }> = [];

    if (splitMode === "EQUAL") {
      allocations = activeMembers.map((member) => ({
        userId: member.userId,
        sharePercentage: equalShares.get(member.userId) ?? 0,
        shareUnits: 1,
      }));
    } else if (splitMode === "SHARES") {
      const inputs = activeMembers.map((member) => ({
        userId: member.userId,
        shareUnits: Number.parseFloat(shareUnitInputs[member.userId] ?? "0"),
      }));
      const check = validateShareUnits(inputs, activeIds);
      if (!check.ok) {
        setError(check.message);
        return;
      }
      allocations = activeMembers.map((member) => ({
        userId: member.userId,
        shareUnits: check.unitsByUser.get(member.userId) ?? 1,
        sharePercentage: check.percentagesByUser.get(member.userId) ?? 0,
      }));
    } else {
      allocations = activeMembers.map((member) => ({
        userId: member.userId,
        sharePercentage: Number(ratioInputs[member.userId] ?? ""),
      }));

      for (const item of allocations) {
        if (
          !Number.isFinite(item.sharePercentage) ||
          item.sharePercentage < 0 ||
          item.sharePercentage > 100
        ) {
          setError("Each member share must be a number between 0 and 100.");
          return;
        }
        const scaled = item.sharePercentage * 100;
        if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
          setError("Share percentages support up to 2 decimal places.");
          return;
        }
      }
      if (!isCustomBalanced) {
        setError(
          `Custom split ratios must sum to 100.00% (currently ${(customTotalBps / 100).toFixed(2)}%).`,
        );
        return;
      }
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(group.id)}/ratios`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            defaultSplitMode: splitMode,
            allocations,
          }),
        },
      );

      const payload = (await response.json()) as {
        error?: string;
        data?: {
          group?: GroupResource;
          groupId?: string;
          groupStatus?: GroupStatus;
          defaultSplitMode?: SplitMode;
          memberShares?: Array<{ userId: string; sharePercentage: number }>;
          auditEntry?: GroupAuditLogEntry;
        };
      };

      const updatedGroup = payload.data?.group;
      const memberShares =
        payload.data?.memberShares ??
        (updatedGroup
          ? updatedGroup.members.map((m) => ({
              userId: m.userId,
              sharePercentage: m.sharePercentage,
            }))
          : allocations.map((a) => ({
              userId: a.userId,
              sharePercentage: a.sharePercentage,
            })));
      const groupStatus =
        payload.data?.groupStatus ?? updatedGroup?.status ?? "ACTIVE";
      const defaultSplitMode =
        payload.data?.defaultSplitMode ??
        updatedGroup?.defaultSplitMode ??
        splitMode;

      if (!response.ok || !payload.data) {
        setError(payload.error || "Unable to save split ratios.");
        return;
      }

      onSaved({
        groupId: payload.data.groupId ?? updatedGroup?.id ?? group.id,
        groupStatus,
        defaultSplitMode,
        memberShares,
        auditEntry: payload.data.auditEntry,
      });
      onClose();
    } catch {
      setError("Network error while saving split ratios. Please try again.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const modeOptions = React.useMemo(
    () =>
      [
        { value: "EQUAL", label: "Equal Split" },
        { value: percentageModeValue, label: "Custom Ratios" },
        { value: "CUSTOM", label: "Exact" },
        { value: "SHARES", label: "Shares" },
      ].map((option) => ({
        ...option,
        disabled: !isAdmin,
      })),
    [isAdmin, percentageModeValue],
  );

  const isPercentageMode = isPercentageBasedMode(splitMode);

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={
        isAdmin ? "Edit Split Rules & Ratios" : "Split Rules & Ratios (View Only)"
      }
      description={
        isAdmin
          ? `Configure default split mode and active member shares for ${group.name}. Past expense snapshots are never modified.`
          : `Inspect default split mode and active member shares for ${group.name}. Future expenses use these ratios; historical snapshots remain immutable.`
      }
      size="md"
      closeOnBackdropClick={!isSubmitting}
      closeOnEscape={!isSubmitting}
      footer={
        isAdmin ? (
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <Button
              id="edit-ratios-cancel-btn"
              type="button"
              variant="secondary"
              onClick={handleClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              id="edit-ratios-save-btn"
              type="submit"
              form={formId}
              variant="primary"
              loading={isSubmitting}
              disabled={
                (isPercentageMode && !isCustomBalanced) ||
                (splitMode === "SHARES" && !isSharesValid) ||
                isSubmitting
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
              onClick={handleClose}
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
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-5"
      >
        {!isAdmin && (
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

        {error && (
          <AlertBanner
            tone="error"
            title="Could not update split ratios"
            description={error}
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
            value={splitMode}
            onChange={(val) => {
              if (!isAdmin) return;
              setSplitMode(val as SplitMode);
              setError(null);
            }}
          />
        </div>

        <div className="flex flex-col gap-3">
          {activeMembers.map((member) => {
            const equalValue = equalShares.get(member.userId) ?? 0;
            const shareNum = Number.parseFloat(
              shareUnitInputs[member.userId] ?? "0",
            );
            const sharePctPreview =
              totalShareUnits > 0 && Number.isFinite(shareNum) && shareNum >= 0
                ? ((shareNum / totalShareUnits) * 100).toFixed(1)
                : "0.0";

            return (
              <Card
                key={member.userId}
                variant="sub-card"
                padding="sm"
                className="flex items-center justify-between gap-3"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={member.name} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-body-sm font-semibold text-ink">
                      {member.name}
                    </p>
                    <p className="truncate text-label-sm text-ink-muted-48">
                      {member.role === "ADMIN" ? "Admin" : "Member"}
                    </p>
                  </div>
                </div>

                {splitMode === "EQUAL" ? (
                  <Badge tone="neutral" size="md">
                    {equalValue}%
                  </Badge>
                ) : !isAdmin ? (
                  <Badge tone="neutral" size="md">
                    {splitMode === "SHARES"
                      ? `${member.shareUnits ?? 1}x (${sharePctPreview}%)`
                      : `${member.sharePercentage}%`}
                  </Badge>
                ) : splitMode === "SHARES" ? (
                  <div className="flex items-center gap-2">
                    <span className="text-label-sm text-ink-muted-48 tabular-nums">
                      {sharePctPreview}%
                    </span>
                    <div className="w-28 shrink-0">
                      <Input
                        id={`edit-ratios-member-shares-${member.userId}`}
                        aria-label={`${member.name} split shares`}
                        type="number"
                        min={0}
                        step="0.5"
                        suffix="x"
                        value={shareUnitInputs[member.userId] ?? "1"}
                        onChange={(e) => {
                          const val = e.target.value;
                          setShareUnitInputs((prev) => ({
                            ...prev,
                            [member.userId]: val,
                          }));
                          setError(null);
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="w-28 shrink-0">
                    <Input
                      id={`edit-ratios-member-share-${member.userId}`}
                      aria-label={`${member.name} share percentage`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      suffix="%"
                      value={ratioInputs[member.userId] ?? "0"}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRatioInputs((prev) => ({
                          ...prev,
                          [member.userId]: val,
                        }));
                        setError(null);
                      }}
                    />
                  </div>
                )}
              </Card>
            );
          })}
        </div>

        {isPercentageMode && (
          <div className="flex flex-col gap-1 rounded-panel border border-hairline bg-canvas-parchment px-3.5 py-2.5 text-body-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink-muted-80">
                Total Allocation
              </span>
              <span
                className={
                  isCustomBalanced
                    ? "font-semibold tabular-nums text-emerald-700"
                    : "font-semibold tabular-nums text-amber-700"
                }
              >
                {(customTotalBps / 100).toFixed(2)}% of 100.00%
              </span>
            </div>
            {!isCustomBalanced && isAdmin && (
              <p className="text-xs font-medium text-amber-700" role="status">
                {!hasValidCustomPrecision
                  ? "Share percentages support up to 2 decimal places between 0% and 100%."
                  : "Custom split ratios must sum to 100.00% before saving."}
              </p>
            )}
          </div>
        )}

        {splitMode === "SHARES" && (
          <div className="flex flex-col gap-1 rounded-panel border border-hairline bg-canvas-parchment px-3.5 py-2.5 text-body-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink-muted-80">
                Total Shares
              </span>
              <span
                className={
                  isSharesValid
                    ? "font-semibold tabular-nums text-emerald-700"
                    : "font-semibold tabular-nums text-amber-700"
                }
              >
                {totalShareUnits.toFixed(2).replace(/\.00$/, "")}x
              </span>
            </div>
            {!isSharesValid && isAdmin && (
              <p className="text-xs font-medium text-amber-700" role="status">
                Total share weights must be greater than zero before saving.
              </p>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
