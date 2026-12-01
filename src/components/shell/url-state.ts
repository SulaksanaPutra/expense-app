import {
  ALL_GROUPS_VALUE,
  formatCycleLabel,
  formatCycleSlug,
  getCurrentCycleSlug,
  getCyclePickerOptions,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
  type CycleOption,
} from "@/lib/cycles";

export {
  ALL_GROUPS_VALUE,
  formatCycleLabel,
  formatCycleSlug,
  getCurrentCycleSlug,
  getCyclePickerOptions,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
  type CycleOption,
};

export function parseGroupParam(
  raw: string | null | undefined,
  availableGroupIds?: string[],
): string {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === ALL_GROUPS_VALUE) {
    return ALL_GROUPS_VALUE;
  }
  if (availableGroupIds && availableGroupIds.length > 0) {
    return availableGroupIds.includes(trimmed) ? trimmed : ALL_GROUPS_VALUE;
  }
  return trimmed;
}

export interface ShellQueryState {
  group?: string | null;
  cycle?: string | null;
}

export function buildShellHref(
  pathname: string,
  state: ShellQueryState,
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

export function mergeShellSearchParams(
  pathname: string,
  currentSearchParams: URLSearchParams | string,
  updates: ShellQueryState,
): string {
  const params = new URLSearchParams(
    typeof currentSearchParams === "string"
      ? currentSearchParams
      : currentSearchParams.toString(),
  );

  if (updates.group !== undefined) {
    if (updates.group) {
      params.set("group", updates.group);
    } else {
      params.delete("group");
    }
  }

  if (updates.cycle !== undefined) {
    if (updates.cycle && isValidCycleSlug(updates.cycle)) {
      params.set("cycle", updates.cycle);
    } else {
      params.delete("cycle");
    }
  }

  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
