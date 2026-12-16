"use client";

import * as React from "react";
import { KeyRound, LogOut, Mail, Monitor, Smartphone } from "lucide-react";
import { GoogleMark } from "@/components/shared/google-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  SecuritySessionDeviceResource,
  SecuritySessionPasskeyResource,
  SsoProviderStatusResource,
} from "@/dto/security-sessions";
import { formatShortDate } from "@/utils/date";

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
              ? `Connected as ${sso.email} · 2FA Enforced`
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

export interface ActiveSessionsListProps {
  sessions: SecuritySessionDeviceResource[];
  revokingSessionId: string | null;
  onRevokeSession: (session: SecuritySessionDeviceResource) => void;
  onOpenRevokeOthers: () => void;
}

export function ActiveSessionsList({
  sessions,
  revokingSessionId,
  onRevokeSession,
  onOpenRevokeOthers,
}: ActiveSessionsListProps) {
  return (
    <div className="flex flex-col gap-2" data-testid="active-devices-list">
      <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted-48">
        Current Session
      </div>

      {sessions.map((session) => (
        <Card
          key={session.id}
          variant="sub-card"
          padding="sm"
          data-testid={`active-device-${session.id}`}
          className="flex items-center justify-between gap-4 p-3.5"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-hairline bg-canvas text-ink-muted-48">
              {session.deviceType === "mobile" ? (
                <Smartphone className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Monitor className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-body-sm font-medium text-ink">
                {session.deviceLabel}
              </div>
              <div className="truncate text-label-sm tabular-nums text-ink-muted-48">
                {session.location} · IP {session.ipAddress}
              </div>
            </div>
          </div>

          {session.isCurrent ? (
            <Badge tone="success" size="sm" className="shrink-0">
              This device
            </Badge>
          ) : (
            <Button
              id={`security-revoke-session-${session.id}-button`}
              type="button"
              variant="secondary"
              size="sm"
              loading={revokingSessionId === session.id}
              onClick={() => onRevokeSession(session)}
              className="shrink-0"
            >
              Revoke
            </Button>
          )}
        </Card>
      ))}

      <Card
        variant="sub-card"
        padding="sm"
        className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-center"
      >
        <div className="min-w-0">
          <div className="text-body-sm font-medium text-ink">
            Other Active Devices
          </div>
          <p className="text-label-sm text-ink-muted-48">
            Signing out terminates all other active sessions across your other
            browsers and devices at once.
          </p>
        </div>
        <Button
          id="security-signout-others-button"
          type="button"
          variant="secondary"
          size="sm"
          onClick={onOpenRevokeOthers}
          leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
          className="shrink-0"
        >
          Sign Out All Other Devices
        </Button>
      </Card>
    </div>
  );
}
