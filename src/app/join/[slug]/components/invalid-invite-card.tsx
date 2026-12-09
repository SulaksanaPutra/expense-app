"use client";

import Link from "next/link";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";

interface InvalidInviteCardProps {
  code: string;
  message: string;
  slug: string;
  isAuthenticated?: boolean;
}

export function InvalidInviteCard({
  code,
  message,
  slug,
  isAuthenticated,
}: InvalidInviteCardProps) {
  const isRevoked = code === "REVOKED";
  const isExpired = code === "EXPIRED";
  const isArchived = code === "GROUP_ARCHIVED";
  const title = isRevoked
    ? "Invitation link revoked"
    : isExpired
      ? "Invitation link expired"
      : isArchived
        ? "Group is archived"
        : "Invalid invitation link";

  return (
    <Card padding="lg" className="w-full max-w-md">
      <div className="mb-5 flex items-center justify-between">
        <span className="font-display text-body-sm font-semibold tracking-tight text-primary">
          LedgerSplit
        </span>
        <Badge tone="danger" size="sm">
          Invite Rejected
        </Badge>
      </div>

      <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-ink">
        {title}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted-48">
        We could not validate your invitation for{" "}
        <span className="font-mono text-ink">{slug}</span>.
      </p>

      <AlertBanner tone="error" description={message} className="mt-5" />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {isAuthenticated ? (
          <Link
            id="join-group-invalid-back-link"
            href="/split-groups"
            className="inline-flex h-10 flex-1 items-center justify-center rounded-pill bg-primary px-5 text-sm font-medium text-on-primary transition-colors hover:bg-primary-focus focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Go to Split Groups
          </Link>
        ) : (
          <>
            <Link
              id="join-group-invalid-signin-link"
              href="/login"
              className="inline-flex h-10 flex-1 items-center justify-center rounded-pill bg-primary px-5 text-sm font-medium text-on-primary transition-colors hover:bg-primary-focus focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
            >
              Sign In
            </Link>
            <Link
              id="join-group-invalid-back-link"
              href="/split-groups"
              className="inline-flex h-10 items-center justify-center rounded-pill border border-hairline bg-canvas px-5 text-sm font-medium text-ink transition-colors hover:bg-surface-pearl focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
            >
              Go to Split Groups
            </Link>
          </>
        )}
      </div>
    </Card>
  );
}
