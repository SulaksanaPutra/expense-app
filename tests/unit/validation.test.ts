import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, ValidationError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";

describe("parseInput", () => {
  it("returns parsed and transformed data for valid input", () => {
    const schema = z.object({
      amount: z.number().finite(),
      currency: z.string().trim().toUpperCase(),
    });

    const result = parseInput(schema, { amount: 1250, currency: " usd " });
    expect(result).toEqual({ amount: 1250, currency: "USD" });
  });

  it("rejects NaN and non-finite numbers with ValidationError and flattened fieldErrors", () => {
    const schema = z.object({
      amount: z.number(),
    });

    for (const invalidAmount of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      let caught: unknown;
      try {
        parseInput(schema, { amount: invalidAmount });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ValidationError);
      expect(caught).toBeInstanceOf(AppError);
      if (caught instanceof ValidationError) {
        expect(caught.code).toBe("VALIDATION_ERROR");
        expect(caught.name).toBe("ValidationError");
        expect(caught.details).toBeDefined();
        const details = caught.details as {
          formErrors: string[];
          fieldErrors: Record<string, string[] | undefined>;
        };
        expect(Array.isArray(details.formErrors)).toBe(true);
        expect(details.fieldErrors.amount?.length).toBeGreaterThan(0);
      }
    }
  });

  it("populates formErrors for root-level validation failures", () => {
    const schema = z.string().min(3, "Too short");

    let caught: unknown;
    try {
      parseInput(schema, "ab");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    if (caught instanceof ValidationError) {
      expect(caught.message).toBe("Too short");
      const details = caught.details as {
        formErrors: string[];
        fieldErrors: Record<string, string[] | undefined>;
      };
      expect(details.formErrors).toContain("Too short");
    }
  });

  it("falls back to a non-empty message when a refine rule supplies an empty custom message", () => {
    const schema = z.string().refine(() => false, "");

    let caught: unknown;
    try {
      parseInput(schema, "x");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    if (caught instanceof ValidationError) {
      expect(caught.message).toBe("Invalid input");
      expect(caught.code).toBe("VALIDATION_ERROR");
    }
  });
});
