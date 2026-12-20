import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  isRetryableGeminiStatus,
  markModelCooldown,
  selectModelOrder,
} from "@/lib/api/gemini-model-router";

describe("gemini-model-router", () => {
  const originalModels = process.env.GEMINI_MODELS;
  const originalModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    delete process.env.GEMINI_MODELS;
    delete process.env.GEMINI_MODEL;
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
    expect(isRetryableGeminiStatus(503)).toBe(true);
    expect(isRetryableGeminiStatus(400)).toBe(false);
  });
});
