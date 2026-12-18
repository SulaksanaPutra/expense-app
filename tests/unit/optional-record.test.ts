import { describe, expect, it } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  RecordNotFoundError,
} from "@/lib/errors";
import { loadOptionalRecord } from "@/lib/errors/optional-record";

describe("loadOptionalRecord", () => {
  it("returns resolved objects and falsy primitive values verbatim", async () => {
    await expect(
      loadOptionalRecord(async () => ({ id: "rec-1" })),
    ).resolves.toEqual({
      id: "rec-1",
    });
    await expect(loadOptionalRecord(async () => 0)).resolves.toBe(0);
    await expect(loadOptionalRecord(async () => "")).resolves.toBe("");
    await expect(loadOptionalRecord(async () => false)).resolves.toBe(false);
    await expect(loadOptionalRecord(async () => [])).resolves.toEqual([]);
  });

  it("returns null when the loader rejects with RecordNotFoundError", async () => {
    await expect(
      loadOptionalRecord(async () => {
        throw new RecordNotFoundError({ table: "report_templates" });
      }),
    ).resolves.toBeNull();
  });

  it("rethrows non-RecordNotFoundError domain and runtime errors untouched", async () => {
    const accessErr = new AccessDeniedError({ reason: "not_member" });
    await expect(
      loadOptionalRecord(async () => {
        throw accessErr;
      }),
    ).rejects.toBe(accessErr);

    const dbErr = new DatabaseOperationError({ reason: "connection_lost" });
    await expect(
      loadOptionalRecord(async () => {
        throw dbErr;
      }),
    ).rejects.toBe(dbErr);

    const genericErr = new Error("unexpected failure");
    await expect(
      loadOptionalRecord(async () => {
        throw genericErr;
      }),
    ).rejects.toBe(genericErr);

    await expect(
      loadOptionalRecord(async () => {
        throw "raw-string-error";
      }),
    ).rejects.toBe("raw-string-error");
  });
});
