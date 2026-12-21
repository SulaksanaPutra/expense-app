"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableLoading,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { cn } from "@/utils/cn";
import {
  getReportColumnAlignClass,
  indexReportEntities,
  resolveReportSortField,
} from "@/app/(app)/reports/utils/report-viewer-helpers";
import { ReportCellRenderer } from "@/app/(app)/reports/components/report-cell-renderer";

export interface ReportDataTableProps {
  columns: ReportExecutionDataResource["columns"];
  rows: ReportExecutionDataResource["rows"];
  entities: ReportExecutionDataResource["entities"];
  sortField: string;
  sortDirection: "ASC" | "DESC";
  onSortChange?: (field: string) => void;
  onReorderColumns?: (nextColumnOrder: string[]) => void;
  allowedSortFields?: readonly string[];
  currentPage: number;
  totalPages: number;
  totalCount: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  loading?: boolean;
  hasActiveFilters?: boolean;
  hasError?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onResetFilters?: () => void;
  scrollable?: boolean;
  className?: string;
}

export function ReportDataTable({
  columns,
  rows,
  entities,
  sortField,
  sortDirection,
  onSortChange,
  onReorderColumns,
  allowedSortFields,
  currentPage,
  totalPages,
  totalCount,
  pageSize,
  onPageChange,
  loading = false,
  hasActiveFilters,
  hasError = false,
  emptyTitle,
  emptyDescription,
  onResetFilters,
  scrollable = false,
  className,
}: ReportDataTableProps): React.JSX.Element | null {
  const entityMap = React.useMemo(
    () => indexReportEntities(entities),
    [entities],
  );
  const colSpan = Math.max(1, columns.length);
  const draggedColKeyRef = React.useRef<string | null>(null);
  const [dragOverColKey, setDragOverColKey] = React.useState<string | null>(
    null,
  );
  const effectiveHasActiveFilters = hasActiveFilters ?? Boolean(onResetFilters);

  const resolvedEmptyTitle =
    emptyTitle ??
    (effectiveHasActiveFilters ? "No matching report rows" : "No report rows");
  const resolvedEmptyDescription =
    emptyDescription ??
    (effectiveHasActiveFilters
      ? "Try adjusting your inline filters or clearing them to see more results."
      : "No data matches this report in the active group or billing cycle.");

  if (hasError && !loading && rows.length === 0) {
    return null;
  }

  return (
    <Card
      variant="section"
      padding="none"
      data-testid="report-data-table-card"
      className={cn(
        "overflow-hidden",
        scrollable && "flex min-h-0 flex-1 flex-col",
        className,
      )}
    >
      <Table
        id="report-data-table"
        aria-label="Report data table"
        bordered={false}
        data-testid="report-data-table"
        wrapperClassName={
          scrollable
            ? "min-h-0 flex-1 overflow-y-auto overscroll-contain"
            : undefined
        }
      >
        {columns.length > 0 && (
          <TableHeader className={scrollable ? "sticky top-0 z-10" : undefined}>
            <TableRow className="hover:bg-transparent">
              {columns.map((column) => {
                const targetSort = resolveReportSortField(column.key);
                const inspectLabel = column.label;
                const isSortable =
                  column.sortable &&
                  (!allowedSortFields || allowedSortFields.includes(targetSort));
                const isSorted =
                  isSortable &&
                  (targetSort.toLowerCase() === sortField.toLowerCase() ||
                    column.key.toLowerCase() === sortField.toLowerCase());
                const dir = isSorted
                  ? sortDirection === "ASC"
                    ? "asc"
                    : "desc"
                  : null;
                return (
                  <TableHead
                    key={column.key}
                    id={`report-table-col-${column.key}`}
                    data-report-inspect="report-table-columns-sort"
                    data-report-inspect-key={targetSort}
                    data-report-inspect-label={`Column: ${inspectLabel}`}
                    aria-label={column.label}
                    sortable={isSortable}
                    sortDirection={dir}
                    onSort={
                      isSortable && onSortChange
                        ? () => onSortChange(targetSort)
                        : undefined
                    }
                    draggable={Boolean(onReorderColumns)}
                    onDragStart={
                      onReorderColumns
                        ? (e) => {
                            draggedColKeyRef.current = column.key;
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", column.key);
                          }
                        : undefined
                    }
                    onDragOver={
                      onReorderColumns
                        ? (e) => {
                            if (
                              !draggedColKeyRef.current ||
                              draggedColKeyRef.current === column.key
                            ) {
                              return;
                            }
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverColKey !== column.key) {
                              setDragOverColKey(column.key);
                            }
                          }
                        : undefined
                    }
                    onDragLeave={
                      onReorderColumns
                        ? () => {
                            if (dragOverColKey === column.key) {
                              setDragOverColKey(null);
                            }
                          }
                        : undefined
                    }
                    onDrop={
                      onReorderColumns
                        ? (e) => {
                            e.preventDefault();
                            const sourceKey =
                              draggedColKeyRef.current ??
                              e.dataTransfer.getData("text/plain");
                            draggedColKeyRef.current = null;
                            setDragOverColKey(null);
                            if (!sourceKey || sourceKey === column.key) return;
                            const keys = columns.map((c) => c.key);
                            const fromIdx = keys.indexOf(sourceKey);
                            const toIdx = keys.indexOf(column.key);
                            if (fromIdx === -1 || toIdx === -1) return;
                            const next = [...keys];
                            next.splice(fromIdx, 1);
                            next.splice(toIdx, 0, sourceKey);
                            onReorderColumns(next);
                          }
                        : undefined
                    }
                    onDragEnd={
                      onReorderColumns
                        ? () => {
                            draggedColKeyRef.current = null;
                            setDragOverColKey(null);
                          }
                        : undefined
                    }
                    className={cn(
                      getReportColumnAlignClass(column),
                      onReorderColumns && "cursor-grab active:cursor-grabbing",
                      dragOverColKey === column.key && "bg-surface-container-low",
                    )}
                  >
                    {column.label}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
        )}

        <TableBody>
          {loading ? (
            <TableLoading
              colSpan={colSpan}
              rows={5}
              label="Loading report data..."
              data-testid="report-data-table-loading"
              columns={columns.map((column, colIdx) => ({
                align:
                  getReportColumnAlignClass(column) === "text-right"
                    ? "right"
                    : "left",
                widthClass: colIdx === 0 ? "w-32 max-w-full" : "w-16",
              }))}
            />
          ) : rows.length === 0 ? (
            <TableEmpty
              id="report-data-table-empty"
              aria-label={resolvedEmptyTitle}
              colSpan={colSpan}
              title={resolvedEmptyTitle}
              description={resolvedEmptyDescription}
              action={
                onResetFilters && effectiveHasActiveFilters ? (
                  <Button
                    id="report-table-empty-reset-btn"
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label="Clear all filters"
                    onClick={onResetFilters}
                  >
                    Clear all filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            rows.map((row) => (
              <TableRow key={row.rowKey}>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    className={cn(
                      "whitespace-nowrap",
                      getReportColumnAlignClass(column),
                    )}
                  >
                    <ReportCellRenderer
                      column={column}
                      row={row}
                      entityMap={entityMap}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {(totalCount > 0 || totalPages > 1) && (
        <div className="shrink-0 border-t border-divider-soft px-4 pb-4">
          <Pagination
            id="report-data-table-pagination"
            currentPage={currentPage}
            totalPages={Math.max(1, totalPages)}
            totalItems={totalCount}
            pageSize={pageSize}
            itemLabel="rows"
            onPageChange={onPageChange}
          />
        </div>
      )}
    </Card>
  );
}
