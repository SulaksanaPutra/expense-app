import { ValidationError } from "@/lib/errors";

interface ValidationIssueLike {
  readonly message: string;
  readonly path: ReadonlyArray<PropertyKey>;
}

interface ValidationErrorLike {
  readonly issues: ReadonlyArray<ValidationIssueLike>;
}

interface SafeParseSchemaLike<T> {
  safeParse(
    input: unknown,
  ):
    | { readonly success: true; readonly data: T }
    | { readonly success: false; readonly error: ValidationErrorLike };
}

function flattenValidationIssues(error: ValidationErrorLike): {
  formErrors: string[];
  fieldErrors: Record<string, string[]>;
} {
  const formErrors: string[] = [];
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    if (issue.path.length > 0) {
      const key = String(issue.path[0]);
      const bucket = fieldErrors[key] ?? [];
      bucket.push(issue.message);
      fieldErrors[key] = bucket;
    } else {
      formErrors.push(issue.message);
    }
  }
  return { formErrors, fieldErrors };
}

export function parseInput<T>(
  schema: SafeParseSchemaLike<T>,
  rawInput: unknown,
): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      flattenValidationIssues(parsed.error),
    );
  }
  return parsed.data;
}
