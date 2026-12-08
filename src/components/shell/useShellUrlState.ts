"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ALL_GROUPS_VALUE,
  buildShellHref,
  getCurrentCycleSlug,
  isValidCycleSlug,
  mergeShellSearchParams,
  parseCycleParam,
  parseGroupParam,
  stepCycleSlug,
} from "@/utils/url-state";

export interface UseShellUrlStateParams {
  availableIds: string[];
  initialGroupId?: string;
  initialCycle?: string;
}

export function useShellUrlState({
  availableIds,
  initialGroupId,
  initialCycle,
}: UseShellUrlStateParams) {
  const router = useRouter();
  const pathname = usePathname() || "/dashboard";
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();

  const rawUrlGroup = searchParams.get("group");
  const rawUrlCycle = searchParams.get("cycle");
  const defaultCycle = React.useMemo(
    () => parseCycleParam(initialCycle, getCurrentCycleSlug()),
    [initialCycle],
  );

  const [optimistic, setOptimistic] = React.useState<{
    forSearchKey: string;
    group?: string;
    cycle?: string;
  }>({ forSearchKey: searchKey });

  React.useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setOptimistic((prev) =>
          prev.forSearchKey !== searchKey ? { forSearchKey: searchKey } : prev,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [searchKey]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      setOptimistic({
        forSearchKey: new URLSearchParams(window.location.search).toString(),
      });
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const isOptimisticActive = optimistic.forSearchKey === searchKey;

  const activeGroupId = React.useMemo(() => {
    if (isOptimisticActive && optimistic.group !== undefined) {
      return parseGroupParam(optimistic.group, availableIds);
    }
    if (rawUrlGroup !== null) {
      return parseGroupParam(rawUrlGroup, availableIds);
    }
    return parseGroupParam(initialGroupId, availableIds);
  }, [availableIds, initialGroupId, isOptimisticActive, optimistic.group, rawUrlGroup]);

  const cycle = React.useMemo(() => {
    if (isOptimisticActive && optimistic.cycle !== undefined) {
      return parseCycleParam(optimistic.cycle, defaultCycle);
    }
    if (rawUrlCycle !== null) {
      return parseCycleParam(rawUrlCycle, defaultCycle);
    }
    return defaultCycle;
  }, [defaultCycle, isOptimisticActive, optimistic.cycle, rawUrlCycle]);

  const hasGroupInNav =
    rawUrlGroup !== null ||
    (isOptimisticActive && optimistic.group !== undefined) ||
    activeGroupId !== ALL_GROUPS_VALUE;

  const hasCycleInNav =
    isValidCycleSlug(rawUrlCycle) ||
    (isOptimisticActive && optimistic.cycle !== undefined) ||
    isValidCycleSlug(initialCycle);

  const replaceUrlState = React.useCallback(
    (params: { group?: string; cycle?: string }) => {
      const currentSearch =
        typeof window !== "undefined" && window.location.search
          ? window.location.search
          : searchParams;
      const nextHref = mergeShellSearchParams(pathname, currentSearch, params);
      router.replace(nextHref, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const activateGroupInUrl = React.useCallback(
    (groupId: string) => {
      const nextCycleParam = hasCycleInNav ? cycle : undefined;
      setOptimistic((prev) => ({
        forSearchKey: searchKey,
        group: groupId,
        cycle: prev.forSearchKey === searchKey ? (prev.cycle ?? nextCycleParam) : nextCycleParam,
      }));
      replaceUrlState({
        group: groupId,
        ...(nextCycleParam ? { cycle: nextCycleParam } : {}),
      });
    },
    [cycle, hasCycleInNav, replaceUrlState, searchKey],
  );

  const setActiveGroup = React.useCallback(
    (nextGroupId: string) => {
      activateGroupInUrl(parseGroupParam(nextGroupId, availableIds));
    },
    [activateGroupInUrl, availableIds],
  );

  const setCycle = React.useCallback(
    (nextCycle: string) => {
      const normalizedCycle = parseCycleParam(nextCycle, cycle);
      const nextGroupParam = hasGroupInNav ? activeGroupId : undefined;
      setOptimistic((prev) => ({
        forSearchKey: searchKey,
        group: prev.forSearchKey === searchKey ? (prev.group ?? nextGroupParam) : nextGroupParam,
        cycle: normalizedCycle,
      }));
      replaceUrlState({
        ...(nextGroupParam ? { group: nextGroupParam } : {}),
        cycle: normalizedCycle,
      });
    },
    [activeGroupId, cycle, hasGroupInNav, replaceUrlState, searchKey],
  );

  const stepCycle = React.useCallback(
    (deltaMonths: number) => setCycle(stepCycleSlug(cycle, deltaMonths)),
    [cycle, setCycle],
  );

  const buildNavHref = React.useCallback(
    (targetPathname: string, extraParams?: Record<string, string | null | undefined>) =>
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
