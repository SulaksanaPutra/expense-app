import * as React from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/cn";

export interface InfoNoteProps {
  children: React.ReactNode;
  tone?: "info" | "neutral";
  className?: string;
}

const TONE_CLASSES: Record<
  NonNullable<InfoNoteProps["tone"]>,
  { container: string; icon: string }
> = {
  info: {
    container: "border-[#d0e5fc] bg-[#f0f7ff]/75 text-[#1d1d1f]",
    icon: "text-[#0066cc]",
  },
  neutral: {
    container: "border-hairline bg-surface-pearl text-on-surface-variant",
    icon: "text-outline",
  },
};

export function InfoNote({
  children,
  tone = "info",
  className,
}: InfoNoteProps) {
  const styles = TONE_CLASSES[tone];

  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-2.5 rounded-panel border px-3.5 py-2.5 text-[12.5px] leading-[1.45]",
        styles.container,
        className,
      )}
    >
      <Info
        className={cn("mt-0.5 h-[15px] w-[15px] shrink-0", styles.icon)}
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
