import { describe, expect, it } from "vitest";
import { loadOrEmptyList, loadOrFallback } from "@/lib/api/ssr-helpers";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";

describe("ssr-helpers mutation coverage", () => {
  describe("loadOrFallback", () => {
    it("returns the loaded value when the loader succeeds", async () => {
      const result = await loadOrFallback(async () => ({ count: 42 }), {
        count: 0,
      });
      expect(result).toEqual({ count: 42 });
    });

    it("returns the fallback when the loader throws RecordNotFoundError", async () => {
      const fallback = { count: 0 };
      const result = await loadOrFallback(async () => {
        throw new RecordNotFoundError({ resource: "summary" });
      }, fallback);
      expect(result).toBe(fallback);
    });

    it("rethrows errors that are not RecordNotFoundError", async () => {
      await expect(
        loadOrFallback(async () => {
          throw new AccessDeniedError();
        }, null),
      ).rejects.toThrow(AccessDeniedError);

      await expect(
        loadOrFallback(async () => {
          throw new Error("unexpected failure");
        }, "default"),
      ).rejects.toThrow("unexpected failure");
    });
  });

  describe("loadOrEmptyList", () => {
    it("returns the loaded list and metadata when the loader succeeds", async () => {
      const payload = { data: ["a", "b"], meta: { total: 2 } };
      const result = await loadOrEmptyList(async () => payload);
      expect(result).toEqual(payload);
    });

    it("returns an empty data array when the loader throws RecordNotFoundError", async () => {
      const result = await loadOrEmptyList<string, { total: number }>(
        async () => {
          throw new RecordNotFoundError({ resource: "expenses" });
        },
      );
      expect(result).toEqual({ data: [] });
      expect(result.meta).toBeUndefined();
    });

    it("rethrows errors that are not RecordNotFoundError", async () => {
      await expect(
        loadOrEmptyList(async () => {
          throw new AccessDeniedError();
        }),
      ).rejects.toThrow(AccessDeniedError);

      await expect(
        loadOrEmptyList(async () => {
          throw new Error("db timeout");
        }),
      ).rejects.toThrow("db timeout");
    });
  });
});
