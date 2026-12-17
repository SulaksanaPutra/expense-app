"use client";

import * as React from "react";
import { cn } from "@/utils/cn";
import { AVATAR_SIZE_CLASSES, Avatar } from "./avatar";

export interface AvatarStackMemberProps {
  id: string;
  name: string;
  src?: string | null;
  initials?: string;
}

export interface AvatarStackProps extends React.HTMLAttributes<HTMLDivElement> {
  members: AvatarStackMemberProps[];
  max?: number;
  size?: "sm" | "md" | "lg";
}

export function AvatarStack({
  members,
  max = 3,
  size = "sm",
  className,
  ...props
}: AvatarStackProps) {
  const visible = members.slice(0, max);
  const overflowCount = Math.max(0, members.length - max);
  const memberListLabel =
    props["aria-label"] ??
    `Members: ${members.map((m) => m.name).join(", ")}`;

  return (
    <div
      role="group"
      aria-label={memberListLabel}
      className={cn("inline-flex items-center -space-x-2", className)}
      {...props}
    >
      {visible.map((member) => (
        <Avatar
          key={member.id}
          userId={member.id}
          name={member.name}
          src={member.src}
          initials={member.initials}
          size={size}
          className="ring-2 ring-canvas"
        />
      ))}
      {overflowCount > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-container-low font-semibold text-on-surface-variant ring-2 ring-canvas tabular-nums",
            AVATAR_SIZE_CLASSES[size],
          )}
        >
          +{overflowCount}
        </span>
      )}
    </div>
  );
}
