import * as React from "react";
import { cn } from "@/utils/cn";

export { EmptyState, type EmptyStateProps } from "./empty-state";
export { TableBody, TableRow } from "./table-body";
export { TableHead, type TableHeadProps } from "./table-head";
export {
  TableCell,
  TableEmpty,
  TableLoading,
  type TableEmptyProps,
  type TableLoadingProps,
} from "./table-cell";

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  wrapperClassName?: string;
  bordered?: boolean;
}

export function Table({
  wrapperClassName,
  bordered = true,
  className,
  children,
  ...props
}: TableProps) {
  return (
    <div
      className={cn(
        "w-full overflow-x-auto",
        bordered && "rounded-panel border border-hairline",
        wrapperClassName,
      )}
    >
      <table
        className={cn(
          "w-full border-collapse text-left text-sm text-on-surface",
          className,
        )}
        {...props}
      >
        {children}
      </table>
    </div>
  );
}

export function TableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn(
        "border-b border-hairline bg-surface-pearl text-label-sm font-semibold uppercase tracking-wider text-outline",
        className,
      )}
      {...props}
    />
  );
}
