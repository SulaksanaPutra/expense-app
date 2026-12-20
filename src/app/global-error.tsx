"use client";

import * as React from "react";
import * as Sentry from "@sentry/nextjs";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

const loggedErrors = new WeakSet<Error>();

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  const reportErrorRef = React.useCallback(
    (node: HTMLElement | null) => {
      if (!node || loggedErrors.has(error)) {
        return;
      }
      loggedErrors.add(error);
      Sentry.captureException(error);
      console.error("[GlobalError]", error.digest ?? "unhandled");
    },
    [error],
  );

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f9f9fb",
          color: "#1a1c1d",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          padding: "32px 16px",
          boxSizing: "border-box",
        }}
      >
        <main
          ref={reportErrorRef}
          style={{
            width: "100%",
            maxWidth: "448px",
            backgroundColor: "#ffffff",
            border: "1px solid #e0e0e0",
            borderRadius: "18px",
            padding: "24px",
            boxShadow: "none",
            boxSizing: "border-box",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "12px",
              fontWeight: 600,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#5c616d",
            }}
          >
            LedgerSplit
          </p>
          <h1
            style={{
              margin: "8px 0 0",
              fontSize: "22px",
              fontWeight: 600,
              lineHeight: 1.25,
              color: "#1a1c1d",
            }}
          >
            Something went wrong
          </h1>
          <p
            style={{
              margin: "10px 0 0",
              fontSize: "14px",
              lineHeight: 1.55,
              color: "#414753",
            }}
          >
            A critical application error occurred. Your data is safe—try
            reloading this view or return to your dashboard.
          </p>

          <div
            style={{
              marginTop: "24px",
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <button
              id="global-error-retry-button"
              type="button"
              onClick={reset}
              style={{
                height: "40px",
                padding: "0 20px",
                borderRadius: "9999px",
                border: "none",
                backgroundColor: "#0066cc",
                color: "#ffffff",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try Again
            </button>
            <a
              id="global-error-dashboard-link"
              href="/dashboard"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                height: "40px",
                padding: "0 20px",
                borderRadius: "9999px",
                border: "1px solid #e0e0e0",
                backgroundColor: "#ffffff",
                color: "#1a1c1d",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
                boxSizing: "border-box",
              }}
            >
              Back to Dashboard
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
