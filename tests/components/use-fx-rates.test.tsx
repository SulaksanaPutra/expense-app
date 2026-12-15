// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useDashboardFxRates,
  useFxRate,
} from "@/components/shared/hooks/useFxRates";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function FxRateHarness({
  fromCurrency,
  toCurrency,
  enabled = true,
}: {
  fromCurrency: string;
  toCurrency: string;
  enabled?: boolean;
}) {
  const { rate, isLoading } = useFxRate({ fromCurrency, toCurrency, enabled });
  return (
    <div>
      <span data-testid="rate">{String(rate)}</span>
      <span data-testid="loading">{String(isLoading)}</span>
    </div>
  );
}

function DashboardFxRatesHarness({
  activeGroupId,
  effectiveDisplayCurrency,
  effectiveGroups,
}: {
  activeGroupId: string;
  effectiveDisplayCurrency: string;
  effectiveGroups: { baseCurrency: string }[];
}) {
  const rates = useDashboardFxRates(
    activeGroupId,
    effectiveDisplayCurrency,
    effectiveGroups,
  );
  return (
    <div data-testid="dashboard-rates">
      {rates === undefined ? "undefined" : JSON.stringify(rates)}
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useFxRate", () => {
  it("skips fetching when currencies match or when enabled is false", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { rerender } = render(
      <FxRateHarness fromCurrency="USD" toCurrency="USD" enabled />,
    );
    expect(screen.getByTestId("rate")).toHaveTextContent("1");
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(fetchSpy).not.toHaveBeenCalled();

    rerender(
      <FxRateHarness fromCurrency="EUR" toCurrency="USD" enabled={false} />,
    );
    expect(screen.getByTestId("rate")).toHaveTextContent("1.085");
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("loads a live 200 rate and clears loading state", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        data: {
          from: "EUR",
          to: "USD",
          rate: 1.1234,
          source: "API",
          isFallback: false,
        },
      }),
    );

    render(<FxRateHarness fromCurrency="EUR" toCurrency="USD" />);

    expect(screen.getByTestId("loading")).toHaveTextContent("true");
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("rate")).toHaveTextContent("1.1234");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/fx?from=EUR&to=USD",
      undefined,
    );
  });

  it("handles canonical 404 RECORD_NOT_FOUND silently with static fallback rate", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { error: "Record not found.", code: "RECORD_NOT_FOUND" },
        404,
      ),
    );

    render(<FxRateHarness fromCurrency="EUR" toCurrency="USD" />);

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("rate")).toHaveTextContent("1.085");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("logs a warning and settles to static fallback rate on 500 server error", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { error: "An unexpected error occurred.", code: "INTERNAL_ERROR" },
        500,
      ),
    );

    render(<FxRateHarness fromCurrency="EUR" toCurrency="USD" />);

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("rate")).toHaveTextContent("1.085");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      "[useFxRate] Falling back to static FX rate:",
      expect.any(Error),
    );
  });
});

describe("useDashboardFxRates", () => {
  it("returns undefined without fetching when scoped to a single group or matching currency", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const foreignGroups = [{ baseCurrency: "EUR" }, { baseCurrency: "JPY" }];
    const domesticGroups = [{ baseCurrency: "USD" }];

    const { rerender } = render(
      <DashboardFxRatesHarness
        activeGroupId="grp-1"
        effectiveDisplayCurrency="USD"
        effectiveGroups={foreignGroups}
      />,
    );
    expect(screen.getByTestId("dashboard-rates")).toHaveTextContent("undefined");
    expect(fetchSpy).not.toHaveBeenCalled();

    rerender(
      <DashboardFxRatesHarness
        activeGroupId={ALL_GROUPS_VALUE}
        effectiveDisplayCurrency="USD"
        effectiveGroups={domesticGroups}
      />,
    );
    expect(screen.getByTestId("dashboard-rates")).toHaveTextContent("undefined");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("deduplicates foreign currencies and silently omits canonical 404 RECORD_NOT_FOUND pairs", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("from=EUR")) {
          return jsonResponse({
            data: {
              from: "EUR",
              to: "USD",
              rate: 1.12,
              source: "API",
              isFallback: false,
            },
          });
        }
        return jsonResponse(
          { error: "Record not found.", code: "RECORD_NOT_FOUND" },
          404,
        );
      });

    const groups = [
      { baseCurrency: "EUR" },
      { baseCurrency: " eur " },
      { baseCurrency: "JPY" },
      { baseCurrency: "USD" },
    ];

    render(
      <DashboardFxRatesHarness
        activeGroupId={ALL_GROUPS_VALUE}
        effectiveDisplayCurrency="USD"
        effectiveGroups={groups}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("dashboard-rates")).toHaveTextContent(
        JSON.stringify({ EUR: 1.12 }),
      );
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("aborts in-flight FX requests on unmount without logging AbortError warnings", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const capturedSignals: AbortSignal[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal) {
            capturedSignals.push(signal);
            signal.addEventListener("abort", () => {
              reject(
                new DOMException("The operation was aborted.", "AbortError"),
              );
            });
          }
        }),
    );

    const groups = [{ baseCurrency: "EUR" }, { baseCurrency: "JPY" }];
    const { unmount } = render(
      <DashboardFxRatesHarness
        activeGroupId={ALL_GROUPS_VALUE}
        effectiveDisplayCurrency="USD"
        effectiveGroups={groups}
      />,
    );

    await waitFor(() => {
      expect(capturedSignals).toHaveLength(2);
    });
    expect(capturedSignals.every((signal) => !signal.aborted)).toBe(true);

    unmount();

    expect(capturedSignals.every((signal) => signal.aborted)).toBe(true);
    // Allow microtasks from abort rejection handlers to settle
    await Promise.resolve();
    await Promise.resolve();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
