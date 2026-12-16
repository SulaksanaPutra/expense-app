import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { auditClientHttpContracts } from "../../verifications/tier1/arch/verify-client-http-contracts.mjs";

const tempDirs: string[] = [];

function createFixtureProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "client-http-contracts-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("verify-client-http-contracts", () => {
  it("passes compliant fetchJsonOrEmptyList / fetchJsonOrNull and mutation fetchJson usage", () => {
    const dir = createFixtureProject({
      "src/app/(app)/dashboard/hooks/use-ledger.ts": `
        import { fetchJson, fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";
        export async function load(groupId: string) {
          const expenses = await fetchJsonOrEmptyList(\`/api/expenses?groupId=\${groupId}\`);
          const settings = await fetchJsonOrNull(\`/api/groups/\${groupId}/settings\`);
          await fetchJson("/api/expenses", { method: "POST", body: "{}" });
          return { expenses, settings };
        }
      `,
    });

    const report = auditClientHttpContracts(dir);
    expect(report.ok).toBe(true);
    expect(report.errors).toBe(0);
  });

  it("rejects res.ok ? res.json() : null fallbacks that swallow 401/403/500 errors", () => {
    const dir = createFixtureProject({
      "src/components/shared/hooks/useFx.ts": `
        export function loadFx() {
          return fetch("/api/fx?from=EUR&to=USD").then((res) => (res.ok ? res.json() : null));
        }
      `,
    });

    const report = auditClientHttpContracts(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "no-unsafe-res-ok-null-fallback")).toBe(true);
  });

  it("rejects fetchJson() on 404-for-empty collection GET endpoints", () => {
    const dir = createFixtureProject({
      "src/app/(app)/expenses/hooks/use-fetchers.ts": `
        import { fetchJson } from "@/utils/http";
        export function load(groupId: string) {
          return fetchJson(\`/api/groups/\${groupId}/balances\`);
        }
      `,
    });

    const report = auditClientHttpContracts(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "no-collection-fetch-json")).toBe(true);
  });

  it("rejects raw fetch() on 404-for-empty collection and optional-singleton GET endpoints", () => {
    const dir = createFixtureProject({
      "src/app/(app)/split-groups/components/audit-log-drawer.tsx": `
        export function load(groupId: string) {
          return fetch(\`/api/groups/\${groupId}/audit-logs\`);
        }
      `,
      "src/components/shell/hooks/use-shell-realtime.ts": `
        export function poll() {
          return fetch("/api/realtime/events");
        }
      `,
    });

    const report = auditClientHttpContracts(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "no-collection-fetch-json")).toBe(true);
    expect(report.violations.some((v) => v.rule === "no-raw-singleton-get-fetch")).toBe(true);
  });

  it("rejects silent empty catch blocks wrapping fetch/fetchJson", () => {
    const dir = createFixtureProject({
      "src/components/shell/useSearch.ts": `
        import { fetchJsonOrEmptyList } from "@/utils/http";
        export async function search(q: string) {
          try {
            return await fetchJsonOrEmptyList(\`/api/search?q=\${q}\`);
          } catch {
            return null;
          }
        }
      `,
    });

    const report = auditClientHttpContracts(dir);
    expect(report.ok).toBe(false);
    expect(report.violations.some((v) => v.rule === "no-silent-fetch-catch")).toBe(true);
  });
});
