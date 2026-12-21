import { toPng } from "html-to-image";
import {
  AI_REPORT_CLIENT_LIMITS,
  type AiReportInspectedTarget,
  type AiReportInspectTargetId,
  type ReportInspectTargetEntry,
} from "@/utils/ai-report-ui-types";

export type { ReportInspectTargetEntry } from "@/utils/ai-report-ui-types";

export const REPORT_INSPECT_TARGET_REGISTRY: readonly ReportInspectTargetEntry[] =
  [
    {
      id: "report-table-columns-sort",
      selector: '[data-report-inspect="report-table-columns-sort"]',
      label: "Table Columns & Sort",
      kind: "column",
    },
    {
      id: "report-time-window",
      selector: '[data-report-inspect="report-time-window"]',
      label: "Time Window",
      kind: "filter",
    },
    {
      id: "report-grouping-metrics",
      selector: '[data-report-inspect="report-grouping-metrics"]',
      label: "Grouping & Metrics",
      kind: "control",
    },
    {
      id: "report-filter-bar",
      selector: '[data-report-inspect="report-filter-bar"]',
      label: "Report Filter Bar",
      kind: "filter",
    },
    {
      id: "report-title-summary",
      selector: '[data-report-inspect="report-title-summary"]',
      label: "Report Title & Summary",
      kind: "section",
    },
    {
      id: "report-data-table",
      selector: '[data-report-inspect="report-data-table"]',
      label: "Report Data Table",
      kind: "table",
    },
  ];

function cleanReportText(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
}

function cleanReportSnippet(el: HTMLElement): string | undefined {
  const text = cleanReportText(el.textContent);
  return text ? text.slice(0, 140) : undefined;
}

function isIgnoredReportElement(el: Element): boolean {
  return Boolean(
    el.closest("[data-report-inspect-overlay]") ||
      el.closest("[data-ai-helper-root]") ||
      el.tagName === "HTML" ||
      el.tagName === "BODY",
  );
}

export function resolveReportInspectTarget(
  element: Element | null,
  allowedTargetIds?: readonly AiReportInspectTargetId[],
): (AiReportInspectedTarget & { targetEl: HTMLElement }) | null {
  if (!element || isIgnoredReportElement(element)) {
    return null;
  }

  for (const entry of REPORT_INSPECT_TARGET_REGISTRY) {
    if (allowedTargetIds && !allowedTargetIds.includes(entry.id)) {
      continue;
    }
    const match = element.closest(entry.selector);
    if (match instanceof HTMLElement && !isIgnoredReportElement(match)) {
      const targetKey = match.getAttribute("data-report-inspect-key")?.trim();
      const customLabel = match
        .getAttribute("data-report-inspect-label")
        ?.trim();
      return {
        targetEl: match,
        id: entry.id,
        label: customLabel || entry.label,
        kind: entry.kind,
        ...(targetKey ? { targetKey } : {}),
        textSnippet: cleanReportSnippet(match),
      };
    }
  }

  return null;
}

export async function captureReportElementPreview(
  targetEl: HTMLElement,
): Promise<string | undefined> {
  if (typeof window === "undefined") {
    return undefined;
  }

  const rect = targetEl.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return undefined;
  }

  const computed =
    typeof window.getComputedStyle === "function"
      ? window.getComputedStyle(targetEl)
      : null;
  const rawBg = computed?.backgroundColor?.trim() || "";
  const backgroundColor =
    !rawBg || rawBg === "transparent" || rawBg === "rgba(0, 0, 0, 0)"
      ? "#ffffff"
      : rawBg;

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const capturePromise = toPng(targetEl, {
      pixelRatio: 2,
      cacheBust: true,
      backgroundColor,
      skipFonts: true,
      fontEmbedCSS: "",
    });
    const timeoutPromise = new Promise<undefined>((resolve) => {
      timeoutId = setTimeout(
        () => resolve(undefined),
        AI_REPORT_CLIENT_LIMITS.PREVIEW_CAPTURE_TIMEOUT_MS,
      );
    });
    const result = await Promise.race([capturePromise, timeoutPromise]);
    return typeof result === "string" && result.length > 0
      ? result
      : undefined;
  } catch (err) {
    console.warn("Failed to capture report inspect preview", err);
    return undefined;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

export function formatSelectedTargetPromptPrefix(
  target: AiReportInspectedTarget,
): string {
  const keyPart = target.targetKey ? ` (${target.targetKey})` : "";
  const snippetPart = target.textSnippet
    ? `: "${target.textSnippet.slice(0, 100)}"`
    : "";
  return `[Selected: ${target.label}${keyPart}${snippetPart}]`;
}
