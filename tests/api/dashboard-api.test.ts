import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDashboardFlatSnapshot } from "@/app/(app)/dashboard/utils/dashboard-api";
import { fetchJsonOrEmptyList, HttpRequestError } from "@/utils/http";

describe("fetchJsonOrEmptyList", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns { data: [] } when the endpoint responds with 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: "Record not found.",
            code: "RECORD_NOT_FOUND",
          }),
          {
            status: 404,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    );

    const result = await fetchJsonOrEmptyList<{ data: unknown[] }>(
      "/api/reminders",
    );
    expect(result).toEqual({ data: [] });
  });

  it("throws HttpRequestError for non-404 error responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "Internal error." }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(
      fetchJsonOrEmptyList<{ data: unknown[] }>("/api/reminders"),
    ).rejects.toThrow(HttpRequestError);
  });
});

describe("fetchDashboardFlatSnapshot", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tolerates 404 empty-list responses without failing dashboard metrics", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/api/reminders") || url.includes("cycle-summaries")) {
          return new Response(JSON.stringify({ error: "Record not found." }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const controller = new AbortController();
    const snapshot = await fetchDashboardFlatSnapshot({
      groupIds: ["group-1"],
      activeGroupId: "ALL",
      cycle: "2026-12",
      fallbackExpenses: [],
      fallbackReminderCooldowns: [],
      signal: controller.signal,
    });

    expect(snapshot.expenses).toEqual([]);
    expect(snapshot.reminderCooldowns).toEqual([]);
    expect(snapshot.cycleSummaries).toEqual([]);
    expect(snapshot.prevCycleSummaries).toEqual([]);
  });
});
