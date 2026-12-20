import { describe, expect, it } from "vitest";
import { loadOrEmptyList } from "@/lib/api/ssr-helpers";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";

describe("ssr-helpers mutation coverage", () => {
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
