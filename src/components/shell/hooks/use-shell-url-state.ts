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

export function useShellUrlState({
  availableIds,
  initialGroupId,
  initialCycle,
}: {
  availableIds: string[];
  initialGroupId?: string;
  initialCycle?: string;
}) {
  const router = useRouter();
  const pathname = usePathname() || "/dashboard";
  const searchParams = useSearchParams();

  const rawUrlGroup = searchParams.get("group");
  const rawUrlCycle = searchParams.get("cycle");
  const defaultCycle = React.useMemo(
    () => parseCycleParam(initialCycle, getCurrentCycleSlug()),
    [initialCycle],
  );

  const [optimistic, setOptimistic] = React.useState<{
    group?: string;
    cycle?: string;
  } | null>(null);

  React.useEffect(() => {
    if (!optimistic) return;
    const groupMatched =
      optimistic.group === undefined || rawUrlGroup === optimistic.group;
    const cycleMatched =
      optimistic.cycle === undefined || rawUrlCycle === optimistic.cycle;
    if (!groupMatched || !cycleMatched) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setOptimistic((prev) => {
          if (!prev) return prev;
          const prevGroupMatched =
            prev.group === undefined || rawUrlGroup === prev.group;
          const prevCycleMatched =
            prev.cycle === undefined || rawUrlCycle === prev.cycle;
          return prevGroupMatched && prevCycleMatched ? null : prev;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [optimistic, rawUrlCycle, rawUrlGroup]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      setOptimistic(null);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const optimisticGroup = optimistic?.group;
  const optimisticCycle = optimistic?.cycle;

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
        cycle: prev?.cycle ?? nextCycleParam,
      }));
      replaceUrlState({
        group: groupId,
        ...(nextCycleParam ? { cycle: nextCycleParam } : {}),
      });
    },
    [cycle, hasCycleInNav, replaceUrlState],
  );

  const setActiveGroup = React.useCallback(
    (nextGroupId: string) => {
      const trimmed = nextGroupId.trim();
      activateGroupInUrl(
        !trimmed ||
          trimmed === ALL_GROUPS_VALUE ||
          !availableIds.includes(trimmed)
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
        group: prev?.group ?? nextGroupParam,
        cycle: normalizedCycle,
      }));
      replaceUrlState({
        ...(nextGroupParam ? { group: nextGroupParam } : {}),
        cycle: normalizedCycle,
      });
    },
    [activeGroupId, cycle, hasGroupInNav, replaceUrlState],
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
