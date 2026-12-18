import { Card } from "@/components/ui/card";

export default function ExpensesLoading() {
  return (
    <div
      id="expenses-loading"
      data-testid="expenses-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading expenses ledger"
      className="flex flex-col gap-6 pb-12"
    >
      <div className="flex flex-col gap-3.5 lg:hidden">
        <div className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface-container-lowest px-4 py-3">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3 w-28 max-w-full animate-pulse rounded-full bg-hairline" />
            <div className="h-5 w-36 max-w-full animate-pulse rounded-full bg-hairline" />
          </div>
          <div className="h-8 w-20 shrink-0 animate-pulse rounded-pill bg-surface-container-low" />
        </div>

        <div className="flex gap-1.5 overflow-hidden pb-0.5">
          {[0, 1, 2, 3].map((chip) => (
            <div
              key={chip}
              className="h-8 w-20 shrink-0 animate-pulse rounded-pill border border-hairline bg-surface-container-lowest"
            />
          ))}
        </div>

        <div className="divide-y divide-divider-soft overflow-hidden rounded-card border border-hairline bg-surface-container-lowest">
          {[0, 1, 2, 3].map((card) => (
            <div key={card} className="flex flex-col gap-2.5 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-hairline" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="h-3.5 w-32 max-w-full animate-pulse rounded-full bg-hairline" />
                    <div className="h-3 w-24 max-w-full animate-pulse rounded-full bg-hairline/70" />
                  </div>
                </div>
                <div className="shrink-0 space-y-1.5 text-right">
                  <div className="ml-auto h-3.5 w-14 animate-pulse rounded-full bg-hairline" />
                  <div className="ml-auto h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <div className="h-5 w-16 animate-pulse rounded-pill bg-surface-container-low" />
                  <div className="h-5 w-14 animate-pulse rounded-pill bg-surface-container-low" />
                </div>
                <div className="h-4 w-12 animate-pulse rounded-full bg-hairline/70" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="hidden lg:flex lg:flex-col lg:gap-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2">
            <div className="h-8 w-52 animate-pulse rounded-full bg-hairline" />
            <div className="h-4 w-72 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="h-9 w-28 animate-pulse rounded-pill bg-hairline" />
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
            </Card>
          ))}
        </div>

        <Card
          variant="section"
          padding="sm"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            {[0, 1, 2, 3, 4].map((chip) => (
              <div
                key={chip}
                className="h-8 w-20 animate-pulse rounded-pill bg-surface-container-low"
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[0, 1, 2].map((sel) => (
              <div
                key={sel}
                className="h-9 w-36 animate-pulse rounded-pill bg-surface-container-low"
              />
            ))}
          </div>
        </Card>

        <Card variant="section" padding="none" className="overflow-hidden">
          <div className="border-b border-hairline bg-surface-pearl px-4 py-3">
            <div className="h-3.5 w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="divide-y divide-divider-soft p-4">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div
                key={row}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="h-4 w-24 animate-pulse rounded-full bg-hairline/70" />
                <div className="h-4 w-44 animate-pulse rounded-full bg-hairline" />
                <div className="h-6 w-24 animate-pulse rounded-pill bg-surface-container-low" />
                <div className="h-4 w-20 animate-pulse rounded-full bg-hairline/70" />
                <div className="h-6 w-16 animate-pulse rounded-pill bg-surface-container-low" />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <span className="sr-only">Loading expenses ledger...</span>
    </div>
  );
}
