// verifications/tier1/a11y/a11y.spec.ts
// Protected Tier 1 deterministic accessibility checks for LedgerSplit.
// Uses native Playwright DOM/ARIA assertions with an optional runtime @axe-core/playwright hook (required in CI).

import { test, expect, type Page, type TestInfo } from "@playwright/test";

const WCAG_AA_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22a",
  "wcag22aa",
];

interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: Array<{ target: string[] }>;
}

interface AxeResults {
  violations: AxeViolation[];
}

interface AxeBuilderInstance {
  withTags(tags: string[]): AxeBuilderInstance;
  analyze(): Promise<AxeResults>;
}

type AxeBuilderConstructor = new (options: {
  page: Page;
}) => AxeBuilderInstance;

async function runOptionalAxeScan(
  page: Page,
  testInfo: TestInfo,
  attachmentName: string,
): Promise<void> {
  const pkgName = "@axe-core/playwright";
  let AxeBuilderCtor: AxeBuilderConstructor | null = null;

  try {
    const mod = (await import(pkgName)) as {
      default?: AxeBuilderConstructor;
      AxeBuilder?: AxeBuilderConstructor;
    };
    AxeBuilderCtor = mod.default ?? mod.AxeBuilder ?? null;
  } catch (err) {
    if (process.env.CI) {
      throw new Error(
        `@axe-core/playwright is required in CI but failed to load: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    // @axe-core/playwright is optional in offline local installs; native checks below remain blocking.
    return;
  }

  if (!AxeBuilderCtor) {
    if (process.env.CI) {
      throw new Error(
        "@axe-core/playwright loaded without a valid AxeBuilder export in CI.",
      );
    }
    return;
  }

  const results = await new AxeBuilderCtor({ page })
    .withTags(WCAG_AA_TAGS)
    .analyze();

  await testInfo.attach(attachmentName, {
    body: JSON.stringify(results, null, 2),
    contentType: "application/json",
  });

  const seriousOrCritical = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `[${v.impact}] ${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );

  expect(seriousOrCritical).toEqual([]);
}

async function assertCoreDomAccessibility(page: Page): Promise<void> {
  const audit = await page.evaluate(() => {
    const mainCount = document.querySelectorAll("main, [role='main']").length;
    const h1Nodes = Array.from(document.querySelectorAll("h1"));
    const h1Texts = h1Nodes
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean);

    const unnamedControls: string[] = [];
    for (const el of Array.from(
      document.querySelectorAll('button, [role="button"], a[href]'),
    )) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const ariaLabel = el.getAttribute("aria-label")?.trim();
      const ariaLabelledBy = el.getAttribute("aria-labelledby")?.trim();
      const text = (el.textContent ?? "").trim();
      const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
      if (!ariaLabel && !ariaLabelledBy && !text && !imgAlt) {
        unnamedControls.push(el.id || el.outerHTML.slice(0, 80));
      }
    }

    const unnamedInputs: string[] = [];
    for (const input of Array.from(
      document.querySelectorAll("input, select, textarea"),
    )) {
      const htmlInput = input as HTMLInputElement;
      if (htmlInput.type === "hidden") continue;
      const style = window.getComputedStyle(htmlInput);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const id = htmlInput.id;
      const hasExplicitLabel = id
        ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`))
        : false;
      const hasWrappingLabel = Boolean(htmlInput.closest("label"));
      const hasAriaLabel = Boolean(
        htmlInput.getAttribute("aria-label")?.trim() ||
          htmlInput.getAttribute("aria-labelledby")?.trim(),
      );
      if (!hasExplicitLabel && !hasWrappingLabel && !hasAriaLabel) {
        unnamedInputs.push(
          id || htmlInput.name || htmlInput.outerHTML.slice(0, 80),
        );
      }
    }

    const brokenAriaRefs: string[] = [];
    for (const el of Array.from(
      document.querySelectorAll("[aria-labelledby], [aria-describedby]"),
    )) {
      for (const attr of ["aria-labelledby", "aria-describedby"] as const) {
        const raw = el.getAttribute(attr);
        if (!raw) continue;
        for (const refId of raw.split(/\s+/).filter(Boolean)) {
          if (!document.getElementById(refId)) {
            brokenAriaRefs.push(`${attr} -> #${refId}`);
          }
        }
      }
    }

    // WCAG 2.5.8 Target Size (Minimum): interactive controls must be at least 24x24 CSS px
    const undersizedTargets: string[] = [];
    for (const el of Array.from(
      document.querySelectorAll(
        'button, [role="button"], a[href], input:not([type="hidden"]), select, textarea',
      ),
    )) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      // WCAG 2.5.8 inline exception for links within sentences/list items
      if (el.tagName === "A" && el.closest("p, li")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      let effectiveWidth = rect.width;
      let effectiveHeight = rect.height;
      if (
        el.tagName === "INPUT" ||
        el.tagName === "SELECT" ||
        el.tagName === "TEXTAREA"
      ) {
        const parentRect = el.parentElement?.getBoundingClientRect();
        if (parentRect) {
          effectiveWidth = Math.max(rect.width, parentRect.width);
          effectiveHeight = Math.max(rect.height, parentRect.height);
        }
      }
      if (effectiveWidth < 24 || effectiveHeight < 24) {
        const label = el.id
          ? `#${el.id}`
          : `${el.tagName.toLowerCase()}[${(el.textContent ?? "").trim().slice(0, 24)}]`;
        undersizedTargets.push(
          `${label} (${Math.round(effectiveWidth)}x${Math.round(effectiveHeight)}px)`,
        );
      }
    }

    return {
      mainCount,
      h1Count: h1Nodes.length,
      h1Texts,
      unnamedControls,
      unnamedInputs,
      brokenAriaRefs,
      undersizedTargets,
    };
  });

  expect(audit.mainCount).toBeGreaterThanOrEqual(1);
  expect(audit.h1Count).toBe(1);
  expect(audit.h1Texts.length).toBe(1);
  expect(audit.unnamedControls).toEqual([]);
  expect(audit.unnamedInputs).toEqual([]);
  expect(audit.brokenAriaRefs).toEqual([]);
  expect(audit.undersizedTargets).toEqual([]);
}

test("UI-01: /login landmark, ARIA integrity, keyboard focus, and interactive validation state", async ({
  page,
}, testInfo) => {
  await page.goto("/login", { waitUntil: "networkidle" });

  // 1. Structural landmarks, single h1, accessible names, WCAG 2.5.8 target size, zero broken ARIA refs
  await assertCoreDomAccessibility(page);

  // 2. Keyboard focusability on primary email input and submit button
  const emailInput = page.locator("#login-email");
  const submitButton = page.locator("#login-magic-link-submit-button");
  await expect(emailInput).toBeVisible();
  await expect(submitButton).toBeVisible();

  await emailInput.focus();
  await expect(emailInput).toBeFocused();

  // 3. Interactive validation error state (post-interaction DOM scan)
  await emailInput.fill("not-an-email");
  await submitButton.click();
  await assertCoreDomAccessibility(page);

  // 4. @axe-core/playwright WCAG 2.2 AA scan (mandatory in CI)
  await runOptionalAxeScan(page, testInfo, "axe-login-validation-results.json");
});

test("UI-01: /login with safe error query param renders accessible alert state", async ({
  page,
}, testInfo) => {
  await page.goto("/login?error=otp_expired", { waitUntil: "networkidle" });

  await assertCoreDomAccessibility(page);

  const alertRegion = page
    .locator('[role="alert"], [aria-live="assertive"], [aria-live="polite"]')
    .filter({ hasText: /sign-in link is invalid or has expired/i });
  await expect(alertRegion.first()).toBeVisible();

  await runOptionalAxeScan(
    page,
    testInfo,
    "axe-login-error-banner-results.json",
  );
});
