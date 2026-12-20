"use client";

import * as React from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { Wallet } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface RootErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

const loggedErrors = new WeakSet<Error>();

export default function RootError({ error, reset }: RootErrorProps) {
  const reportErrorRef = React.useCallback(
    (node: HTMLElement | null) => {
      if (!node || loggedErrors.has(error)) {
        return;
      }
      loggedErrors.add(error);
      Sentry.captureException(error);
      console.error("[RootError]", error.digest ?? "unhandled");
    },
    [error],
  );

  return (
    <main
      ref={reportErrorRef}
      className="flex min-h-dvh w-full items-center justify-center bg-surface px-4 py-8 text-on-surface sm:px-6"
    >
      <Card
        variant="section"
        padding="lg"
        className="w-full max-w-md shadow-none"
      >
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
          id="root-error-banner"
          tone="error"
          title="Something went wrong"
          description="We hit an unexpected issue while loading this page. Your ledger data is safe—please try again or return to your dashboard."
        />

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Button
            id="root-error-retry-button"
            type="button"
            variant="primary"
            onClick={reset}
          >
            Try Again
          </Button>
          <Link
            id="root-error-dashboard-link"
            href="/dashboard"
            className="inline-flex h-10 items-center justify-center rounded-pill border border-hairline bg-surface-container-lowest px-5 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-pearl focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Back to Dashboard
          </Link>
        </div>
      </Card>
    </main>
  );
}
