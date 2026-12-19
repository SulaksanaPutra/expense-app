import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";
import { FX_CONSTANTS, FX_RATE_SOURCE } from "@/types";

const { getUserIdMock, getRateMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getRateMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

vi.mock("@/services/fx.service", () => ({
  fxService: { getRate: getRateMock },
}));

import { fxController } from "@/controllers/fx.controller";

describe("fxController mutation coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue("11111111-1111-4111-8111-111111111111");
  });

  it("defaults from and to to DEFAULT_CURRENCY when omitted", async () => {
    getRateMock.mockResolvedValueOnce({
      from: FX_CONSTANTS.DEFAULT_CURRENCY,
      to: FX_CONSTANTS.DEFAULT_CURRENCY,
      rate: 1,
      source: FX_RATE_SOURCE.CACHE,
      isFallback: false,
    });

    const res = await fxController.getRate({});
    expect(getUserIdMock).toHaveBeenCalledTimes(1);
    expect(getRateMock).toHaveBeenCalledWith({
      from: FX_CONSTANTS.DEFAULT_CURRENCY,
      to: FX_CONSTANTS.DEFAULT_CURRENCY,
    });
    expect(res.data).toEqual({
      from: FX_CONSTANTS.DEFAULT_CURRENCY,
      to: FX_CONSTANTS.DEFAULT_CURRENCY,
      rate: 1,
      source: FX_RATE_SOURCE.CACHE,
      isFallback: false,
    });
  });

  it("trims and uppercases lowercase currency codes", async () => {
    getRateMock.mockResolvedValueOnce({
      from: "EUR",
      to: "JPY",
      rate: 162.5,
      source: FX_RATE_SOURCE.API,
      isFallback: false,
    });

    const res = await fxController.getRate({ from: "  eur ", to: "\tjpy  " });
    expect(getRateMock).toHaveBeenCalledWith({ from: "EUR", to: "JPY" });
    expect(res.data.from).toBe("EUR");
    expect(res.data.to).toBe("JPY");
    expect(res.data.rate).toBe(162.5);
  });

  it("rejects invalid from currency codes including prefix/suffix/length/non-alpha", async () => {
    for (const bad of ["US", "USDD", "1USD", "USD1", "123", "U$D", ""]) {
      await expect(
        fxController.getRate({ from: bad, to: "USD" }),
      ).rejects.toThrow(ValidationError);
    }
    expect(getRateMock).not.toHaveBeenCalled();
  });

  it("rejects invalid to currency codes including prefix/suffix/length/non-alpha", async () => {
    for (const bad of ["EU", "EURO", "9EUR", "EUR9", "999", "E-R", ""]) {
      await expect(
        fxController.getRate({ from: "USD", to: bad }),
      ).rejects.toThrow(ValidationError);
    }
    expect(getRateMock).not.toHaveBeenCalled();
  });
});
