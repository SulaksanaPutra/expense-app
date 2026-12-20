"use client";

import * as React from "react";

let popStateVersion = 0;

function subscribeVersionedPopState(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return (): void => {};
  const handlePopState = (): void => {
    popStateVersion += 1;
    onStoreChange();
  };
  window.addEventListener("popstate", handlePopState);
  return (): void => window.removeEventListener("popstate", handlePopState);
}

function getPopStateVersion(): number {
  return popStateVersion;
}

function getServerPopStateVersion(): number {
  return 0;
}

export function usePopStateVersion(): number {
  return React.useSyncExternalStore(
    subscribeVersionedPopState,
    getPopStateVersion,
    getServerPopStateVersion,
  );
}
