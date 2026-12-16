"use client";

import { AlertTriangle, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { GroupInvitePreviewResource } from "@/dto/group-invites";
import { getSplitModeMeta } from "@/app/join/[slug]/utils/join-group-helpers";

interface InviteSummaryCardProps {
  invite: GroupInvitePreviewResource;
}

export function InviteSummaryCard({ invite }: InviteSummaryCardProps) {
  const splitModeMeta = getSplitModeMeta(invite.splitMode);

  return (
    <Card variant="sub-card" padding="md" className="mt-5 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 text-body-sm">
        <span className="inline-flex items-center gap-1.5 text-ink-muted-48">
          <Users className="h-4 w-4" aria-hidden="true" />
          Active members
        </span>
        <span className="font-semibold text-ink tabular-nums">
          {invite.activeMemberCount}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2.5 text-body-sm">
        <span className="text-ink-muted-48">Split mode</span>
        <Badge tone={splitModeMeta.tone} size="sm">
          {splitModeMeta.label}
        </Badge>
      </div>

      <div className="border-t border-hairline pt-2.5 text-xs leading-relaxed text-ink-muted-80">
        {!splitModeMeta.requiresRatioReview ? (
          <p className="flex items-start gap-2">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-primary"
              aria-hidden="true"
            />
            <span>
              {invite.splitMode === "SHARES"
                ? invite.alreadyMember
                  ? `Your current proportional share is ${invite.projectedSharePercentage}%.`
                  : `Joining assigns 1 default share (${invite.projectedSharePercentage}% projected) across ${invite.activeMemberCount + 1} members. Past expenses stay untouched.`
                : invite.alreadyMember
                  ? `Your current equal share is ${invite.projectedSharePercentage}%.`
                  : `Joining recalculates active member shares to ${invite.projectedSharePercentage}% across ${invite.activeMemberCount + 1} members. Past expenses stay untouched.`}
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <span>
              {invite.alreadyMember
                ? `You are an active member with a ${invite.projectedSharePercentage}% ratio.`
                : "Joining assigns a 0% initial share and flags the group for ratio review until an admin updates allocations to 100%."}
            </span>
          </p>
        )}
      </div>
    </Card>
  );
}
