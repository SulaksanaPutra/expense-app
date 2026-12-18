import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/utils/cn";

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  sortable?: boolean;
  sortDirection?: "asc" | "desc" | null;
  onSort?: () => void;
}

export function TableHead({
  sortable = false,
  sortDirection = null,
  onSort,
  className,
  children,
  ...props
}: TableHeadProps) {
  const sortButtonId = React.useId();
  const ariaSort = sortable
    ? sortDirection === "asc"
      ? "ascending"
      : sortDirection === "desc"
        ? "descending"
        : "none"
    : undefined;

  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={cn("px-4 py-3 font-semibold whitespace-nowrap", className)}
      {...props}
    >
      {sortable && onSort ? (
        <button
          id={props.id ? `${props.id}-sort` : sortButtonId}
          type="button"
          aria-label={typeof children === "string" ? children : "Sort column"}
          onClick={onSort}
          className="inline-flex items-center gap-1.5 uppercase tracking-wider text-inherit hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
        >
          <span>{children}</span>
          {sortDirection === "asc" ? (
            <ArrowUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          ) : sortDirection === "desc" ? (
            <ArrowDown
              className="h-3.5 w-3.5 text-primary"
              aria-hidden="true"
            />
          ) : (
            <ArrowUpDown
              className="h-3.5 w-3.5 opacity-60"
              aria-hidden="true"
            />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}
