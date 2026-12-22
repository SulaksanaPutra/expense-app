"use client";

import * as React from "react";
import { KeyRound, Mail } from "lucide-react";
import { GoogleMark } from "@/components/shared/google-mark";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type {
  SecuritySessionPasskeyResource,
  SsoProviderStatusResource,
} from "@/dto/security-sessions";
import { formatShortDate } from "@/utils/date";

export {
  ActiveSessionsList,
  type ActiveSessionsListProps,
} from "./security-active-sessions-list";

export function SsoProviderBanner({ sso }: { sso: SsoProviderStatusResource }) {
  const isGoogleConnected = sso.googleConnected;
  const authProviderLabel = isGoogleConnected
    ? sso.providerLabel || "Google Workspace SSO"
    : "Email & Magic Link";
  const authStatusLabel = isGoogleConnected ? sso.statusLabel : "Active";

  return (
    <Card
      variant="sub-card"
      padding="sm"
      className="flex items-center justify-between gap-4 p-3.5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-canvas">
          {isGoogleConnected ? (
            <GoogleMark />
          ) : (
            <Mail className="h-4 w-4 text-primary" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0">
          <div className="truncate text-body-sm font-semibold text-ink">
            {authProviderLabel}
          </div>
          <div className="truncate text-label-sm text-ink-muted-48">
            {isGoogleConnected
              ? sso.twoFactorEnforced
                ? `Connected as ${sso.email} · 2FA Enforced`
                : `Connected as ${sso.email}`
              : `Signed in as ${sso.email} · Email & Passkey Auth`}
          </div>
        </div>
      </div>
      <Badge tone="success" size="sm" className="shrink-0">
        {authStatusLabel}
      </Badge>
    </Card>
  );
}

export function EnrolledPasskeysList({
  passkeys,
}: {
  passkeys: SecuritySessionPasskeyResource[];
}) {
  if (passkeys.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2" data-testid="enrolled-passkeys-list">
      <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted-48">
        Enrolled Passkeys
      </div>
      {passkeys.map((pk) => (
        <Card
          key={pk.id}
          variant="sub-card"
          padding="sm"
          className="flex items-center justify-between gap-3 p-3.5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-hairline bg-canvas text-primary">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-body-sm font-medium text-ink">
                {pk.name}
              </div>
              <div className="truncate text-label-sm tabular-nums text-ink-muted-48">
                Added {formatShortDate(pk.createdAt, "") || "recently"}
              </div>
            </div>
          </div>
          <Badge tone="success" size="sm" className="shrink-0">
            Active
          </Badge>
        </Card>
      ))}
    </div>
  );
}
