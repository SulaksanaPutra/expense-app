import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/utils/url-state";

export { DEFAULT_AUTH_REDIRECT, sanitizeRedirectPath };

export function resolveRedirectParam(
  params:
    | { get(name: string): string | null }
    | Record<string, string | string[] | undefined>,
  fallback: string = DEFAULT_AUTH_REDIRECT,
): string {
  let raw: string | null = null;
  if (typeof (params as { get?: unknown }).get === "function") {
    const getter = params as { get(name: string): string | null };
    raw = getter.get("next") ?? getter.get("redirect");
  } else {
    const record = params as Record<string, string | string[] | undefined>;
    const candidate = record.next ?? record.redirect;
    if (typeof candidate === "string") {
      raw = candidate;
    } else if (Array.isArray(candidate) && typeof candidate[0] === "string") {
      raw = candidate[0];
    }
  }
  return sanitizeRedirectPath(raw, fallback);
}
