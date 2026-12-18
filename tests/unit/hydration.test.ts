import { describe, expect, it, vi } from "vitest";
import { DatabaseOperationError, RecordNotFoundError } from "@/lib/errors";
import {
  HYDRATION_BATCH_SIZE,
  hydrateMapById,
} from "@/lib/transform/hydration";

describe("hydrateMapById chunked batching (src/lib/hydration.ts)", () => {
  it("exports HYDRATION_BATCH_SIZE as 100", () => {
    expect(HYDRATION_BATCH_SIZE).toBe(100);
  });

  it("splits >100 unique IDs into batches of 100 and merges all results into one Map", async () => {
    const uniqueIds = Array.from(
      { length: 245 },
      (_, index) => `id-${index + 1}`,
    );
    const inputWithDuplicates = [...uniqueIds, "id-1", "id-100", "", ""];

    const loader = vi.fn(async (batch: string[]) =>
      batch.map((id) => ({ id, label: `Label ${id}` })),
    );

    const result = await hydrateMapById(inputWithDuplicates, loader);

    expect(loader).toHaveBeenCalledTimes(3);
    expect(loader.mock.calls[0]?.[0]).toHaveLength(100);
    expect(loader.mock.calls[1]?.[0]).toHaveLength(100);
    expect(loader.mock.calls[2]?.[0]).toHaveLength(45);

    expect(result.size).toBe(245);
    expect(result.get("id-1")).toEqual({ id: "id-1", label: "Label id-1" });
    expect(result.get("id-101")).toEqual({
      id: "id-101",
      label: "Label id-101",
    });
    expect(result.get("id-245")).toEqual({
      id: "id-245",
      label: "Label id-245",
    });
  });

  it("applies transformMany across all merged batches", async () => {
    const ids = Array.from({ length: 120 }, (_, index) => `u-${index + 1}`);
    const loader = vi.fn(async (batch: string[]) =>
      batch.map((id) => ({ id, raw: id.toUpperCase() })),
    );

    const result = await hydrateMapById(ids, loader, (items) =>
      items.map((item) => ({ id: item.id, formatted: `[${item.raw}]` })),
    );

    expect(loader).toHaveBeenCalledTimes(2);
    expect(result.size).toBe(120);
    expect(result.get("u-120")).toEqual({ id: "u-120", formatted: "[U-120]" });
  });

  it("tolerates RecordNotFoundError on an individual batch without losing other batches", async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `g-${index + 1}`);
    const loader = vi.fn(async (batch: string[]) => {
      if (batch[0] === "g-101") {
        throw new RecordNotFoundError();
      }
      return batch.map((id) => ({ id }));
    });

    const result = await hydrateMapById(ids, loader);

    expect(loader).toHaveBeenCalledTimes(2);
    expect(result.size).toBe(100);
    expect(result.has("g-1")).toBe(true);
    expect(result.has("g-101")).toBe(false);
  });

  it("rethrows non-RecordNotFoundError failures and skips loader for empty inputs", async () => {
    const emptyLoader = vi.fn(async (batch: string[]) =>
      batch.map((id) => ({ id })),
    );
    const emptyMap = await hydrateMapById(["", ""], emptyLoader);
    expect(emptyMap.size).toBe(0);
    expect(emptyLoader).not.toHaveBeenCalled();

    const failingLoader = vi.fn(async () => {
      throw new DatabaseOperationError();
    });
    await expect(
      hydrateMapById(["id-1"], failingLoader),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
  });
});
