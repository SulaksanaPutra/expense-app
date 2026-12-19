"use client";

import * as React from "react";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface AppSegmentErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

const loggedErrors = new WeakSet<Error>();

export default function AppSegmentError({
  error,
  reset,
}: AppSegmentErrorProps) {
  const reportErrorRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || loggedErrors.has(error)) {
        return;
      }
      loggedErrors.add(error);
      console.error("[AppSegmentError]", error.digest ?? "unhandled");
    },
    [error],
  );

  return (
    <div
      ref={reportErrorRef}
      className="flex min-h-96 w-full items-center justify-center px-4 py-8 sm:px-6"
    >
      <Card variant="section" padding="lg" className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-white"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
            LedgerSplit
          </span>
        </div>

        <AlertBanner
          tone="error"
          title="Unable to load this view"
          description="Something unexpected interrupted this page. Your group balances and expenses remain intact—try again or head back to the dashboard."
        />

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Button
            id="app-error-retry-button"
            type="button"
            variant="primary"
            onClick={reset}
          >
            Try Again
          </Button>
          <Link
            id="app-error-dashboard-link"
            href="/dashboard"
            className="inline-flex h-10 items-center justify-center rounded-pill border border-hairline bg-surface-container-lowest px-5 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-pearl focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Back to Dashboard
          </Link>
        </div>
      </Card>
    </div>
  );
}
