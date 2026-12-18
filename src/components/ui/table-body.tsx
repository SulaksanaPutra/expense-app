import * as React from "react";
import { cn } from "@/utils/cn";

export function TableBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody
      className={cn("divide-y divide-divider-soft bg-canvas", className)}
      {...props}
    />
  );
}

export function TableRow({
  className,
  onClick,
  onKeyDown,
  tabIndex,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement>) {
  const isClickable = Boolean(onClick);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    onKeyDown?.(e);
    if (
      isClickable &&
      !e.defaultPrevented &&
      e.target === e.currentTarget &&
      (e.key === "Enter" || e.key === " ")
    ) {
      e.preventDefault();
      onClick?.(e as unknown as React.MouseEvent<HTMLTableRowElement>);
    }
  };

  return (
    <tr
      onClick={onClick}
      onKeyDown={isClickable || onKeyDown ? handleKeyDown : undefined}
      tabIndex={tabIndex ?? (isClickable ? 0 : undefined)}
      className={cn(
        "transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-pearl/70",
        isClickable &&
          "cursor-pointer focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:-outline-offset-2",
        className,
      )}
      {...props}
    />
  );
}
