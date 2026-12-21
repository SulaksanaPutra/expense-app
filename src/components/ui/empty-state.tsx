import * as React from "react";
import { cn } from "@/utils/cn";

export interface EmptyStateProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "title"
> {
  icon?: React.ReactNode;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({
  icon,
  title = "No records found",
  description,
  action,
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
      {icon && (
        <div className="text-outline" aria-hidden="true">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-on-surface">{title}</p>
      {description && (
        <p className="text-body-sm text-outline">{description}</p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
