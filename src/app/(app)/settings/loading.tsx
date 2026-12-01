import { Card } from "@/components/ui";

export default function SettingsLoading() {
  return (
    <div
      id="settings-loading"
      data-testid="settings-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading settings"
      className="flex flex-col gap-6 pb-12"
    >
      {/* Mobile skeleton (< lg) */}
      <div className="flex flex-col gap-4 lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-6 w-28 max-w-full animate-pulse rounded-full bg-hairline" />
            <div className="h-3.5 w-40 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="h-8 w-20 shrink-0 animate-pulse rounded-full bg-hairline" />
        </div>

        <div className="rounded-card border border-hairline bg-surface-container-lowest p-3">
          <div className="flex items-center gap-3 rounded-panel border border-divider-soft bg-surface-pearl p-3">
            <div className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-hairline" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="h-4 w-32 max-w-full animate-pulse rounded-full bg-hairline sm:w-48" />
              <div className="h-3 w-36 max-w-full animate-pulse rounded-full bg-hairline/70 sm:w-48" />
            </div>
          </div>
        </div>

        {[0, 1, 2].map((group) => (
          <div
            key={group}
            className="flex flex-col gap-2 rounded-card border border-hairline bg-surface-container-lowest p-3"
          >
            <div className="px-1 py-0.5">
              <div className="h-3 w-28 max-w-full animate-pulse rounded-full bg-hairline" />
            </div>
            {[0, 1].map((row) => (
              <div
                key={row}
                className="flex items-center justify-between gap-3 rounded-panel border border-divider-soft bg-surface-pearl px-3 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-3.5 w-32 max-w-full animate-pulse rounded-full bg-hairline sm:w-48" />
                  <div className="h-3 w-36 max-w-full animate-pulse rounded-full bg-hairline/70 sm:w-48" />
                </div>
                <div className="h-6 w-12 shrink-0 animate-pulse rounded-full bg-surface-container-low" />
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Desktop skeleton (>= lg) */}
      <div className="hidden lg:flex lg:flex-col lg:gap-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2">
            <div className="h-8 w-36 animate-pulse rounded-full bg-hairline" />
            <div className="h-4 w-96 max-w-full animate-pulse rounded-full bg-hairline/70" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-36 animate-pulse rounded-full bg-hairline" />
            <div className="h-10 w-32 animate-pulse rounded-full bg-hairline" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-7">
            <Card
              variant="section"
              padding="md"
              className="flex flex-col gap-5 rounded-card border border-hairline bg-surface-container-lowest"
            >
              <div className="h-5 w-40 animate-pulse rounded-full bg-hairline" />
              <div className="flex items-center justify-between rounded-panel border border-divider-soft bg-surface-pearl p-4">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 animate-pulse rounded-full bg-hairline" />
                  <div className="space-y-2">
                    <div className="h-4 w-32 animate-pulse rounded-full bg-hairline" />
                    <div className="h-3.5 w-48 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                </div>
                <div className="h-9 w-28 animate-pulse rounded-full bg-hairline" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {[0, 1, 2, 3].map((field) => (
                  <div key={field} className="space-y-2">
                    <div className="h-3 w-24 animate-pulse rounded-full bg-hairline" />
                    <div className="h-11 w-full animate-pulse rounded-full border border-divider-soft bg-surface-pearl" />
                  </div>
                ))}
              </div>
            </Card>

            <Card
              variant="section"
              padding="md"
              className="flex flex-col gap-4 rounded-card border border-hairline bg-surface-container-lowest"
            >
              <div className="h-5 w-56 animate-pulse rounded-full bg-hairline" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="h-11 w-full animate-pulse rounded-full border border-divider-soft bg-surface-pearl" />
                <div className="h-11 w-full animate-pulse rounded-full border border-divider-soft bg-surface-pearl" />
              </div>
              <div className="h-14 w-full animate-pulse rounded-panel border border-divider-soft bg-surface-pearl" />
            </Card>
          </div>

          <div className="flex flex-col gap-6 lg:col-span-5">
            <Card
              variant="section"
              padding="md"
              className="flex flex-col gap-4 rounded-card border border-hairline bg-surface-container-lowest"
            >
              <div className="flex items-center justify-between">
                <div className="h-5 w-40 animate-pulse rounded-full bg-hairline" />
                <div className="h-8 w-28 animate-pulse rounded-full bg-hairline" />
              </div>
              {[0, 1].map((item) => (
                <div
                  key={item}
                  className="h-16 w-full animate-pulse rounded-panel border border-divider-soft bg-surface-pearl"
                />
              ))}
            </Card>

            <Card
              variant="section"
              padding="md"
              className="flex flex-col gap-4 rounded-card border border-hairline bg-surface-container-lowest"
            >
              <div className="h-5 w-32 animate-pulse rounded-full bg-hairline" />
              {[0, 1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="flex items-center justify-between gap-4 rounded-panel border border-divider-soft bg-surface-pearl px-3 py-2.5"
                >
                  <div className="space-y-1.5">
                    <div className="h-4 w-36 animate-pulse rounded-full bg-hairline" />
                    <div className="h-3 w-52 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                  <div className="h-6 w-11 animate-pulse rounded-full bg-hairline" />
                </div>
              ))}
            </Card>
          </div>
        </div>
      </div>

      <span className="sr-only">Loading settings...</span>
    </div>
  );
}
