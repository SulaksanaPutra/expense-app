import type { ReactNode } from "react";

export default function HelperLoading(): ReactNode {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Ask Helper"
      className="helper-page-shell mx-auto flex w-full max-w-2xl flex-col gap-2.5"
    >
      <div className="h-7 w-32 animate-pulse rounded-sm bg-surface-container-low" />
      <div className="flex gap-1.5">
        <div className="h-11 w-24 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-11 w-24 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-11 w-28 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-11 w-24 animate-pulse rounded-pill bg-surface-container-low" />
      </div>
      <div className="flex-1 animate-pulse rounded-panel border border-hairline bg-surface-container-lowest" />
    </div>
  );
}
