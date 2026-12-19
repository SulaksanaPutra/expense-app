import { describe, expect, it, vi } from "vitest";
import { RecordNotFoundError } from "@/lib/errors";
import {
  HYDRATION_BATCH_SIZE,
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";

describe("hydration utilities (mutation)", () => {
  it("exposes HYDRATION_BATCH_SIZE as 100", () => {
    expect(HYDRATION_BATCH_SIZE).toBe(100);
  });

  it("returns an empty map without invoking loader when ids are empty or falsy", async () => {
    const loader = vi.fn(async () => []);
    const result = await hydrateMapById(["", ""], loader);
    expect(result.size).toBe(0);
    expect(loader).not.toHaveBeenCalled();
  });

  it("does not issue an extra empty batch when uniqueIds length is an exact multiple of 100", async () => {
    const exact100 = Array.from({ length: 100 }, (_, idx) => `exact-${idx}`);
    const seenBatches: string[][] = [];
    const map = await hydrateMapById(exact100, async (batch) => {
      seenBatches.push(batch);
      return batch.map((id) => ({ id }));
    });
    expect(seenBatches).toHaveLength(1);
    expect(seenBatches[0]).toHaveLength(100);
    expect(map.size).toBe(100);
  });

  it("deduplicates ids, splits across batches of 100, and applies transformMany", async () => {
    const ids = Array.from({ length: 105 }, (_, idx) => `id-${idx}`);
    ids.push("id-0", "id-1", "");
    const seenBatches: string[][] = [];

    const map = await hydrateMapById(
      ids,
      async (batch) => {
        seenBatches.push(batch);
        return batch.map((id) => ({ id, rawName: `Raw ${id}` }));
      },
      (items) =>
        items.map((item) => ({
          id: item.id,
          name: item.rawName.toUpperCase(),
        })),
    );

    expect(seenBatches).toHaveLength(2);
    expect(seenBatches[0]).toHaveLength(100);
    expect(seenBatches[1]).toHaveLength(5);
    expect(map.size).toBe(105);
    expect(map.get("id-0")).toEqual({ id: "id-0", name: "RAW ID-0" });
    expect(map.get("id-104")).toEqual({ id: "id-104", name: "RAW ID-104" });
  });

  it("swallows RecordNotFoundError per batch while rethrowing other errors", async () => {
    const ids = Array.from({ length: 102 }, (_, idx) => `u-${idx}`);
    let callCount = 0;
    const partial = await hydrateMapById(ids, async (batch) => {
      callCount += 1;
      if (callCount === 1) {
        throw new RecordNotFoundError();
      }
      return batch.map((id) => ({ id }));
    });
    expect(partial.size).toBe(2);
    expect(partial.get("u-100")).toEqual({ id: "u-100" });

    await expect(
      hydrateMapById(["u-1"], async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });

  it("builds fallback user resource with exact expected fields", () => {
    expect(buildFallbackUserResource("user-42")).toEqual({
      id: "user-42",
      fullName: "Unknown User",
      email: "",
      avatarUrl: null,
    });
  });
});
