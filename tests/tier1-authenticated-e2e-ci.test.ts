import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { getSupabaseConfig } from "../e2e/helpers/supabase-auth";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

describe("Issue #267 — Blocking Authenticated Playwright E2E CI Wiring", () => {
  const workflowPath = path.join(
    REPO_ROOT,
    ".github",
    "workflows",
    "tier1-aspect-router.yml",
  );
  const workflowContent = fs.readFileSync(workflowPath, "utf8");

  const jobSectionMatch = workflowContent.match(
    /  tier1-authenticated-e2e:[\s\S]*?(?=\n  [a-z0-9_-]+:)/,
  );
  const jobSection = jobSectionMatch ? jobSectionMatch[0] : "";

  const summarySectionMatch = workflowContent.match(
    /  verification-gate-summary:[\s\S]*$/,
  );
  const summarySection = summarySectionMatch ? summarySectionMatch[0] : "";

  it("defines blocking tier1-authenticated-e2e job routed on ui_ux, backend_api, or database", () => {
    expect(jobSection).toContain("tier1-authenticated-e2e:");
    expect(jobSection).toContain("needs: route-aspects");
    expect(jobSection).toContain("continue-on-error: false");
    expect(jobSection).toContain("needs.route-aspects.outputs.ui_ux == 'true'");
    expect(jobSection).toContain(
      "needs.route-aspects.outputs.backend_api == 'true'",
    );
    expect(jobSection).toContain(
      "needs.route-aspects.outputs.database == 'true'",
    );
  });

  it("boots ephemeral Supabase via reusable action with zero staging secrets and runs all 4 E2E specs", () => {
    expect(jobSection).toContain(
      "uses: ./.github/actions/setup-ephemeral-supabase",
    );
    expect(jobSection).toContain("NEXT_PUBLIC_SUPABASE_URL: ${{ env.SUPABASE_URL }}");
    expect(jobSection).toContain(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ env.SUPABASE_ANON_KEY }}",
    );
    expect(jobSection).toContain(
      "SUPABASE_SERVICE_ROLE_KEY: ${{ env.SUPABASE_SERVICE_ROLE_KEY }}",
    );
    expect(jobSection).not.toContain("secrets.");
    expect(jobSection).toContain("npm run build");
    expect(jobSection).toContain("e2e/app-shell.spec.ts");
    expect(jobSection).toContain("e2e/mobile-views.spec.ts");
    expect(jobSection).toContain("e2e/v2-cross-spec-regression.spec.ts");
    expect(jobSection).toContain("e2e/empty-states.spec.ts");
  });

  it("uploads Playwright HTML report and trace artifacts on failure and gates verification-gate-summary", () => {
    expect(jobSection).toContain("uses: actions/upload-artifact@v4");
    expect(jobSection).toContain("if: failure()");
    expect(jobSection).toContain("playwright-report/");
    expect(jobSection).toContain("test-results/");
    expect(summarySection).toContain("- tier1-authenticated-e2e");
  });

  it("configures Playwright CI HTML report, retain-on-failure trace, and desktop/mobile viewports", () => {
    const configContent = fs.readFileSync(
      path.join(REPO_ROOT, "playwright.config.ts"),
      "utf8",
    );
    expect(configContent).toContain('trace: "retain-on-failure"');
    expect(configContent).toContain('outputFolder: "playwright-report/e2e"');
    expect(configContent).toContain("width: 1280, height: 800");
    expect(configContent).toContain("width: 375, height: 812");
  });

  it("derives cookie projectRef matching @supabase/supabase-js storageKey for local 127.0.0.1:54321", () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const localUrl = "http://127.0.0.1:54321";
    const dummyKey =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = localUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = dummyKey;
      process.env.SUPABASE_SERVICE_ROLE_KEY = dummyKey;

      const config = getSupabaseConfig();
      const client = createClient(localUrl, dummyKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      }) as unknown as { storageKey: string };

      expect(config.projectRef).toBe("127");
      expect(`sb-${config.projectRef}-auth-token`).toBe(client.storageKey);
    } finally {
      if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      if (prevAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
      if (prevService === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevService;
    }
  });
});
