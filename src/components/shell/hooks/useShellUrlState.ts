"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ALL_GROUPS_VALUE,
  buildShellHref,
  getCurrentCycleSlug,
  isValidCycleSlug,
  parseCycleParam,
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
    const candidate =
      isOptimisticActive && optimistic.group !== undefined
        ? optimistic.group
        : rawUrlGroup !== null
          ? rawUrlGroup
          : initialGroupId;
    const trimmed = candidate?.trim();
    return !trimmed ||
      trimmed === ALL_GROUPS_VALUE ||
      !availableIds.includes(trimmed)
      ? ALL_GROUPS_VALUE
      : trimmed;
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
