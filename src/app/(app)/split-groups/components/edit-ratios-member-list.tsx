"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export interface EditRatiosMemberListProps {
  activeMembers: ReturnType<
    typeof composeSplitGroupViewModel
  >["members"][number][];
  splitMode: GroupResource["splitMode"];
  isAdmin: boolean;
  equalShares: Map<string, number>;
  ratioInputs: Record<string, string>;
  shareUnitInputs: Record<string, string>;
  totalShareUnits: number;
  customTotalBps: number;
  hasValidCustomPrecision: boolean;
  isCustomBalanced: boolean;
  isSharesValid: boolean;
  onRatioChange: (userId: string, value: string) => void;
  onShareUnitChange: (userId: string, value: string) => void;
}

export function EditRatiosMemberList({
  activeMembers,
  splitMode,
  isAdmin,
  equalShares,
  ratioInputs,
  shareUnitInputs,
  totalShareUnits,
  customTotalBps,
  hasValidCustomPrecision,
  isCustomBalanced,
  isSharesValid,
  onRatioChange,
  onShareUnitChange,
}: EditRatiosMemberListProps) {
  const isPercentageMode = splitMode === "PERCENTAGE" || splitMode === "CUSTOM";

  return (
    <>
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
                <Avatar
                  name={member.user.fullName}
                  src={member.user.avatarUrl}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="truncate text-body-sm font-semibold text-ink">
                    {member.user.fullName}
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
                      aria-label={`${member.user.fullName} split shares`}
                      type="number"
                      min={1}
                      step="1"
                      suffix="x"
                      value={shareUnitInputs[member.userId] ?? "1"}
                      onChange={(e) =>
                        onShareUnitChange(member.userId, e.target.value)
                      }
                    />
                  </div>
                </div>
              ) : (
                <div className="w-28 shrink-0">
                  <Input
                    id={`edit-ratios-member-share-${member.userId}`}
                    aria-label={`${member.user.fullName} share percentage`}
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    suffix="%"
                    value={ratioInputs[member.userId] ?? "0"}
                    onChange={(e) =>
                      onRatioChange(member.userId, e.target.value)
                    }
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
            <span className="font-medium text-ink-muted-80">Total Shares</span>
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
    </>
  );
}
