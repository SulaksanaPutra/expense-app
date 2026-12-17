import { beforeEach, describe, expect, it, vi } from "vitest";
import { ValidationError } from "@/lib/errors";

const { getUserIdMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
  },
}));

import { expensesController } from "@/controllers/expenses.controller";

const VALID_GROUP_ID = "22222222-2222-4222-8222-222222222222";
const SENTINEL_ERROR = "PASSED_EXPENSE_DATE_VALIDATION";

function makeCreateInput(expenseDate: string) {
  return {
    groupId: VALID_GROUP_ID,
    description: "Groceries",
    category: "Food",
    amountCents: 2500,
    expenseDate,
  };
}

describe("ISO date validation in expensesController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockRejectedValue(new Error(SENTINEL_ERROR));
  });

  it("accepts valid calendar dates and rejects impossible dates", async () => {
    await expect(
      expensesController.create(makeCreateInput("2026-02-28")),
    ).rejects.toThrow(SENTINEL_ERROR);
    await expect(
      expensesController.create(makeCreateInput("2024-02-29")),
    ).rejects.toThrow(SENTINEL_ERROR);

    getUserIdMock.mockClear();

    await expect(
      expensesController.create(makeCreateInput("2026-02-29")),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      expensesController.create(makeCreateInput("2026-13-01")),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      expensesController.create(makeCreateInput("not-a-date")),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(getUserIdMock).not.toHaveBeenCalled();
  });

  it("accepts ISO dates and RFC3339 timestamps", async () => {
    await expect(
      expensesController.create(makeCreateInput("2026-12-16")),
    ).rejects.toThrow(SENTINEL_ERROR);
    await expect(
      expensesController.create(makeCreateInput("2026-12-16T08:30:00.000Z")),
    ).rejects.toThrow(SENTINEL_ERROR);
    await expect(
      expensesController.create(makeCreateInput("2026-12-16T08:30:00+08:00")),
    ).rejects.toThrow(SENTINEL_ERROR);

    getUserIdMock.mockClear();

    await expect(
      expensesController.create(makeCreateInput("2026-02-30T08:30:00Z")),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(getUserIdMock).not.toHaveBeenCalled();
  });
});
