import { Card } from "@/components/ui/Card";

export default function SplitGroupsLoading() {
  return (
    <div
      id="split-groups-loading"
      data-testid="split-groups-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading split groups"
      className="flex flex-col gap-8 pb-12"
    >
      {/* Mobile skeleton (< lg) */}
      <div className="flex flex-col gap-4 lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-6 w-32 max-w-full animate-pulse rounded-full bg-hairline" />
            <div className="h-3.5 w-44 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="h-9 w-24 shrink-0 animate-pulse rounded-full bg-hairline" />
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-full bg-surface-container-low p-1">
          <div className="h-8 animate-pulse rounded-full bg-surface-container-lowest" />
          <div className="h-8 animate-pulse rounded-full bg-transparent" />
        </div>

        <div className="flex flex-col gap-2.5 rounded-card border border-hairline bg-surface-container-lowest p-3">
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="flex min-h-20 items-center justify-between gap-3 rounded-panel border border-divider-soft bg-surface-pearl p-3.5"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="h-4 w-32 max-w-full animate-pulse rounded-full bg-hairline" />
                  <div className="h-4 w-14 shrink-0 animate-pulse rounded-full bg-surface-container-low" />
                </div>
                <div className="h-3 w-40 max-w-full animate-pulse rounded-full bg-hairline/70" />
              </div>
              <div className="shrink-0 space-y-1.5 text-right">
                <div className="ml-auto h-4 w-16 animate-pulse rounded-full bg-hairline" />
                <div className="ml-auto h-3 w-12 animate-pulse rounded-full bg-hairline/70" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Desktop skeleton (>= lg) */}
      <div className="hidden lg:flex lg:flex-col lg:gap-8">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="flex flex-col gap-2">
            <div className="h-3 w-40 animate-pulse rounded-full bg-hairline" />
            <div className="h-8 w-52 animate-pulse rounded-full bg-hairline" />
            <div className="h-4 w-80 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-32 animate-pulse rounded-full bg-hairline" />
            <div className="h-10 w-40 animate-pulse rounded-full bg-hairline" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <Card
              key={idx}
              variant="section"
              padding="md"
              className="h-72 rounded-card border border-hairline bg-surface-container-lowest"
            >
              <div className="flex h-full flex-col justify-between">
                <div className="space-y-3">
                  <div className="h-5 w-32 animate-pulse rounded-full bg-hairline" />
                  <div className="h-6 w-48 animate-pulse rounded-full bg-hairline" />
                  <div className="h-4 w-56 animate-pulse rounded-full bg-hairline/70" />
                </div>
                <div className="h-24 w-full animate-pulse rounded-panel border border-divider-soft bg-surface-pearl" />
                <div className="h-9 w-full animate-pulse rounded-full bg-hairline" />
              </div>
            </Card>
          ))}
        </div>
      </div>

      <span className="sr-only">Loading split groups...</span>
    </div>
  );
}
