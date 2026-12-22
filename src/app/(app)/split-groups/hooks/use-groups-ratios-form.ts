"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";

import * as React from "react";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";
import {
  computeEqualSharePercentages,
  validateShareUnits,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";
import { parseJsonSafe, fetchResponse } from "@/utils/http";

export function useGroupsRatiosForm({
  group,
  onClose,
  onSaved,
}: {
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  onClose: () => void;
  onSaved: (result: {
    groupId: string;
    groupStatus: GroupResource["status"];
    splitMode: GroupResource["splitMode"];
    memberShares: Array<{ userId: string; sharePercentage: number }>;
    auditEntry?: GroupAuditLogResource;
  }) => void;
}) {
  const isAdmin =
    group.currentUserRole === "ADMIN" && group.status !== "ARCHIVED";

  const activeMembers = React.useMemo(
    () => group.members.filter((m) => m.status === "ACTIVE"),
    [group.members],
  );

  const [splitMode, setSplitMode] = React.useState<GroupResource["splitMode"]>(
    group.splitMode,
  );
  const [ratioInputs, setRatioInputs] = React.useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        activeMembers.map((m) => [m.userId, String(m.sharePercentage)]),
      ),
  );
  const [shareUnitInputs, setShareUnitInputs] = React.useState<
    Record<string, string>
  >(() =>
    Object.fromEntries(
      activeMembers.map((m) => [m.userId, String(m.shareUnits ?? 1)]),
    ),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  const resetForm = React.useCallback(() => {
    setSplitMode(group.splitMode);
    setRatioInputs(
      Object.fromEntries(
        activeMembers.map((m) => [m.userId, String(m.sharePercentage)]),
      ),
    );
    setShareUnitInputs(
      Object.fromEntries(
        activeMembers.map((m) => [m.userId, String(m.shareUnits ?? 1)]),
      ),
    );
    setError(null);
    submittingRef.current = false;
    setIsSubmitting(false);
  }, [activeMembers, group.splitMode]);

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
      if (Math.abs(scaled - bps) > 1e-6) validPrecision = false;
      sumBps += bps;
    }
    return { customTotalBps: sumBps, hasValidCustomPrecision: validPrecision };
  }, [activeMembers, ratioInputs]);

  const isCustomBalanced = hasValidCustomPrecision && customTotalBps === 10_000;

  const totalShareUnits = React.useMemo(
    () =>
      activeMembers.reduce((sum, member) => {
        const num = Number.parseFloat(shareUnitInputs[member.userId] ?? "0");
        return sum + (Number.isFinite(num) && num >= 0 ? num : 0);
      }, 0),
    [activeMembers, shareUnitInputs],
  );

  const isSharesValid = totalShareUnits > 0;
  const isPercentageMode = splitMode === "PERCENTAGE" || splitMode === "CUSTOM";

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
    let memberShares: Array<{
      userId: string;
      sharePercentage: number;
      shareUnits?: number;
    }> = [];

    if (splitMode === "EQUAL") {
      memberShares = activeMembers.map((member) => ({
        userId: member.userId,
        sharePercentage: equalShares.get(member.userId) ?? 0,
      }));
    } else if (splitMode === "SHARES") {
      const check = validateShareUnits(
        activeMembers.map((member) => ({
          userId: member.userId,
          shareUnits: Number.parseInt(
            shareUnitInputs[member.userId] ?? "0",
            10,
          ),
        })),
        activeIds,
      );
      if (!check.ok) {
        setError(check.message);
        return;
      }
      memberShares = activeMembers.map((member) => ({
        userId: member.userId,
        sharePercentage: check.percentagesByUser.get(member.userId) ?? 0,
        shareUnits: check.unitsByUser.get(member.userId) ?? 1,
      }));
    } else {
      memberShares = activeMembers.map((member) => ({
        userId: member.userId,
        sharePercentage: Number(ratioInputs[member.userId] ?? ""),
      }));
      for (const item of memberShares) {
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
      const sharesResponse = await fetchResponse("/api/group-members/shares", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: group.id, splitMode, memberShares }),
      });
      const sharesPayload = await parseJsonSafe<{
        error?: string;
        data?: Array<{
          userId: string;
          sharePercentage: number;
          shareUnits: number;
        }>;
      }>(sharesResponse, {}, "use-groups-ratios-form:shares");

      if (!sharesResponse.ok || !sharesPayload.data) {
        setError(sharesPayload.error || "Unable to save split ratios.");
        return;
      }

      const groupPatch: { splitMode: GroupResource["splitMode"]; status?: "ACTIVE" } =
        { splitMode };
      if (group.status === "NEEDS_RATIO_UPDATE") {
        groupPatch.status = "ACTIVE";
      }
      const response = await fetchResponse(
        `/api/groups/${encodeURIComponent(group.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(groupPatch),
        },
      );
      const payload = await parseJsonSafe<{
        error?: string;
        data?: GroupResource;
      }>(response, {}, "use-groups-ratios-form:submit");

      if (!response.ok || !payload.data) {
        setError(payload.error || "Unable to save split ratios.");
        return;
      }

      const resolvedMemberShares =
        sharesPayload.data.length > 0
          ? sharesPayload.data.map((m) => ({
              userId: m.userId,
              sharePercentage: m.sharePercentage,
              shareUnits: m.shareUnits,
            }))
          : memberShares;

      const modeLabel =
        payload.data.splitMode === "EQUAL"
          ? "Equal Split"
          : payload.data.splitMode === "SHARES"
            ? "Weighted Shares"
            : "Custom Ratios";
      onSaved({
        groupId: payload.data.id,
        groupStatus: payload.data.status,
        splitMode: payload.data.splitMode,
        memberShares: resolvedMemberShares,
        auditEntry: {
          id: `audit-ratios-${Date.now()}`,
          groupId: payload.data.id,
          category: "RATIOS",
          eventType: "RATIOS_UPDATED",
          actorId: null,
          actor: null,
          summary: `Updated split ratios (${modeLabel}) and cleared review flag`,
          details: ["Existing expense split records remain unchanged."],
          createdAt: new Date().toISOString(),
        },
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while saving split ratios. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return {
    isAdmin,
    activeMembers,
    splitMode,
    setSplitMode,
    ratioInputs,
    setRatioInputs,
    shareUnitInputs,
    setShareUnitInputs,
    error,
    setError,
    isSubmitting,
    equalShares,
    customTotalBps,
    hasValidCustomPrecision,
    isCustomBalanced,
    totalShareUnits,
    isSharesValid,
    isPercentageMode,
    handleClose,
    handleSubmit,
  };
}
