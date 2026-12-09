import type { ParsedUserAgentDevice } from "@/types/lib";

export type { ParsedUserAgentDevice } from "@/types/lib";

export function parseUserAgentToDevice(
  userAgent: string | null | undefined,
): ParsedUserAgentDevice {
  const ua = (userAgent ?? "").trim();
  if (!ua) {
    return {
      deviceLabel: "Web Browser · Current Session",
      browser: "Browser",
      os: "Unknown OS",
      deviceType: "desktop",
    };
  }

  let os = "Desktop";
  let hardware = "Desktop";
  let deviceType: "desktop" | "mobile" = "desktop";

  if (/iPhone/i.test(ua)) {
    os = "iOS";
    hardware = "iPhone";
    deviceType = "mobile";
  } else if (/iPad/i.test(ua)) {
    os = "iPadOS";
    hardware = "iPad";
    deviceType = "mobile";
  } else if (/Android/i.test(ua)) {
    os = "Android";
    hardware = "Android Device";
    deviceType = "mobile";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "macOS";
    hardware = "Mac";
  } else if (/Windows/i.test(ua)) {
    os = "Windows";
    hardware = "Windows PC";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
    hardware = "Linux Workstation";
  }

  let browser = "Browser";
  if (/Edg\//i.test(ua)) {
    browser = "Edge";
  } else if (/Firefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
    browser = "Chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = deviceType === "mobile" ? "Safari Mobile" : "Safari";
  }

  const deviceLabel =
    deviceType === "mobile"
      ? `${hardware} · ${browser}`
      : `${hardware} · ${browser} (${os})`;

  return { deviceLabel, browser, os, deviceType };
}
