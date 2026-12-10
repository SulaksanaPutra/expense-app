"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { ToastItemProps } from "@/components/ui/Toast";
import type {
  RevokeSessionsResponse,
  SecuritySessionDeviceResource,
  SecuritySessionPasskeyResource,
  SecuritySessionsResource,
} from "@/dto/security-sessions";
import { parseJsonResponse } from "../utils/constants";
import {
  ActiveSessionsList,
  EnrolledPasskeysList,
  SsoProviderBanner,
} from "./security-sessions-sections";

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

export interface SecuritySessionsCardProps {
  initialData: SecuritySessionsResource;
  onToast?: (toast: Omit<ToastItemProps, "id">) => void;
}

export function SecuritySessionsCard({
  initialData,
  onToast,
}: SecuritySessionsCardProps) {
  const router = useRouter();
  const [sessions, setSessions] = React.useState<
    SecuritySessionDeviceResource[]
  >(initialData.sessions);
  const [passkeys, setPasskeys] = React.useState<
    SecuritySessionPasskeyResource[]
  >(initialData.passkeys);
  const [enrollingPasskey, setEnrollingPasskey] = React.useState(false);
  const [revokingSessionId, setRevokingSessionId] = React.useState<
    string | null
  >(null);
  const [confirmSignOutOthers, setConfirmSignOutOthers] = React.useState(false);
  const [revokingOtherSessions, setRevokingOtherSessions] =
    React.useState(false);
  const [securityError, setSecurityError] = React.useState<string | null>(null);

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

      const payload = await parseJsonResponse<{
        data?: { id?: string; friendly_name?: string; created_at?: string };
        error?: string;
        code?: string;
      }>(res);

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
      if (data?.id) {
        const newPasskey: SecuritySessionPasskeyResource = {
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

  const handleRevokeSession = async (
    session: SecuritySessionDeviceResource,
  ) => {
    setSecurityError(null);
    setRevokingSessionId(session.id);
    try {
      const res = await fetch("/api/settings/sessions/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session.id }),
      });
      const payload = await parseJsonResponse<
        Partial<RevokeSessionsResponse> & { error?: string }
      >(res);

      if (!res.ok || !payload.data) {
        setSecurityError(
          payload.error || "Unable to revoke the selected session.",
        );
        return;
      }

      setSessions(payload.data.sessions);
      if (payload.data.signedOutLocal) {
        router.push("/login");
        return;
      }

      onToast?.({
        tone: "success",
        title: "Session revoked",
        description: `Signed out ${session.deviceLabel}.`,
      });
    } catch (err) {
      setSecurityError(
        err instanceof Error && err.message
          ? err.message
          : "Network error while revoking session.",
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleConfirmSignOutOthers = async () => {
    setSecurityError(null);
    setRevokingOtherSessions(true);
    try {
      const res = await fetch("/api/settings/sessions/revoke-others", {
        method: "POST",
      });
      const payload = await parseJsonResponse<
        Partial<RevokeSessionsResponse> & { error?: string }
      >(res);

      if (!res.ok || !payload.data) {
        setSecurityError(
          payload.error || "Unable to sign out other active devices.",
        );
        return;
      }

      setSessions(payload.data.sessions);
      setConfirmSignOutOthers(false);
      onToast?.({
        tone: "success",
        title: "Other devices signed out",
        description: "Signed out all other active devices.",
      });
    } catch (err) {
      setSecurityError(
        err instanceof Error && err.message
          ? err.message
          : "Network error while signing out other devices.",
      );
    } finally {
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

      <SsoProviderBanner sso={initialData.sso} />
      <EnrolledPasskeysList passkeys={passkeys} />
      <ActiveSessionsList
        sessions={sessions}
        revokingSessionId={revokingSessionId}
        onRevokeSession={handleRevokeSession}
        onOpenRevokeOthers={() => setConfirmSignOutOthers(true)}
      />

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
