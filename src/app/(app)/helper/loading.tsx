import type { ReactNode } from "react";

export default function HelperLoading(): ReactNode {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Ask Helper"
      className="helper-page-shell mx-auto flex w-full max-w-2xl flex-col gap-3"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-10 animate-pulse rounded-full bg-surface-container-low" />
          <div className="flex flex-col gap-1.5">
            <div className="h-6 w-32 animate-pulse rounded-sm bg-surface-container-low" />
            <div className="h-3.5 w-60 animate-pulse rounded-sm bg-surface-container-low" />
          </div>
        </div>
        <div className="flex gap-2">
          <div className="h-11 w-24 animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-11 w-24 animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-11 w-28 animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-11 w-24 animate-pulse rounded-pill bg-surface-container-low" />
        </div>
      </div>
      <div className="flex-1 animate-pulse rounded-panel border border-hairline bg-surface-container-lowest" />
    </div>
  );
}
