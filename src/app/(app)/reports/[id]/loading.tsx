import { Card } from "@/components/ui/card";

export default function ReportViewerLoading() {
  return (
    <div
      id="report-viewer-loading"
      data-testid="report-viewer-loading"
      role="status"
      aria-busy="true"
      aria-label="Loading report"
      className="flex flex-col gap-6 pb-12"
    >
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-8 w-64 max-w-full animate-pulse rounded-full bg-hairline" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded-full bg-hairline/70" />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
          <div className="h-10 w-32 animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-10 w-32 animate-pulse rounded-pill bg-surface-container-low" />
          <div className="h-10 w-10 animate-pulse rounded-full bg-surface-container-low" />
        </div>
      </div>

      <Card
        variant="section"
        padding="sm"
        className="flex flex-wrap items-center gap-2.5"
      >
        <div className="h-9 w-32 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-9 w-28 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-9 w-24 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-9 w-32 animate-pulse rounded-pill bg-surface-container-low" />
        <div className="h-9 min-w-44 flex-1 animate-pulse rounded-pill bg-surface-container-low" />
      </Card>

      <Card variant="section" padding="none" className="overflow-hidden">
        <div className="border-b border-hairline bg-surface-pearl px-4 py-3.5">
          <div className="grid grid-cols-5 gap-4">
            <div className="h-3.5 w-20 animate-pulse rounded-full bg-hairline/70" />
            <div className="h-3.5 w-16 animate-pulse rounded-full bg-hairline/70" />
            <div className="ml-auto h-3.5 w-20 animate-pulse rounded-full bg-hairline/70" />
            <div className="ml-auto h-3.5 w-24 animate-pulse rounded-full bg-hairline/70" />
            <div className="ml-auto h-3.5 w-20 animate-pulse rounded-full bg-hairline/70" />
          </div>
        </div>
        <div className="divide-y divide-divider-soft px-4">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div
              key={row}
              className="grid grid-cols-5 items-center gap-4 py-4"
            >
              <div className="h-4 w-32 max-w-full animate-pulse rounded-full bg-hairline" />
              <div className="h-4 w-12 animate-pulse rounded-full bg-hairline/70" />
              <div className="ml-auto h-4 w-20 animate-pulse rounded-full bg-hairline" />
              <div className="ml-auto h-4 w-10 animate-pulse rounded-full bg-hairline/70" />
              <div className="ml-auto h-6 w-20 animate-pulse rounded-pill bg-surface-container-low" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
