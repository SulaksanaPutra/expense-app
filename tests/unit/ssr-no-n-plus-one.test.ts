import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SSR_PAGES = [
  "src/app/(app)/dashboard/page.tsx",
  "src/app/(app)/expenses/page.tsx",
];

const GROUP_SCOPED_CONTROLLER_CALL_RE =
  /\b(?:groupBalancesController|groupDebtsController|groupCycleSummariesController|groupMembersController|groupSettingsController|settlementsController|billingCyclesController)\.(?:list|get)\(\s*\{[^}]*\bgroupId\s*:/g;

describe("SSR request fan-out anomaly guard", () => {
  it("never calls per-group controller endpoints inside activeGroups.map()", () => {
    for (const relPath of SSR_PAGES) {
      const fullPath = path.resolve(process.cwd(), relPath);
      const source = fs.readFileSync(fullPath, "utf8");
      const loopMatches = Array.from(
        source.matchAll(/activeGroups\.map\(\s*async\b/g),
      );
      expect(
        loopMatches,
        `${relPath} must not fan out async calls inside activeGroups.map()`,
      ).toHaveLength(0);

      const perGroupCalls = Array.from(
        source.matchAll(GROUP_SCOPED_CONTROLLER_CALL_RE),
      );
      expect(
        perGroupCalls,
        `${relPath} must use bulk list() instead of per-group groupId calls`,
      ).toHaveLength(0);
    }
  });

  it("uses bulk list() queries on split-groups SSR page", () => {
    const fullPath = path.resolve(
      process.cwd(),
      "src/app/(app)/split-groups/page.tsx",
    );
    const source = fs.readFileSync(fullPath, "utf8");
    expect(source).toContain("groupMembersController.list({");
    expect(source).toContain("groupBalancesController.list()");
    expect(source).toContain("groupDebtsController.list()");
    expect(source).toContain("groupCycleSummariesController.list({ cycleSlug })");
    expect(source).toContain("groupSettingsController.list({");
  });
});
