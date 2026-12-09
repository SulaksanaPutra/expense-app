import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "@/app/api/[[...route]]/route";

describe("Issue #116 — Billing Cycle Close & Report Cron API Routes", () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.CRON_SECRET = "test-cron-secret-116";
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it("rejects legacy /api/cron/cycle-reset with 404 and rejects invalid CRON_SECRET on POST /api/cron/reports with 403", async () => {
    const legacyRes = await app.request(
      "http://localhost:3000/api/cron/cycle-reset?runDate=2026-12-01",
      {
        method: "POST",
        headers: { authorization: "Bearer test-cron-secret-116" },
      },
    );
    expect(legacyRes.status).toBe(404);

    const badAuthRes = await app.request(
      "http://localhost:3000/api/cron/reports",
      {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      },
    );
    expect(badAuthRes.status).toBe(403);
  });
});
