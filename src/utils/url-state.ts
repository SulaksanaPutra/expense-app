import {
  ALL_GROUPS_VALUE,
  getCurrentCycleSlug,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
} from "./cycles";

export {
  ALL_GROUPS_VALUE,
  getCurrentCycleSlug,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
};

export const DEFAULT_AUTH_REDIRECT = "/dashboard";

export function formatCycleLabel(
  cycle: string,
  monthFormat: "long" | "short" = "long",
): string {
  const safe = parseCycleParam(cycle);
  const [yearStr, monthStr] = safe.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const date = new Date(Date.UTC(year, monthIdx, 1));

  return new Intl.DateTimeFormat("en-US", {
    month: monthFormat,
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function sanitizeRedirectPath(
  rawPath: string | null | undefined,
  fallback: string = DEFAULT_AUTH_REDIRECT,
): string {
  if (!rawPath) {
    return fallback;
  }

  const trimmed = rawPath.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (
      parsed.origin !== "http://localhost" ||
      !parsed.pathname.startsWith("/") ||
      parsed.pathname.startsWith("//")
    ) {
      return fallback;
    }

    if (
      parsed.pathname === "/login" ||
      parsed.pathname.startsWith("/auth/")
    ) {
      return fallback;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch (err) {
    console.warn("[url-state:sanitizeRedirectPath] Invalid redirect path:", err);
    return fallback;
  }
}

export function buildShellHref(
  pathname: string,
  state: { group?: string | null; cycle?: string | null },
  extraParams?: Record<string, string | null | undefined>,
): string {
  const params = new URLSearchParams();

  if (state.group) {
    params.set("group", state.group);
  }
  if (state.cycle && isValidCycleSlug(state.cycle)) {
    params.set("cycle", state.cycle);
  }

  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      if (value === null || value === undefined || value === "") {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
  }

  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
