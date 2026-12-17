"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCell,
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
  onSortChange: (field: string) => void;
  currentPage: number;
  totalPages: number;
  totalCount: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onResetFilters?: () => void;
  className?: string;
}

export function ReportDataTable({
  columns,
  rows,
  entities,
  sortField,
  sortDirection,
  onSortChange,
  currentPage,
  totalPages,
  totalCount,
  pageSize,
  onPageChange,
  loading = false,
  emptyTitle = "No matching report rows",
  emptyDescription = "Try adjusting your inline filters or switching the active group or billing cycle.",
  onResetFilters,
  className,
}: ReportDataTableProps) {
  const entityMap = React.useMemo(
    () => indexReportEntities(entities),
    [entities],
  );
  const colSpan = Math.max(1, columns.length);

  return (
    <Card
      variant="section"
      padding="none"
      data-testid="report-data-table-card"
      className={cn("overflow-hidden", className)}
    >
      <Table
        id="report-data-table"
        aria-label="Report data table"
        bordered={false}
        data-testid="report-data-table"
      >
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => {
              const targetSort = resolveReportSortField(column.key);
              const isSorted =
                targetSort.toLowerCase() === sortField.toLowerCase() ||
                column.key.toLowerCase() === sortField.toLowerCase();
              const dir = isSorted
                ? sortDirection === "ASC"
                  ? "asc"
                  : "desc"
                : null;
              return (
                <TableHead
                  key={column.key}
                  id={`report-table-col-${column.key}`}
                  aria-label={column.label}
                  sortable={column.sortable}
                  sortDirection={dir}
                  onSort={
                    column.sortable ? () => onSortChange(targetSort) : undefined
                  }
                  className={getReportColumnAlignClass(column)}
                >
                  {column.label}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>

        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center">
                <span className="text-body-sm text-outline">
                  Loading report data...
                </span>
              </TableCell>
            </TableRow>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={colSpan} className="px-4 py-10 text-center">
                <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                  <p className="text-body-md font-semibold text-on-surface">
                    {emptyTitle}
                  </p>
                  {emptyDescription ? (
                    <p className="text-body-sm text-outline">
                      {emptyDescription}
                    </p>
                  ) : null}
                  {onResetFilters ? (
                    <div className="pt-2">
                      <Button
                        id="report-table-empty-reset-btn"
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-label="Reset Filters"
                        onClick={onResetFilters}
                      >
                        Reset Filters
                      </Button>
                    </div>
                  ) : null}
                </div>
              </td>
            </tr>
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
        <div className="border-t border-divider-soft px-4 pb-4">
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
