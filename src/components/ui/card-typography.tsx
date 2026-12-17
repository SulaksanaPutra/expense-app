import * as React from "react";
import { cn } from "@/utils/cn";

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "font-display text-headline-md font-semibold leading-snug tracking-tight text-on-surface",
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn("text-body-sm leading-relaxed text-outline", className)}
      {...props}
    />
  );
}
