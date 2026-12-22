import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    healthGet: vi.fn(),
    healthGetReady: vi.fn(),
    expensesList: vi.fn(),
    expensesCreate: vi.fn(),
    expensesUpdate: vi.fn(),
    expensesRemove: vi.fn(),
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

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-body-and-cache", () => {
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

  it("extracts bearer token into authSession.runWithRequestSessionCache", async () => {
    const cacheSpy = vi.spyOn(authSession, "runWithRequestSessionCache");
    ctrl.healthGet.mockResolvedValue({ ok: true, status: "ok" });

    await app.request("/api/health", {
      headers: { Authorization: "  bearer   tok-abc-123  " },
    });
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), "tok-abc-123");

    cacheSpy.mockClear();
    await app.request("/api/health", {
      headers: { Authorization: "prefix Bearer tok-ignored" },
    });
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), undefined);

    cacheSpy.mockClear();
    await app.request("/api/health");
    expect(cacheSpy).toHaveBeenCalledWith(expect.any(Function), undefined);
  });

  it("handles parseJsonBody edge cases and merges query, body, and params in precedence order", async () => {
    ctrl.expensesUpdate.mockResolvedValue({ data: { id: "param-id" } });

    const mergedRes = await app.request(
      "/api/expenses/param-id?expenseId=query-id&source=query",
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expenseId: "body-id", title: "Dinner" }),
      },
    );
    expect(mergedRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith(
      {
        expenseId: "param-id",
        source: "query",
        title: "Dinner",
      },
      { signal: expect.any(AbortSignal) },
    );

    ctrl.expensesUpdate.mockClear();
    const nonJsonRes = await app.request("/api/expenses/e2", {
      method: "PATCH",
      headers: { "content-type": "text/plain" },
      body: "{not json",
    });
    expect(nonJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith(
      { expenseId: "e2" },
      { signal: expect.any(AbortSignal) },
    );

    ctrl.expensesUpdate.mockClear();
    const blankJsonRes = await app.request("/api/expenses/e3", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "   ",
    });
    expect(blankJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith(
      { expenseId: "e3" },
      { signal: expect.any(AbortSignal) },
    );

    ctrl.expensesUpdate.mockClear();
    const arrayJsonRes = await app.request("/api/expenses/e4", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([1, 2, 3]),
    });
    expect(arrayJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith(
      { expenseId: "e4" },
      { signal: expect.any(AbortSignal) },
    );

    ctrl.expensesUpdate.mockClear();
    const stringJsonRes = await app.request("/api/expenses/e4b", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("hello"),
    });
    expect(stringJsonRes.status).toBe(200);
    expect(ctrl.expensesUpdate).toHaveBeenCalledWith(
      { expenseId: "e4b" },
      { signal: expect.any(AbortSignal) },
    );

    const badJsonRes = await app.request("/api/expenses/e5", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{bad",
    });
    expect(badJsonRes.status).toBe(400);
    const badJsonBody = (await badJsonRes.json()) as {
      code: string;
      details?: { cause?: string };
    };
    expect(badJsonBody.code).toBe("VALIDATION_ERROR");
    expect(typeof badJsonBody.details?.cause).toBe("string");
    expect(badJsonBody.details?.cause?.length).toBeGreaterThan(0);

    vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw "non-error-json-failure";
    });
    const nonErrorJsonRes = await app.request("/api/expenses/e5b", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(nonErrorJsonRes.status).toBe(400);
    expect(await nonErrorJsonRes.json()).toEqual({
      error: "Validation failed.",
      code: "VALIDATION_ERROR",
      details: { cause: "INVALID_JSON" },
    });
  });
});
