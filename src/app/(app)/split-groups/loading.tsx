import { Card } from "@/components/ui/card";

export default function SplitGroupsLoading() {
  return (
    <div
      id="split-groups-loading"
      data-testid="split-groups-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading split groups"
      className="flex flex-col gap-6 pb-12"
    >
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

      <div className="hidden lg:flex lg:flex-col lg:gap-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex flex-col gap-2">
            <div className="h-7 w-44 animate-pulse rounded-full bg-hairline" />
            <div className="h-4 w-80 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-48 animate-pulse rounded-full bg-hairline" />
            <div className="h-10 w-36 animate-pulse rounded-full bg-hairline" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <Card
              key={idx}
              variant="section"
              padding="md"
              className="flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-5 w-20 animate-pulse rounded-full bg-surface-container-low" />
                  <div className="h-6 w-6 animate-pulse rounded-full bg-hairline/70" />
                </div>
                <div className="h-5 w-36 animate-pulse rounded-full bg-hairline" />
                <div className="h-3.5 w-28 animate-pulse rounded-full bg-hairline/70" />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-divider-soft pt-3">
                <div className="space-y-1.5">
                  <div className="h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                  <div className="h-4 w-20 animate-pulse rounded-full bg-hairline" />
                </div>
                <div className="space-y-1.5 text-right">
                  <div className="ml-auto h-3 w-14 animate-pulse rounded-full bg-hairline/70" />
                  <div className="ml-auto h-4 w-16 animate-pulse rounded-full bg-hairline" />
                </div>
              </div>
            </Card>
          ))}
        </div>

        <section
          aria-label="Loading selected group details"
          className="flex flex-col gap-6 pt-2"
        >
          <Card
            variant="section"
            padding="sm"
            className="flex flex-col justify-between gap-2 lg:flex-row lg:items-center"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-1">
              <div className="h-5 w-44 animate-pulse rounded-full bg-hairline" />
              <div className="h-4 w-px shrink-0 bg-outline-variant/40" />
              <div className="h-3.5 w-48 animate-pulse rounded-full bg-hairline/70" />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="h-8 w-64 animate-pulse rounded-full bg-surface-container-low" />
              <div className="h-8 w-24 animate-pulse rounded-full bg-hairline/70" />
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((memberIdx) => (
              <Card
                key={memberIdx}
                variant="section"
                padding="md"
                className="flex flex-col justify-between gap-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-hairline" />
                    <div className="space-y-1.5">
                      <div className="h-4 w-28 animate-pulse rounded-full bg-hairline" />
                      <div className="h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                    </div>
                  </div>
                  <div className="h-5 w-20 animate-pulse rounded-full bg-surface-container-low" />
                </div>

                <div className="space-y-2 border-y border-divider-soft py-3">
                  <div className="flex items-center justify-between">
                    <div className="h-3.5 w-10 animate-pulse rounded-full bg-hairline/70" />
                    <div className="h-3.5 w-16 animate-pulse rounded-full bg-hairline" />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="h-3.5 w-12 animate-pulse rounded-full bg-hairline/70" />
                    <div className="h-3.5 w-16 animate-pulse rounded-full bg-hairline" />
                  </div>
                </div>

                <div className="flex items-end justify-between gap-2">
                  <div className="space-y-1.5">
                    <div className="h-3 w-20 animate-pulse rounded-full bg-hairline/70" />
                    <div className="h-5 w-24 animate-pulse rounded-full bg-hairline" />
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-7 w-16 animate-pulse rounded-full bg-hairline/70" />
                    <div className="h-7 w-16 animate-pulse rounded-full bg-surface-container-low" />
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <Card variant="section" padding="md" className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1.5">
                <div className="h-5 w-36 animate-pulse rounded-full bg-hairline" />
                <div className="h-3.5 w-64 animate-pulse rounded-full bg-hairline/70" />
              </div>
              <div className="h-3.5 w-36 animate-pulse rounded-full bg-hairline/70" />
            </div>

            <div className="divide-y divide-divider-soft">
              {[0, 1].map((rowIdx) => (
                <div
                  key={rowIdx}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-hairline" />
                    <div className="h-4 w-44 animate-pulse rounded-full bg-hairline" />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="h-4 w-16 animate-pulse rounded-full bg-hairline" />
                    <div className="h-8 w-20 animate-pulse rounded-full bg-hairline/70" />
                    <div className="h-8 w-28 animate-pulse rounded-full bg-hairline" />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </section>
      </div>

      <span className="sr-only">Loading split groups...</span>
    </div>
  );
}
