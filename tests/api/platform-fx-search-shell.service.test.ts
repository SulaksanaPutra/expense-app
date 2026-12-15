import { beforeEach, describe, expect, it } from "vitest";
import { ValidationDomainError } from "@/lib/errors";
import { clearCacheForTests } from "@/lib/fx/cache";
import { fxService } from "@/services/fx.service";

describe("fxService", () => {
  beforeEach(() => {
    clearCacheForTests();
  });

  it("enforces validation errors for malformed currency codes", async () => {
    await expect(
      fxService.getRate({ from: "U1D", to: "EUR" }),
    ).rejects.toThrow(ValidationDomainError);
  });
});
