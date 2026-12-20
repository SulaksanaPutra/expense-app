import * as React from "react";
import { cn } from "@/utils/cn";

export interface TableLoadingProps {
  colSpan: number;
  rows?: number;
  columns?: ReadonlyArray<{
    align?: "left" | "center" | "right";
    widthClass?: string;
  }>;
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
  const effectiveColumns =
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
