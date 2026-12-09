"use client";

import * as React from "react";
import { KeyRound, LogOut, Mail, Monitor, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type {
  SecuritySessionDeviceResource,
  SecuritySessionPasskeyResource,
  SsoProviderStatusResource,
} from "@/dto/security-sessions";

function GoogleMark() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

function formatShortDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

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
                Added {formatShortDate(pk.createdAt) || "recently"}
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
