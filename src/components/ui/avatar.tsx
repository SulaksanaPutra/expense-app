"use client";

import * as React from "react";
import { cn } from "@/utils/cn";

export {
  AvatarStack,
  type AvatarStackMemberProps,
  type AvatarStackProps,
} from "./avatar-stack";

export interface CurrentUserAvatarProps {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
}

const CurrentUserAvatarContext =
  React.createContext<CurrentUserAvatarProps | null>(null);

export function CurrentUserAvatarProvider({
  user,
  children,
}: {
  user: CurrentUserAvatarProps | null;
  children: React.ReactNode;
}) {
  return (
    <CurrentUserAvatarContext.Provider value={user}>
      {children}
    </CurrentUserAvatarContext.Provider>
  );
}

function matchesCurrentUser(
  currentUser: CurrentUserAvatarProps | null,
  name: string,
  userId?: string,
): boolean {
  if (!currentUser) return false;
  if (userId && currentUser.id && userId === currentUser.id) return true;
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  if (currentUser.name && normalized === currentUser.name.trim().toLowerCase()) {
    return true;
  }
  if (currentUser.email) {
    const emailLower = currentUser.email.trim().toLowerCase();
    const localPart = emailLower.split("@")[0] ?? "";
    if (normalized === emailLower || (localPart && normalized === localPart)) {
      return true;
    }
  }
  return false;
}

export interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  name: string;
  userId?: string;
  src?: string | null;
  initials?: string;
  size?: "sm" | "md" | "lg";
  toneClassName?: string;
}

export const AVATAR_SIZE_CLASSES: Record<"sm" | "md" | "lg", string> = {
  sm: "h-6 w-6 text-label-sm leading-none tracking-tighter",
  md: "h-8 w-8 text-xs leading-none tracking-tight",
  lg: "h-12 w-12 text-base leading-none",
};

const TONE_PALETTE = [
  "bg-primary text-on-primary",
  "bg-emerald-600 text-white",
  "bg-indigo-600 text-white",
  "bg-amber-600 text-white",
  "bg-slate-700 text-white",
  "bg-rose-600 text-white",
];

function splitGraphemes(str: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(str), (s) => s.segment);
  }
  return Array.from(str);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) {
    return splitGraphemes(parts[0]).slice(0, 2).join("").toUpperCase();
  }
  const first = splitGraphemes(parts[0])[0] ?? "";
  const last = splitGraphemes(parts[parts.length - 1])[0] ?? "";
  return `${first}${last}`.toUpperCase();
}

function getToneFromName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return TONE_PALETTE[hash % TONE_PALETTE.length];
}

export function Avatar({
  name,
  userId,
  src,
  initials,
  size = "md",
  toneClassName,
  className,
  ...props
}: AvatarProps) {
  const currentUser = React.useContext(CurrentUserAvatarContext);
  const isCurrentUser = matchesCurrentUser(currentUser, name, userId);
  const resolvedSrc = src ?? (isCurrentUser ? currentUser?.avatarUrl ?? null : null);
  const resolvedTone =
    toneClassName ??
    (isCurrentUser ? "bg-primary text-on-primary" : getToneFromName(name));

  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const displayInitials = initials ?? getInitials(name);
  const imgFailed = Boolean(resolvedSrc) && failedSrc === resolvedSrc;
  const showImage = Boolean(resolvedSrc) && !imgFailed;

  React.useEffect(() => {
    const img = imgRef.current;
    if (resolvedSrc && img && img.complete && img.naturalWidth === 0) {
      setFailedSrc(resolvedSrc);
    }
  }, [resolvedSrc]);

  return (
    <span
      role={showImage ? undefined : "img"}
      aria-label={showImage ? undefined : name}
      title={name}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none",
        AVATAR_SIZE_CLASSES[size],
        !showImage && resolvedTone,
        className,
      )}
      {...props}
    >
      {showImage ? (
        <img
          ref={imgRef}
          src={resolvedSrc!}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(resolvedSrc ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(size === "sm" && "scale-85")}
        >
          {displayInitials}
        </span>
      )}
    </span>
  );
}
