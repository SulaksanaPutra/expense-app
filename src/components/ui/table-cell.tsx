import * as React from "react";
import { cn } from "@/utils/cn";

export function TableCell({
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn("px-4 py-3.5 align-middle", className)} {...props} />
  );
}

export interface TableEmptyProps extends Omit<
  React.HTMLAttributes<HTMLTableRowElement>,
  "title"
> {
  colSpan: number;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}

export function TableEmpty({
  colSpan,
  title = "No records found",
  description,
  action,
  ...props
}: TableEmptyProps) {
  return (
    <tr {...props}>
      <td colSpan={colSpan} className="px-4 py-10 text-center">
        <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
          <p className="text-sm font-semibold text-on-surface">{title}</p>
          {description && (
            <p className="text-body-sm text-outline">{description}</p>
          )}
          {action && <div className="mt-2">{action}</div>}
        </div>
      </td>
    </tr>
  );
}

export interface TableLoadingColumn {
  align?: "left" | "center" | "right";
  widthClass?: string;
}

export interface TableLoadingProps {
  colSpan: number;
  rows?: number;
  columns?: ReadonlyArray<TableLoadingColumn>;
  label?: string;
  "data-testid"?: string;
}

export function TableLoading({
  colSpan,
  rows = 5,
  columns,
  label = "Loading table data...",
  "data-testid": dataTestId,
}: TableLoadingProps) {
  const effectiveColumns: ReadonlyArray<TableLoadingColumn> =
    columns && columns.length > 0
      ? columns
      : Array.from({ length: Math.max(1, colSpan) }, (_, idx) => ({
          align: "left" as const,
          widthClass: idx === 0 ? "w-32 max-w-full" : "w-16",
        }));

  return (
    <>
      {Array.from({ length: rows }, (_, rowIdx) => (
        <tr
          key={`table-loading-row-${rowIdx}`}
          data-testid={rowIdx === 0 ? dataTestId : undefined}
          aria-busy="true"
          aria-hidden={rowIdx > 0 ? true : undefined}
        >
          {effectiveColumns.map((col, colIdx) => (
            <td
              key={`table-loading-cell-${rowIdx}-${colIdx}`}
              className={cn(
                "px-4 py-3.5 align-middle",
                col.align === "right" && "text-right",
                col.align === "center" && "text-center",
              )}
            >
              {rowIdx === 0 && colIdx === 0 && (
                <span className="sr-only">{label}</span>
              )}
              <div
                className={cn(
                  "h-4 animate-pulse rounded-full bg-hairline/80",
                  col.widthClass ?? (colIdx === 0 ? "w-32 max-w-full" : "w-16"),
                  col.align === "right" && "ml-auto",
                  col.align === "center" && "mx-auto",
                )}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
