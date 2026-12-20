import { Card } from "@/components/ui/card";

export default function ReportsLoading() {
  return (
    <div
      id="reports-loading"
      data-testid="reports-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading reports"
      className="flex flex-col gap-6 pb-12"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-2">
          <div className="h-8 w-36 animate-pulse rounded-full bg-hairline" />
          <div className="h-4 w-72 max-w-full animate-pulse rounded-full bg-hairline/70" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-28 animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-10 w-32 animate-pulse rounded-pill bg-hairline" />
        </div>
      </div>

      <Card
        variant="section"
        padding="sm"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-10 w-64 max-w-full animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-10 w-44 animate-pulse rounded-pill bg-surface-container-low" />
        </div>
        <div className="h-10 w-40 animate-pulse rounded-pill bg-surface-container-low" />
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <Card
            key={idx}
            variant="section"
            padding="md"
            className="flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-surface-container-low" />
                <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                  <div className="h-4 w-4/5 animate-pulse rounded-full bg-hairline" />
                  <div className="h-3.5 w-3/5 animate-pulse rounded-full bg-hairline/70" />
                </div>
              </div>
              <div className="h-3.5 w-full animate-pulse rounded-full bg-hairline/60" />
              <div className="flex flex-wrap gap-1.5 pt-1">
                <div className="h-6 w-32 animate-pulse rounded-pill bg-surface-container-low" />
                <div className="h-6 w-28 animate-pulse rounded-pill bg-surface-container-low" />
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-divider-soft pt-3">
              <div className="h-3.5 w-28 animate-pulse rounded-full bg-hairline/70" />
              <div className="h-8 w-24 animate-pulse rounded-pill bg-surface-container-low" />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
