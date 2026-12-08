import { z } from "zod";
import { ValidationError } from "@/lib/errors";

export function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      z.flattenError(parsed.error),
    );
  }
  return parsed.data;
}
