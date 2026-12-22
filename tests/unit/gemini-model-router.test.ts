import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as RouterMod from "@/lib/api/gemini-model-router";

let createAttemptSignal: typeof RouterMod.createAttemptSignal;
let getRouterHealthSnapshot: typeof RouterMod.getRouterHealthSnapshot;
let isModelInCooldown: typeof RouterMod.isModelInCooldown;
let isRetryableGeminiStatus: typeof RouterMod.isRetryableGeminiStatus;
let markModelCooldown: typeof RouterMod.markModelCooldown;
let selectModelOrder: typeof RouterMod.selectModelOrder;

describe("gemini-model-router", () => {
  const originalModels = process.env.GEMINI_MODELS;
  const originalModel = process.env.GEMINI_MODEL;

  beforeEach(async () => {
    delete process.env.GEMINI_MODELS;
    delete process.env.GEMINI_MODEL;
    vi.resetModules();
    const mod = await import("@/lib/api/gemini-model-router");
    createAttemptSignal = mod.createAttemptSignal;
    getRouterHealthSnapshot = mod.getRouterHealthSnapshot;
    isModelInCooldown = mod.isModelInCooldown;
    isRetryableGeminiStatus = mod.isRetryableGeminiStatus;
    markModelCooldown = mod.markModelCooldown;
    selectModelOrder = mod.selectModelOrder;
  });

  afterEach(() => {
    if (originalModels === undefined) {
      delete process.env.GEMINI_MODELS;
    } else {
      process.env.GEMINI_MODELS = originalModels;
    }
    if (originalModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = originalModel;
    }
  });

  it("falls back to GEMINI_MODEL and default model when GEMINI_MODELS is unset", () => {
    expect(selectModelOrder(1_000)).toEqual(["gemini-2.5-flash"]);

    process.env.GEMINI_MODELS = "   ";
    process.env.GEMINI_MODEL = "gemini-3-flash-preview";
    expect(selectModelOrder(1_000)).toEqual(["gemini-3-flash-preview"]);
  });

  it("deduplicates entries and distributes primary selections proportionally", () => {
    process.env.GEMINI_MODELS =
      "router-a:15, router-b:10, router-a:5, router-c:5";
    const counts = new Map<string, number>();

    for (let i = 0; i < 30; i++) {
      const order = selectModelOrder(1_000 + i);
      const primary = order[0];
      expect(primary).toBeDefined();
      if (primary) {
        counts.set(primary, (counts.get(primary) ?? 0) + 1);
      }
      expect(order).toHaveLength(3);
    }

    expect(counts.get("router-a")).toBe(15);
    expect(counts.get("router-b")).toBe(10);
    expect(counts.get("router-c")).toBe(5);
  });

  it("skips models in cooldown until their cooldown expires", () => {
    process.env.GEMINI_MODELS = "cool-a:15,cool-b:5";
    markModelCooldown("cool-a", 1_000);

    expect(selectModelOrder(30_000)).toEqual(["cool-b"]);

    const afterCooldown = selectModelOrder(61_001);
    expect(afterCooldown).toHaveLength(2);
    expect(afterCooldown).toContain("cool-a");
    expect(afterCooldown).toContain("cool-b");
  });

  it("falls back to least-recently-cooled order when all models are in cooldown", () => {
    process.env.GEMINI_MODELS = "all-cool-a:10,all-cool-b:10";
    markModelCooldown("all-cool-a", 2_000);
    markModelCooldown("all-cool-b", 1_000);

    expect(selectModelOrder(5_000)).toEqual(["all-cool-b", "all-cool-a"]);
  });

  it("identifies retryable HTTP statuses", () => {
    expect(isRetryableGeminiStatus(429)).toBe(true);
    expect(isRetryableGeminiStatus(500)).toBe(true);
    expect(isRetryableGeminiStatus(502)).toBe(true);
    expect(isRetryableGeminiStatus(503)).toBe(true);
    expect(isRetryableGeminiStatus(504)).toBe(true);
    expect(isRetryableGeminiStatus(400)).toBe(false);
    expect(isRetryableGeminiStatus(401)).toBe(false);
    expect(isRetryableGeminiStatus(403)).toBe(false);
    expect(isRetryableGeminiStatus(404)).toBe(false);
    expect(isRetryableGeminiStatus(501)).toBe(false);
  });

  describe("createAttemptSignal", () => {
    it("returns a non-aborted signal with default timeout when parentSignal is omitted", () => {
      const signal = createAttemptSignal();
      expect(signal.aborted).toBe(false);
    });

    it("propagates abort when parentSignal aborts", () => {
      const controller = new AbortController();
      const signal = createAttemptSignal(15_000, controller.signal);

      expect(signal.aborted).toBe(false);
      const reason = new Error("client disconnected");
      controller.abort(reason);
      expect(signal.aborted).toBe(true);
      expect(signal.reason).toBe(reason);
    });

    it("is immediately aborted when parentSignal is already aborted", () => {
      const reason = new Error("already aborted");
      const signal = createAttemptSignal(15_000, AbortSignal.abort(reason));
      expect(signal.aborted).toBe(true);
      expect(signal.reason).toBe(reason);
    });

    it("aborts after timeoutMs elapses", async () => {
      const signal = createAttemptSignal(25);
      expect(signal.aborted).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(signal.aborted).toBe(true);
    });
  });

  describe("isModelInCooldown", () => {
    it("returns false when model has not been cooled down", () => {
      expect(isModelInCooldown("health-a", 1_000)).toBe(false);
    });

    it("returns true during cooldown and false at/after expiry", () => {
      markModelCooldown("health-a", 1_000);
      expect(isModelInCooldown("health-a", 1_000)).toBe(true);
      expect(isModelInCooldown("health-a", 60_999)).toBe(true);
      expect(isModelInCooldown("health-a", 61_000)).toBe(false);
      expect(isModelInCooldown("health-a", 65_000)).toBe(false);
    });
  });

  describe("getRouterHealthSnapshot", () => {
    it("reports full health when no models are in cooldown", () => {
      process.env.GEMINI_MODELS = "health-a:10,health-b:5";
      expect(getRouterHealthSnapshot(1_000)).toEqual({
        totalModels: 2,
        availableModels: 2,
        coolingDownModels: 0,
        isAnyModelAvailable: true,
        nextAvailableInMs: 0,
        models: [
          { model: "health-a", inCooldown: false, cooldownRemainingMs: 0 },
          { model: "health-b", inCooldown: false, cooldownRemainingMs: 0 },
        ],
      });
    });

    it("reports partial cooldown with nextAvailableInMs of 0", () => {
      process.env.GEMINI_MODELS = "health-a:10,health-b:5";
      markModelCooldown("health-a", 1_000);

      expect(getRouterHealthSnapshot(31_000)).toEqual({
        totalModels: 2,
        availableModels: 1,
        coolingDownModels: 1,
        isAnyModelAvailable: true,
        nextAvailableInMs: 0,
        models: [
          { model: "health-a", inCooldown: true, cooldownRemainingMs: 30_000 },
          { model: "health-b", inCooldown: false, cooldownRemainingMs: 0 },
        ],
      });
    });

    it("reports total cooldown with smallest remaining cooldown as nextAvailableInMs", () => {
      process.env.GEMINI_MODELS = "health-a:10,health-b:5";
      markModelCooldown("health-a", 2_000);
      markModelCooldown("health-b", 1_000);

      expect(getRouterHealthSnapshot(5_000)).toEqual({
        totalModels: 2,
        availableModels: 0,
        coolingDownModels: 2,
        isAnyModelAvailable: false,
        nextAvailableInMs: 56_000,
        models: [
          { model: "health-a", inCooldown: true, cooldownRemainingMs: 57_000 },
          { model: "health-b", inCooldown: true, cooldownRemainingMs: 56_000 },
        ],
      });
    });

    it("recovers availability once cooldown expires", () => {
      process.env.GEMINI_MODELS = "health-a:10,health-b:5";
      markModelCooldown("health-a", 2_000);
      markModelCooldown("health-b", 1_000);

      expect(getRouterHealthSnapshot(61_000)).toEqual({
        totalModels: 2,
        availableModels: 1,
        coolingDownModels: 1,
        isAnyModelAvailable: true,
        nextAvailableInMs: 0,
        models: [
          { model: "health-a", inCooldown: true, cooldownRemainingMs: 1_000 },
          { model: "health-b", inCooldown: false, cooldownRemainingMs: 0 },
        ],
      });
    });

    it("is side-effect free and does not mutate weighted selection state", () => {
      process.env.GEMINI_MODELS = "health-a:10,health-b:5";
      const firstBefore = selectModelOrder(1_000)[0];
      expect(firstBefore).toBe("health-a");

      getRouterHealthSnapshot(1_001);
      getRouterHealthSnapshot(1_002);

      // Next selection should follow normal weighted progression (a, b, a).
      const second = selectModelOrder(1_003)[0];
      expect(second).toBe("health-b");
      const third = selectModelOrder(1_004)[0];
      expect(third).toBe("health-a");
    });
  });

  describe("fresh module isolation", () => {
    it("starts with clean cooldowns and weight rotation state on reload", async () => {
      process.env.GEMINI_MODELS = "reset-a:10,reset-b:5";
      markModelCooldown("reset-a", 1_000);
      expect(isModelInCooldown("reset-a", 5_000)).toBe(true);
      selectModelOrder(5_000);

      vi.resetModules();
      const fresh = await import("@/lib/api/gemini-model-router");

      expect(fresh.isModelInCooldown("reset-a", 5_000)).toBe(false);
      expect(fresh.getRouterHealthSnapshot(5_000).isAnyModelAvailable).toBe(true);
      expect(fresh.selectModelOrder(5_000)[0]).toBe("reset-a");
    });
  });
});
