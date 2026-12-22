"use client";

import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ToastItemProps } from "@/components/ui/toast";
import type {
  RevokeSessionsResponse,
  SecuritySessionDeviceResource,
  SecuritySessionPasskeyResource,
  SecuritySessionsResource,
} from "@/dto/security-sessions";
import { isPasskeyDisabledError } from "@/utils/auth-errors";
import {
  ActiveSessionsList,
  EnrolledPasskeysList,
  SsoProviderBanner,
} from "@/app/(app)/settings/components/security-sessions-sections";

const PASSKEY_DISABLED_MESSAGE =
  "Passkeys are not enabled on this server yet. Use Magic Link or Google to sign in.";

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
      const res = await fetchResponse("/api/auth/passkey/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ friendlyName: fallbackName }),
      });

      const payload = await parseJsonSafe<{
        data?: { id?: string; friendly_name?: string; created_at?: string };
        error?: string;
        code?: string;
        details?: { code?: string };
      }>(res, {});

      if (!res.ok) {
        const extractedError = extractApiErrorMessage(
          payload,
          "Unable to register passkey. Verify that passkeys are enabled for your account.",
        );
        const errInfo = {
          status: res.status,
          code: payload.details?.code ?? payload.code,
          message:
            typeof payload.error === "string" ? payload.error : extractedError,
        };
        setSecurityError(
          isPasskeyDisabledError(errInfo)
            ? isPasskeyDisabledError(payload.error)
              ? extractedError || PASSKEY_DISABLED_MESSAGE
              : PASSKEY_DISABLED_MESSAGE
            : extractedError,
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
      const res = await fetchResponse("/api/settings/sessions/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session.id }),
      });
      const payload = await parseJsonSafe<
        Partial<RevokeSessionsResponse> & { error?: string }
      >(res, {});

      if (!res.ok || !payload.data) {
        setSecurityError(
          extractApiErrorMessage(
            payload,
            "Unable to revoke the selected session.",
          ),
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
      const res = await fetchResponse("/api/settings/sessions/revoke-others", {
        method: "POST",
      });
      const payload = await parseJsonSafe<
        Partial<RevokeSessionsResponse> & { error?: string }
      >(res, {});

      if (!res.ok || !payload.data) {
        setSecurityError(
          extractApiErrorMessage(
            payload,
            "Unable to sign out other active devices.",
          ),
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
      data-helper-inspect="settings-security-card"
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
          aria-label={enrollingPasskey ? "Enrolling passkey" : "Add Passkey"}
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
          id="security-sessions-error-banner"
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
        id="security-sign-out-others-dialog"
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
