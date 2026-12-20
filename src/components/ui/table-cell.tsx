import * as React from "react";
import { cn } from "@/utils/cn";

export { TableLoading } from "@/components/ui/table-loading";
export type { TableLoadingProps } from "@/components/ui/table-loading";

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
