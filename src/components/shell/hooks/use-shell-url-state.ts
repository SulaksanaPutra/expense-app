"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ALL_GROUPS_VALUE,
  buildShellHref,
  getCurrentCycleSlug,
  isValidCycleSlug,
  parseCycleParam,
  sanitizeRedirectPath,
  stepCycleSlug,
} from "@/utils/url-state";

export function mergeShellSearchParams(
  pathname: string,
  currentSearchParams: URLSearchParams | string,
  updates: { group?: string | null; cycle?: string | null },
): string {
  const params = new URLSearchParams(
    typeof currentSearchParams === "string"
      ? currentSearchParams
      : currentSearchParams.toString(),
  );

  if (updates.group !== undefined || updates.cycle !== undefined) {
    params.delete("page");
  }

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

let popStateVersion = 0;

function subscribePopState(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handlePopState = () => {
    popStateVersion += 1;
    onStoreChange();
  };
  window.addEventListener("popstate", handlePopState);
  return () => {
    window.removeEventListener("popstate", handlePopState);
  };
}

function getPopStateSnapshot(): number {
  return popStateVersion;
}

function getPopStateServerSnapshot(): number {
  return 0;
}

export function useShellUrlState({
  availableIds,
  initialGroupId,
  initialCycle,
}: {
  availableIds: readonly string[];
  initialGroupId?: string;
  initialCycle?: string;
}) {
  const router = useRouter();
  const pathname = usePathname() || "/dashboard";
  const searchParams = useSearchParams();
  const popVersion = React.useSyncExternalStore(
    subscribePopState,
    getPopStateSnapshot,
    getPopStateServerSnapshot,
  );

  const rawUrlGroup = searchParams.get("group");
  const rawUrlCycle = searchParams.get("cycle");
  const defaultCycle = React.useMemo(
    () => parseCycleParam(initialCycle, getCurrentCycleSlug()),
    [initialCycle],
  );

  const [optimistic, setOptimistic] = React.useState<{
    group?: string;
    cycle?: string;
    popVersion: number;
  } | null>(null);

  const activeOptimistic = React.useMemo(() => {
    if (!optimistic) return null;
    if (optimistic.popVersion !== popVersion) return null;
    const groupMatched =
      optimistic.group === undefined || rawUrlGroup === optimistic.group;
    const cycleMatched =
      optimistic.cycle === undefined || rawUrlCycle === optimistic.cycle;
    if (groupMatched && cycleMatched) return null;
    return optimistic;
  }, [optimistic, popVersion, rawUrlCycle, rawUrlGroup]);

  if (optimistic !== null && activeOptimistic === null) {
    setOptimistic(null);
  }

  const optimisticGroup = activeOptimistic?.group;
  const optimisticCycle = activeOptimistic?.cycle;

  const activeGroupId = React.useMemo(() => {
    const candidate =
      optimisticGroup !== undefined
        ? optimisticGroup
        : rawUrlGroup !== null
          ? rawUrlGroup
          : initialGroupId;
    const trimmed = candidate?.trim();
    return !trimmed ||
      trimmed === ALL_GROUPS_VALUE ||
      !availableIds.includes(trimmed)
      ? ALL_GROUPS_VALUE
      : trimmed;
  }, [availableIds, initialGroupId, optimisticGroup, rawUrlGroup]);

  const cycle = React.useMemo(() => {
    if (optimisticCycle !== undefined) {
      return parseCycleParam(optimisticCycle, defaultCycle);
    }
    if (rawUrlCycle !== null) {
      return parseCycleParam(rawUrlCycle, defaultCycle);
    }
    return defaultCycle;
  }, [defaultCycle, optimisticCycle, rawUrlCycle]);

  const hasGroupInNav =
    rawUrlGroup !== null ||
    optimisticGroup !== undefined ||
    activeGroupId !== ALL_GROUPS_VALUE;

  const hasCycleInNav =
    isValidCycleSlug(rawUrlCycle) ||
    optimisticCycle !== undefined ||
    isValidCycleSlug(initialCycle);

  const replaceUrlState = React.useCallback(
    (params: { group?: string; cycle?: string }) => {
      const currentSearch =
        typeof window !== "undefined" && window.location.search
          ? window.location.search
          : searchParams;
      const nextHref = mergeShellSearchParams(pathname, currentSearch, params);
      router.replace(sanitizeRedirectPath(nextHref, pathname), {
        scroll: false,
      });
    },
    [pathname, router, searchParams],
  );

  const activateGroupInUrl = React.useCallback(
    (groupId: string) => {
      const nextCycleParam = hasCycleInNav ? cycle : undefined;
      setOptimistic((prev) => ({
        group: groupId,
        cycle:
          (prev && prev.popVersion === popVersion ? prev.cycle : undefined) ??
          nextCycleParam,
        popVersion,
      }));
      replaceUrlState({
        group: groupId,
        ...(nextCycleParam ? { cycle: nextCycleParam } : {}),
      });
    },
    [cycle, hasCycleInNav, popVersion, replaceUrlState],
  );

  const setActiveGroup = React.useCallback(
    (nextGroupId: string, options?: { force?: boolean }) => {
      const trimmed = nextGroupId.trim();
      activateGroupInUrl(
        !trimmed ||
          trimmed === ALL_GROUPS_VALUE ||
          (!options?.force && !availableIds.includes(trimmed))
          ? ALL_GROUPS_VALUE
          : trimmed,
      );
    },
    [activateGroupInUrl, availableIds],
  );

  const setCycle = React.useCallback(
    (nextCycle: string) => {
      const normalizedCycle = parseCycleParam(nextCycle, cycle);
      const nextGroupParam = hasGroupInNav ? activeGroupId : undefined;
      setOptimistic((prev) => ({
        group:
          (prev && prev.popVersion === popVersion ? prev.group : undefined) ??
          nextGroupParam,
        cycle: normalizedCycle,
        popVersion,
      }));
      replaceUrlState({
        ...(nextGroupParam ? { group: nextGroupParam } : {}),
        cycle: normalizedCycle,
      });
    },
    [activeGroupId, cycle, hasGroupInNav, popVersion, replaceUrlState],
  );

  const stepCycle = React.useCallback(
    (deltaMonths: number) => setCycle(stepCycleSlug(cycle, deltaMonths)),
    [cycle, setCycle],
  );

  const buildNavHref = React.useCallback(
    (
      targetPathname: string,
      extraParams?: Record<string, string | null | undefined>,
    ) =>
      buildShellHref(
        targetPathname,
        {
          group: hasGroupInNav ? activeGroupId : null,
          cycle: hasCycleInNav ? cycle : null,
        },
        extraParams,
      ),
    [activeGroupId, cycle, hasCycleInNav, hasGroupInNav],
  );

  const refreshRouter = React.useCallback(() => {
    router.refresh?.();
  }, [router]);

  return {
    pathname,
    activeGroupId,
    cycle,
    activateGroupInUrl,
    setActiveGroup,
    setCycle,
    stepCycle,
    buildNavHref,
    refreshRouter,
  };
}
