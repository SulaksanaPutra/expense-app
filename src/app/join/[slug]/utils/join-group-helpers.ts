import type { BadgeTone } from "@/components/ui/Badge";
import type { GroupInvitePreviewResource } from "@/dto/group-invites";

type GroupType = GroupInvitePreviewResource["groupType"];
type SplitMode = GroupInvitePreviewResource["splitMode"];

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PASSKEY_DISABLED_ONBOARDING_MESSAGE =
  "Passkey sign-in is not enabled on this server yet. Use Google or Magic Link instead.";

export type JoinGroupPageState =
  | {
      status: "invalid";
      code: string;
      message: string;
      slug: string;
      isAuthenticated?: boolean;
    }
  | {
      status: "valid";
      invite: GroupInvitePreviewResource;
      token: string;
      isAuthenticated: boolean;
      userEmail: string | null;
    };

export function buildInviteJoinPath(slug: string, token: string): string {
  return `/join/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`;
}

export function isPasskeyDisabledError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return typeof error === "string"
      ? /404|501|not found|not enabled|disabled|unsupported/i.test(error)
      : false;
  }
  const maybeErr = error as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (maybeErr.status === 404 || maybeErr.status === 501) {
    return true;
  }
  const text = [maybeErr.code, maybeErr.message]
    .filter((v): v is string => typeof v === "string")
    .join(" ");
  return /404|501|not found|not enabled|disabled|unsupported/i.test(text);
}

export const GROUP_TYPE_LABEL: Record<
  GroupType,
  { label: string; tone: BadgeTone }
> = {
  RESIDENTIAL: { label: "Primary Residence", tone: "info" },
  TRIP: { label: "Seasonal Trip", tone: "warning" },
  RECURRING: { label: "Recurring Flat", tone: "neutral" },
};

export function getSplitModeMeta(mode: SplitMode): {
  label: string;
  tone: BadgeTone;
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
