import { Card } from "@/components/ui/card";

export default function DashboardLoading() {
  return (
    <div
      id="dashboard-loading"
      data-testid="dashboard-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading dashboard overview"
      className="flex flex-col gap-6 pb-12"
    >
      <div className="flex flex-col gap-4 lg:hidden">
        <Card variant="kpi" padding="md" className="flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="h-3 w-36 max-w-full animate-pulse rounded-full bg-hairline" />
            <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-surface-container-low" />
          </div>
          <div className="h-8 w-36 max-w-full animate-pulse rounded-full bg-hairline" />
          <div className="flex items-center gap-2">
            <div className="h-5 w-20 shrink-0 animate-pulse rounded-pill bg-surface-container-low" />
            <div className="h-3.5 w-28 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="flex items-center justify-between border-t border-divider-soft pt-3">
            <div className="flex items-center gap-1.5">
              <div className="h-1.5 w-5 animate-pulse rounded-pill bg-hairline" />
              <div className="h-1.5 w-1.5 animate-pulse rounded-pill bg-hairline/60" />
              <div className="h-1.5 w-1.5 animate-pulse rounded-pill bg-hairline/60" />
            </div>
            <div className="h-4 w-16 animate-pulse rounded-full bg-hairline/70" />
          </div>
        </Card>

        <Card
          variant="section"
          padding="sm"
          className="flex flex-col gap-3.5 p-4"
        >
          <div className="grid grid-cols-3 gap-1.5 rounded-pill bg-surface-container-low p-1">
            {[0, 1, 2].map((tab) => (
              <div
                key={tab}
                className="h-7 animate-pulse rounded-pill bg-surface-container-lowest"
              />
            ))}
          </div>
          <div className="space-y-2.5">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="flex items-center justify-between gap-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-hairline" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="h-3.5 w-24 max-w-full animate-pulse rounded-full bg-hairline" />
                    <div className="h-3 w-32 max-w-full animate-pulse rounded-full bg-hairline/70" />
                  </div>
                </div>
                <div className="h-7 w-16 shrink-0 animate-pulse rounded-pill bg-hairline" />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="hidden lg:flex lg:flex-col lg:gap-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2">
            <div className="h-8 w-56 animate-pulse rounded-full bg-hairline" />
            <div className="h-4 w-64 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-28 animate-pulse rounded-pill bg-hairline" />
            <div className="h-9 w-9 animate-pulse rounded-full bg-hairline" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <Card
              key={idx}
              variant="kpi"
              padding="md"
              className="flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <div className="h-3 w-36 animate-pulse rounded-full bg-hairline" />
                <div className="h-8 w-8 animate-pulse rounded-full bg-surface-container-low" />
              </div>
              <div className="h-9 w-36 animate-pulse rounded-full bg-hairline" />
              <div className="h-3.5 w-48 animate-pulse rounded-full bg-hairline/70" />
              <div className="border-t border-divider-soft pt-3">
                <div className="h-3 w-40 animate-pulse rounded-full bg-hairline/60" />
              </div>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card
            variant="section"
            padding="md"
            className="flex flex-col gap-4 lg:col-span-7"
          >
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <div className="h-5 w-48 animate-pulse rounded-full bg-hairline" />
                <div className="h-3.5 w-60 animate-pulse rounded-full bg-hairline/70" />
              </div>
              <div className="h-6 w-24 animate-pulse rounded-pill bg-surface-container-low" />
            </div>
            <div className="h-2.5 w-full animate-pulse rounded-pill bg-surface-container-low" />
            <div className="space-y-3 pt-1">
              {[0, 1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="flex items-center justify-between gap-4"
                >
                  <div className="h-4 w-36 animate-pulse rounded-full bg-hairline/80" />
                  <div className="h-4 w-20 animate-pulse rounded-full bg-hairline/70" />
                </div>
              ))}
            </div>
          </Card>

          <Card
            variant="section"
            padding="md"
            className="flex flex-col gap-4 lg:col-span-5"
          >
            <div className="space-y-2">
              <div className="h-5 w-36 animate-pulse rounded-full bg-hairline" />
              <div className="h-3.5 w-52 animate-pulse rounded-full bg-hairline/70" />
            </div>
            <div className="space-y-3">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="flex items-center justify-between rounded-panel border border-divider-soft bg-surface-pearl p-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 animate-pulse rounded-full bg-hairline" />
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-24 animate-pulse rounded-full bg-hairline" />
                      <div className="h-3 w-32 animate-pulse rounded-full bg-hairline/70" />
                    </div>
                  </div>
                  <div className="h-7 w-16 animate-pulse rounded-pill bg-hairline" />
                </div>
              ))}
            </div>
          </Card>
        </div>

        <Card variant="section" padding="md" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="h-5 w-48 animate-pulse rounded-full bg-hairline" />
              <div className="h-3.5 w-64 animate-pulse rounded-full bg-hairline/70" />
            </div>
            <div className="h-4 w-32 animate-pulse rounded-full bg-hairline" />
          </div>
          <div className="space-y-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-4">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-10 w-full animate-pulse rounded-full bg-surface-container-low"
              />
            ))}
          </div>
        </Card>
      </div>

      <span className="sr-only">Loading dashboard overview...</span>
    </div>
  );
}
