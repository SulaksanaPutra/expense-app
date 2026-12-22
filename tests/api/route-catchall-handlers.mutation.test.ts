import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    healthGet: vi.fn(),
    healthGetReady: vi.fn(),
    expensesList: vi.fn(),
    expensesCreate: vi.fn(),
    expensesUpdate: vi.fn(),
    expensesRemove: vi.fn(),
    fxGetRate: vi.fn(),
  },
}));

vi.mock("@/controllers/health.controller", () => ({
  healthController: {
    get: ctrl.healthGet,
    getReady: ctrl.healthGetReady,
  },
}));
vi.mock("@/controllers/expenses.controller", () => ({
  expensesController: {
    list: ctrl.expensesList,
    create: ctrl.expensesCreate,
    update: ctrl.expensesUpdate,
    remove: ctrl.expensesRemove,
  },
}));
vi.mock("@/controllers/fx.controller", () => ({
  fxController: { getRate: ctrl.fxGetRate },
}));

import {
  DELETE,
  GET,
  OPTIONS,
  PATCH,
  POST,
  PUT,
  app,
} from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { RateLimitExceededError, RecordNotFoundError } from "@/lib/errors";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-handlers", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "anonymous",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports GET, POST, PATCH, PUT, DELETE, and OPTIONS handlers delegating to app.fetch", async () => {
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });
    ctrl.expensesCreate.mockResolvedValue({ data: { id: "e1" } });
    ctrl.expensesUpdate.mockResolvedValue({ data: { id: "e1" } });
    ctrl.expensesRemove.mockResolvedValue({ data: { id: "e1" } });

    const getRes = await GET(new Request("http://localhost:3000/api/health"));
    expect(getRes.status).toBe(200);

    const postRes = await POST(
      new Request("http://localhost:3000/api/expenses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountCents: 100 }),
      }),
    );
    expect(postRes.status).toBe(201);

    const patchRes = await PATCH(
      new Request("http://localhost:3000/api/expenses/e1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description: "Updated" }),
      }),
    );
    expect(patchRes.status).toBe(200);

    const delRes = await DELETE(
      new Request("http://localhost:3000/api/expenses/e1", {
        method: "DELETE",
      }),
    );
    expect(delRes.status).toBe(200);

    const putRes = await PUT(
      new Request("http://localhost:3000/api/unknown", { method: "PUT" }),
    );
    expect(putRes.status).toBe(404);

    const optRes = await OPTIONS(
      new Request("http://localhost:3000/api/unknown", { method: "OPTIONS" }),
    );
    expect(optRes.status).toBe(404);
  });

  it("handles notFound and onError with and without details/headers", async () => {
    const notFound = await app.request("/api/non-existent-route");
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({
      error: "Not found",
      code: "NOT_FOUND",
    });

    ctrl.fxGetRate.mockRejectedValueOnce(new RecordNotFoundError());
    const noDetails = await app.request("/api/fx?from=USD&to=EUR");
    expect(noDetails.status).toBe(404);
    const noDetailsBody = (await noDetails.json()) as Record<string, unknown>;
    expect(noDetailsBody).toEqual({
      error: "Record not found.",
      code: "RECORD_NOT_FOUND",
    });
    expect("details" in noDetailsBody).toBe(false);

    ctrl.fxGetRate.mockRejectedValueOnce(
      new RateLimitExceededError({ retryAfterSeconds: 25 }),
    );
    const withHeaders = await app.request("/api/fx?from=USD&to=EUR");
    expect(withHeaders.status).toBe(429);
    expect(withHeaders.headers.get("retry-after")).toBe("25");
    expect(await withHeaders.json()).toEqual({
      error: "Too many requests.",
      code: "RATE_LIMIT_EXCEEDED",
      details: { retryAfterSeconds: 25 },
    });
  });
});
