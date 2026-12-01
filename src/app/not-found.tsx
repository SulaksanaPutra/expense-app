import Link from "next/link";
import { Wallet } from "lucide-react";
import { Card } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-surface px-4 py-8 text-on-surface sm:px-6">
      <Card
        variant="section"
        padding="lg"
        className="w-full max-w-md shadow-sm"
      >
        <div className="mb-6 flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-primary-container text-on-primary shadow-sm"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
            LedgerSplit
          </span>
        </div>

        <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
          404
        </p>
        <h1 className="mt-1 font-display text-headline-lg font-semibold tracking-tight text-on-surface">
          Page not found
        </h1>
        <p className="mt-2 text-body-sm leading-relaxed text-on-surface-variant">
          The page you&apos;re looking for doesn&apos;t exist or may have been moved.
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Link
            id="not-found-dashboard-link"
            href="/dashboard"
            className="inline-flex h-10 items-center justify-center rounded-pill bg-primary px-5 text-sm font-medium text-on-primary shadow-xs transition-colors hover:bg-primary-focus focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Back to Dashboard
          </Link>
          <Link
            id="not-found-signin-link"
            href="/login"
            className="inline-flex h-10 items-center justify-center rounded-pill border border-hairline bg-canvas px-5 text-sm font-medium text-on-surface transition-colors hover:bg-surface-pearl focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
          >
            Sign In
          </Link>
        </div>
      </Card>
    </main>
  );
}
