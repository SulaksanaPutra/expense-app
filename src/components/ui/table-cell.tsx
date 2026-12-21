import * as React from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/utils/cn";

export { TableLoading } from "@/components/ui/table-loading";
export type { TableLoadingProps } from "@/components/ui/table-loading";

export function TableCell({
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>): React.ReactElement {
  return (
    <td className={cn("px-4 py-3.5 align-middle", className)} {...props} />
  );
}

export interface TableEmptyProps extends Omit<
  React.HTMLAttributes<HTMLTableRowElement>,
  "title"
> {
  colSpan: number;
  icon?: React.ReactNode;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}

export function TableEmpty({
  colSpan,
  icon,
  title = "No records found",
  description,
  action,
  "aria-label": ariaLabel,
  ...props
}: TableEmptyProps): React.ReactElement {
  return (
    <tr aria-label={ariaLabel ?? title} {...props}>
      <td colSpan={colSpan} className="px-4 py-10 text-center">
        <EmptyState
          icon={icon}
          title={title}
          description={description}
          action={action}
        />
      </td>
    </tr>
  );
}
