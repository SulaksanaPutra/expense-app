"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/utils/cn";

export interface PaginationProps {
  id?: string;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems?: number;
  pageSize?: number;
  itemLabel?: string;
  className?: string;
}

function getPageNumbers(
  current: number,
  total: number,
): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages: Array<number | "ellipsis"> = [1];

  if (current > 3) {
    pages.push("ellipsis");
  }

  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }

  if (current < total - 2) {
    pages.push("ellipsis");
  }

  pages.push(total);
  return pages;
}

export function Pagination({
  id,
  currentPage,
  totalPages,
  onPageChange,
  totalItems,
  pageSize,
  itemLabel = "items",
  className,
}: PaginationProps) {
  const generatedId = React.useId();
  const baseId = id ?? generatedId;
  const safeTotalPages = Math.max(1, totalPages);
  const safeCurrent = Math.min(Math.max(1, currentPage), safeTotalPages);
  const pages = getPageNumbers(safeCurrent, safeTotalPages);

  const showSummary =
    typeof totalItems === "number" &&
    typeof pageSize === "number" &&
    pageSize > 0;
  const startItem =
    totalItems === 0 ? 0 : (safeCurrent - 1) * (pageSize ?? 1) + 1;
  const endItem = Math.min(safeCurrent * (pageSize ?? 1), totalItems ?? 0);

  return (
    <div
      id={baseId}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 pt-4",
        className,
      )}
    >
      {showSummary ? (
        <p className="text-body-sm text-outline tabular-nums">
          Showing{" "}
          <span className="font-medium text-on-surface">{startItem}</span> to{" "}
          <span className="font-medium text-on-surface">{endItem}</span> of{" "}
          <span className="font-medium text-on-surface">{totalItems}</span>{" "}
          {itemLabel}
        </p>
      ) : (
        <span />
      )}

      <nav aria-label="Pagination" className="flex items-center gap-1.5">
        <button
          id={`${baseId}-prev`}
          type="button"
          aria-label="Previous"
          disabled={safeCurrent <= 1}
          onClick={() => onPageChange(safeCurrent - 1)}
          className={cn(
            "inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-hairline bg-canvas text-outline motion-transition-interactive",
            "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
            safeCurrent <= 1
              ? "opacity-45 cursor-not-allowed"
              : "hover:bg-surface-container-low hover:text-on-surface active:-translate-x-0.5 cursor-pointer",
          )}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-1">
          {pages.map((page, index) => {
            if (page === "ellipsis") {
              return (
                <span
                  key={`ellipsis-${index}`}
                  aria-hidden="true"
                  className="px-1.5 text-body-sm text-outline"
                >
                  ...
                </span>
              );
            }

            const isCurrent = page === safeCurrent;
            return (
              <button
                key={page}
                id={`${baseId}-page-${page}`}
                type="button"
                aria-current={isCurrent ? "page" : undefined}
                aria-label={`Page ${page}`}
                onClick={() => onPageChange(page)}
                className={cn(
                  "inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-body-sm font-medium tabular-nums motion-transition-interactive motion-press-pill cursor-pointer",
                  "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
                  isCurrent
                    ? "bg-primary text-on-primary motion-pill-pop"
                    : "border border-hairline bg-canvas text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
                )}
              >
                {page}
              </button>
            );
          })}
        </div>

        <button
          id={`${baseId}-next`}
          type="button"
          aria-label="Next"
          disabled={safeCurrent >= safeTotalPages}
          onClick={() => onPageChange(safeCurrent + 1)}
          className={cn(
            "inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-hairline bg-canvas text-outline motion-transition-interactive",
            "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
            safeCurrent >= safeTotalPages
              ? "opacity-45 cursor-not-allowed"
              : "hover:bg-surface-container-low hover:text-on-surface active:translate-x-0.5 cursor-pointer",
          )}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
