import type { BadgeProps } from "@/components/ui/badge";
import type { GroupInvitePreviewResource } from "@/dto/group-invites";

export { isPasskeyDisabledError } from "@/utils/auth-errors";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PASSKEY_DISABLED_ONBOARDING_MESSAGE =
  "Passkey sign-in is not enabled on this server yet. Use Google or Magic Link instead.";

export function buildInviteJoinPath(slug: string, token: string): string {
  return `/join/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`;
}

export const GROUP_TYPE_LABEL: Record<
  GroupInvitePreviewResource["groupType"],
  { label: string; tone: NonNullable<BadgeProps["tone"]> }
> = {
  RESIDENTIAL: { label: "Primary Residence", tone: "info" },
  TRIP: { label: "Seasonal Trip", tone: "warning" },
  RECURRING: { label: "Recurring Flat", tone: "neutral" },
};

export function getSplitModeMeta(
  mode: GroupInvitePreviewResource["splitMode"],
): {
  label: string;
  tone: NonNullable<BadgeProps["tone"]>;
  requiresRatioReview: boolean;
} {
  switch (mode) {
    case "EQUAL":
      return {
        label: "Equal Split (EQUAL)",
        tone: "info",
        requiresRatioReview: false,
      };
    case "SHARES":
      return {
        label: "Proportional Shares (SHARES)",
        tone: "info",
        requiresRatioReview: false,
      };
    case "PERCENTAGE":
      return {
        label: "Percentage Split (PERCENTAGE)",
        tone: "warning",
        requiresRatioReview: true,
      };
    case "CUSTOM":
    default:
      return {
        label: "Custom Split (CUSTOM)",
        tone: "warning",
        requiresRatioReview: true,
      };
  }
}
