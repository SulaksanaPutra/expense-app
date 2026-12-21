// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { AI_REPORT_INSPECT_TARGET_ID } from "@/utils/ai-report-ui-types";
import {
  formatSelectedTargetPromptPrefix,
  resolveReportInspectTarget,
} from "@/app/(app)/reports/utils/ai-report-inspector";

describe("ai-report-inspector", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  describe("resolveReportInspectTarget", () => {
    it("prefers the most-specific nested target (columns/sort over data table)", () => {
      const table = document.createElement("div");
      table.setAttribute(
        "data-report-inspect",
        AI_REPORT_INSPECT_TARGET_ID.DATA_TABLE,
      );

      const colHeader = document.createElement("th");
      colHeader.setAttribute(
        "data-report-inspect",
        AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
      );
      colHeader.setAttribute("data-report-inspect-key", "amount_cents");
      colHeader.textContent = "Amount (USD)";

      const innerSpan = document.createElement("span");
      innerSpan.textContent = "Amount";
      colHeader.appendChild(innerSpan);
      table.appendChild(colHeader);
      document.body.appendChild(table);

      const resolved = resolveReportInspectTarget(innerSpan);

      expect(resolved).not.toBeNull();
      expect(resolved?.id).toBe(AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT);
      expect(resolved?.label).toBe("Table Columns & Sort");
      expect(resolved?.kind).toBe("column");
      expect(resolved?.targetEl).toBe(colHeader);
      expect(resolved?.targetKey).toBe("amount_cents");
      expect(resolved?.textSnippet).toContain("Amount (USD)");
    });

    it("truncates textSnippet to 140 characters", () => {
      const section = document.createElement("section");
      section.setAttribute(
        "data-report-inspect",
        AI_REPORT_INSPECT_TARGET_ID.TITLE_SUMMARY,
      );
      section.textContent = `  ${"A".repeat(220)}  `;
      document.body.appendChild(section);

      const resolved = resolveReportInspectTarget(section);

      expect(resolved).not.toBeNull();
      expect(resolved?.id).toBe(AI_REPORT_INSPECT_TARGET_ID.TITLE_SUMMARY);
      expect(resolved?.textSnippet).toHaveLength(140);
    });

    it("returns null for overlay, helper root, body, or null elements", () => {
      expect(resolveReportInspectTarget(null)).toBeNull();
      expect(resolveReportInspectTarget(document.body)).toBeNull();

      const overlay = document.createElement("div");
      overlay.setAttribute("data-report-inspect-overlay", "true");
      const child = document.createElement("div");
      child.setAttribute(
        "data-report-inspect",
        AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR,
      );
      overlay.appendChild(child);
      document.body.appendChild(overlay);

      expect(resolveReportInspectTarget(child)).toBeNull();
    });
  });

  describe("formatSelectedTargetPromptPrefix", () => {
    it("formats label, targetKey, and truncated textSnippet cleanly", () => {
      const longSnippet = "x".repeat(130);
      const formatted = formatSelectedTargetPromptPrefix({
        id: AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
        label: "Table Columns & Sort",
        kind: "column",
        targetKey: "SUM_AMOUNT",
        textSnippet: longSnippet,
      });

      expect(formatted).toBe(
        `[Selected: Table Columns & Sort (SUM_AMOUNT): "${"x".repeat(100)}"]`,
      );
    });

    it("omits targetKey and snippet when absent", () => {
      const formatted = formatSelectedTargetPromptPrefix({
        id: AI_REPORT_INSPECT_TARGET_ID.TIME_WINDOW,
        label: "Time Window",
        kind: "filter",
      });

      expect(formatted).toBe("[Selected: Time Window]");
    });
  });
});
