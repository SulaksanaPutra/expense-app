import * as React from "react";
import { cn } from "@/utils/cn";

export interface EmptyStateProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "title"
> {
  title?: string;
  description?: string;
}

export function EmptyState({
  title = "No records found",
  description,
  className,
  ...props
}: EmptyStateProps): React.ReactElement {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-sm flex-col items-center gap-2 text-center",
        className,
      )}
      {...props}
    >
      <p className="text-sm font-semibold text-on-surface">{title}</p>
      {description && (
        <p className="text-body-sm text-outline">{description}</p>
      )}
    </div>
  );
}
