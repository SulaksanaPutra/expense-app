"use client";

import * as React from "react";
import {
  KeyRound,
  LogOut,
  Mail,
  Monitor,
  Plus,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
} from "@/components/ui";
import type { ToastItem } from "@/components/ui";
import type {
  ActiveDeviceSessionResource as ActiveDeviceSession,
  EnrolledPasskeyResource as EnrolledPasskey,
  SecuritySessionsResource as SecuritySessionsData,
} from "@/dto/settings";

const PASSKEY_DISABLED_MESSAGE =
  "Passkeys are not enabled on this server yet. Use Magic Link or Google to sign in.";

function isPasskeyDisabledError(error: unknown): boolean {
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

export interface SecuritySessionsCardProps {
  initialData: SecuritySessionsData;
  onToast?: (toast: Omit<ToastItem, "id">) => void;
}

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

function defaultPasskeyName(): string {
  if (typeof navigator === "undefined") return "Browser Passkey";
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "iPhone Passkey";
  if (/iPad/i.test(ua)) return "iPad Passkey";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Mac Touch ID Passkey";
  if (/Windows/i.test(ua)) return "Windows Hello Passkey";
  if (/Android/i.test(ua)) return "Android Passkey";
  return "Device Passkey";
}

export function SecuritySessionsCard({
  initialData,
  onToast,
}: SecuritySessionsCardProps) {
  const [sessions, setSessions] = React.useState<ActiveDeviceSession[]>(
    initialData.sessions,
  );
  const [passkeys, setPasskeys] = React.useState<EnrolledPasskey[]>(
    initialData.passkeys,
  );
  const [enrollingPasskey, setEnrollingPasskey] = React.useState(false);
  const [removingPasskeyId, setRemovingPasskeyId] = React.useState<
    string | null
  >(null);
  const [confirmSignOutOthers, setConfirmSignOutOthers] = React.useState(false);
  const [revokingOtherSessions, setRevokingOtherSessions] =
    React.useState(false);
  const [securityError, setSecurityError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (initialData.passkeys.length > 0 || process.env.NODE_ENV === "test") return;
    const controller = new AbortController();

    const loadPasskeys = async () => {
      try {
        const res = await fetch("/api/settings/passkeys", {
          method: "GET",
          signal: controller.signal,
        });
        if (!res.ok || controller.signal.aborted) return;
        const payload = (await res.json().catch(() => ({}))) as {
          data?: EnrolledPasskey[];
          passkeys?: EnrolledPasskey[];
        };
        const list = Array.isArray(payload?.data)
          ? payload.data
          : payload?.passkeys;
        if (!controller.signal.aborted && Array.isArray(list)) {
          setPasskeys(list);
        }
      } catch {
        // Ignore network/mock/abort errors on mount hydration.
      }
    };

    void loadPasskeys();

    return () => {
      controller.abort();
    };
  }, [initialData.passkeys.length]);

  const isGoogleConnected = initialData.sso.googleConnected;
  const authProviderLabel = isGoogleConnected
    ? initialData.sso.providerLabel || "Google Workspace SSO"
    : "Email & Magic Link";
  const authStatusLabel = isGoogleConnected
    ? initialData.sso.statusLabel
    : "Active";

  const handleAddPasskey = async () => {
    setSecurityError(null);

    if (
      typeof window === "undefined" ||
      !("PublicKeyCredential" in window) ||
      typeof navigator === "undefined" ||
      !navigator.credentials?.create
    ) {
      setSecurityError(
        "Passkeys (WebAuthn) are not supported in this browser or device.",
      );
      return;
    }

    setEnrollingPasskey(true);
    const fallbackName = defaultPasskeyName();

    try {
      const res = await fetch("/api/auth/passkey/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendlyName: fallbackName }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        data?: { id?: string; friendly_name?: string; created_at?: string };
        error?: string;
        code?: string;
      };

      if (!res.ok) {
        const errInfo = {
          status: res.status,
          code: payload.code,
          message: payload.error,
        };
        setSecurityError(
          isPasskeyDisabledError(errInfo)
            ? payload.error || PASSKEY_DISABLED_MESSAGE
            : payload.error ||
                "Unable to register passkey. Verify that passkeys are enabled for your account.",
        );
        return;
      }

      const data = payload.data;
      const enrolledName = data?.friendly_name?.trim() || fallbackName;
      let refreshedPasskeys: EnrolledPasskey[] | null = null;

      try {
        const listRes = await fetch("/api/settings/passkeys", {
          method: "GET",
        });
        if (listRes.ok) {
          const listPayload = (await listRes.json().catch(() => ({}))) as {
            data?: EnrolledPasskey[];
            passkeys?: EnrolledPasskey[];
          };
          const list = Array.isArray(listPayload.data)
            ? listPayload.data
            : listPayload.passkeys;
          if (Array.isArray(list)) {
            refreshedPasskeys = list;
          }
        }
      } catch {
        // Ignore refresh error; fall back to returned PasskeyMetadata below.
      }

      if (refreshedPasskeys && refreshedPasskeys.length > 0) {
        setPasskeys(refreshedPasskeys);
      } else if (data?.id) {
        const newPasskey: EnrolledPasskey = {
          id: data.id,
          credentialId: data.id,
          name: enrolledName,
          createdAt: data.created_at || new Date().toISOString(),
          lastUsedAt: null,
          provider: "supabase",
        };
        setPasskeys((prev) => [
          newPasskey,
          ...prev.filter((item) => item.id !== newPasskey.id),
        ]);
      }

      onToast?.({
        tone: "success",
        title: "Passkey enrolled",
        description: `${enrolledName} is now active for passwordless sign-in.`,
      });
    } catch (error) {
      if (isPasskeyDisabledError(error)) {
        setSecurityError(PASSKEY_DISABLED_MESSAGE);
      } else if (
        error instanceof Error &&
        (error.name === "NotAllowedError" || error.name === "AbortError")
      ) {
        setSecurityError("Passkey enrollment was cancelled or timed out.");
      } else {
        setSecurityError(
          error instanceof Error
            ? error.message
            : "Unable to enroll passkey. Please try again.",
        );
      }
    } finally {
      setEnrollingPasskey(false);
    }
  };

  const handleRemovePasskey = async (passkey: EnrolledPasskey) => {
    setSecurityError(null);
    setRemovingPasskeyId(passkey.id);
    try {
      const res = await fetch("/api/settings/passkeys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passkeyId: passkey.id }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { passkeys?: EnrolledPasskey[] };
        passkeys?: EnrolledPasskey[];
      };
      if (!res.ok) {
        setSecurityError(payload.error || "Unable to remove passkey.");
        return;
      }
      const updatedPasskeys = payload.data?.passkeys ?? payload.passkeys;
      if (Array.isArray(updatedPasskeys)) {
        setPasskeys(updatedPasskeys);
      } else {
        setPasskeys((prev) => prev.filter((item) => item.id !== passkey.id));
      }
      onToast?.({
        tone: "info",
        title: "Passkey removed",
        description: `${passkey.name} has been removed from your account.`,
      });
    } catch {
      setSecurityError("Network error while removing passkey.");
    } finally {
      setRemovingPasskeyId(null);
    }
  };

  const handleConfirmSignOutOthers = async () => {
    setSecurityError(null);
    setRevokingOtherSessions(true);
    try {
      const res = await fetch("/api/settings/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "others" }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { sessions?: ActiveDeviceSession[] };
        meta?: { message?: string };
        message?: string;
        sessions?: ActiveDeviceSession[];
      };

      if (!res.ok) {
        setSecurityError(
          payload.error || "Unable to sign out other active devices.",
        );
        setRevokingOtherSessions(false);
        return;
      }

      const updatedSessions = payload.data?.sessions ?? payload.sessions;
      if (Array.isArray(updatedSessions)) {
        setSessions(updatedSessions);
      }

      setConfirmSignOutOthers(false);
      setRevokingOtherSessions(false);
      onToast?.({
        tone: "success",
        title: "Other devices signed out",
        description:
          payload.meta?.message ??
          payload.message ??
          "Signed out all other devices.",
      });
    } catch {
      setSecurityError("Network error while signing out other devices.");
      setRevokingOtherSessions(false);
    }
  };

  return (
    <Card
      variant="section"
      padding="lg"
      data-testid="security-sessions-card"
      className="flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-headline-md font-semibold tracking-tight text-ink">
            Security &amp; Active Sessions
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted-48">
            Manage authentication credentials and active browser sessions.
          </p>
        </div>
        <Button
          id="security-add-passkey-button"
          type="button"
          variant="secondary"
          size="sm"
          loading={enrollingPasskey}
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={handleAddPasskey}
          className="shrink-0"
        >
          {enrollingPasskey ? "Enrolling..." : "Add Passkey"}
        </Button>
      </div>

      {securityError && (
        <AlertBanner
          tone="error"
          title="Security action failed"
          description={securityError}
          onDismiss={() => setSecurityError(null)}
        />
      )}

      {/* Auth Provider Status */}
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
                ? `Connected as ${initialData.sso.email} · 2FA Enforced`
                : `Signed in as ${initialData.sso.email} · Email & Passkey Auth`}
            </div>
          </div>
        </div>
        <Badge tone="success" size="sm" className="shrink-0">
          {authStatusLabel}
        </Badge>
      </Card>

      {/* Enrolled Passkeys */}
      {passkeys.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="enrolled-passkeys-list">
          <div className="text-xs font-semibold tracking-wider text-ink-muted-48 uppercase">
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
                  <div className="truncate text-label-sm text-ink-muted-48 tabular-nums">
                    Added {formatShortDate(pk.createdAt) || "recently"}
                  </div>
                </div>
              </div>
              <Button
                id={`security-remove-passkey-${pk.id}-button`}
                type="button"
                variant="ghost"
                size="sm"
                loading={removingPasskeyId === pk.id}
                aria-label={`Remove ${pk.name}`}
                onClick={() => handleRemovePasskey(pk)}
                className="h-7 shrink-0 px-2 text-xs text-danger hover:bg-red-50 hover:text-red-700"
                leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Remove
              </Button>
            </Card>
          ))}
        </div>
      )}

      {/* Active Session & Global Other-Device Sign Out */}
      <div className="flex flex-col gap-2" data-testid="active-devices-list">
        <div className="text-xs font-semibold tracking-wider text-ink-muted-48 uppercase">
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
                <div className="truncate text-label-sm text-ink-muted-48 tabular-nums">
                  {session.location} · IP {session.ipAddress}
                </div>
              </div>
            </div>

            <Badge tone="success" size="sm" className="shrink-0">
              This device
            </Badge>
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
              Signing out terminates all other active sessions across your
              other browsers and devices at once.
            </p>
          </div>
          <Button
            id="security-signout-others-button"
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setConfirmSignOutOthers(true)}
            leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
            className="shrink-0"
          >
            Sign Out All Other Devices
          </Button>
        </Card>
      </div>

      {/* Sign Out All Other Devices Confirmation */}
      <ConfirmDialog
        open={confirmSignOutOthers}
        onClose={() => {
          if (!revokingOtherSessions) setConfirmSignOutOthers(false);
        }}
        onConfirm={handleConfirmSignOutOthers}
        title="Sign Out All Other Devices?"
        description="Signing out will immediately terminate all other active sessions across your other browsers and devices. This device will remain signed in."
        confirmLabel="Sign Out All Other Devices"
        cancelLabel="Cancel"
        variant="danger"
        loading={revokingOtherSessions}
      />
    </Card>
  );
}
