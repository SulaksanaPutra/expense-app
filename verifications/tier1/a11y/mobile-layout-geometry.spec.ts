// verifications/tier1/a11y/mobile-layout-geometry.spec.ts
// Protected Tier 1 deterministic mobile viewport geometry regression tests for LedgerSplit.

import { test, expect } from "@playwright/test";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  const horizontalOverlap = a.x < b.x + b.width && a.x + a.width > b.x;
  const verticalOverlap = a.y < b.y + b.height && a.y + a.height > b.y;
  return horizontalOverlap && verticalOverlap;
}

test("UI-02: /login has zero horizontal overflow and unobstructed CTAs on mobile viewport", async ({
  page,
}) => {
  const vp = page.viewportSize() ?? { width: 390, height: 844 };
  await page.goto("/login", { waitUntil: "networkidle" });

  // 1. Zero horizontal page overflow
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

  // 2. Primary CTAs must be visible, within viewport horizontal bounds, and meet tap height
  const ctaSelectors = [
    "#login-magic-link-submit-button",
    "#login-google-signin-button",
    "#login-passkey-signin-button",
  ];

  // Measure all CTAs in consistent document coordinates (y + scrollY) so overlap checks are scroll-invariant
  const ctaDocBoxes: Array<{ selector: string; box: Rect }> = [];
  for (const selector of ctaSelectors) {
    const locator = page.locator(selector);
    await expect(locator).toBeVisible();
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    const rect = box as Rect;
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(vp.width + 1);
    expect(rect.height).toBeGreaterThanOrEqual(40);
    const scrollY = await page.evaluate(() => window.scrollY);
    ctaDocBoxes.push({
      selector,
      box: {
        x: rect.x,
        y: rect.y + scrollY,
        width: rect.width,
        height: rect.height,
      },
    });

    // Check fixed/sticky obstruction at the exact scroll position where this CTA is viewed
    const stickyRects = await page.evaluate((sel: string) => {
      const ctaEl = document.querySelector(sel);
      const rects: Rect[] = [];
      for (const el of Array.from(document.querySelectorAll("*"))) {
        const style = window.getComputedStyle(el);
        if (
          style.position !== "fixed" &&
          style.position !== "sticky" &&
          style.position !== "absolute"
        )
          continue;
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0
        ) {
          continue;
        }
        if (ctaEl && (el === ctaEl || el.contains(ctaEl))) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          rects.push({ x: r.x, y: r.y, width: r.width, height: r.height });
        }
      }
      return rects;
    }, selector);

    for (const sticky of stickyRects) {
      expect(
        rectsOverlap(rect, sticky),
        `${selector} is obscured by a fixed/sticky element`,
      ).toBe(false);
    }
  }

  // 3. Adjacent CTAs must not overlap each other (document coordinates)
  for (let i = 0; i < ctaDocBoxes.length; i += 1) {
    for (let j = i + 1; j < ctaDocBoxes.length; j += 1) {
      expect(
        rectsOverlap(ctaDocBoxes[i].box, ctaDocBoxes[j].box),
        `${ctaDocBoxes[i].selector} overlaps ${ctaDocBoxes[j].selector}`,
      ).toBe(false);
    }
  }

  // 4. Hit-test each CTA center via document.elementFromPoint to confirm zero pointer interception
  for (const cta of ctaDocBoxes) {
    const locator = page.locator(cta.selector);
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    const rect = box as Rect;
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;

    const hitResult = await page.evaluate(
      ({ selector, x, y }: { selector: string; x: number; y: number }) => {
        const target = document.querySelector(selector);
        const hit = document.elementFromPoint(x, y);
        if (!target || !hit) {
          return {
            ok: false,
            hitTag: hit ? hit.tagName.toLowerCase() : null,
            hitId: hit ? hit.id || null : null,
          };
        }
        return {
          ok: target === hit || target.contains(hit),
          hitTag: hit.tagName.toLowerCase(),
          hitId: hit.id || null,
        };
      },
      { selector: cta.selector, x: cx, y: cy },
    );

    expect(
      hitResult.ok,
      `${cta.selector} center (${Math.round(cx)}, ${Math.round(cy)}) was intercepted by <${hitResult.hitTag ?? "null"}${hitResult.hitId ? `#${hitResult.hitId}` : ""}>`,
    ).toBe(true);
  }
});

// 003v5 Sim 17: 5-point hit-testing across all visible interactive controls on authenticated routes
const AUTH_MOBILE_ROUTES = [
  "/dashboard",
  "/settlements",
  ...(process.env.PLAYWRIGHT_GROUP_ID
    ? [`/groups/${process.env.PLAYWRIGHT_GROUP_ID}`]
    : []),
];

for (const routePath of AUTH_MOBILE_ROUTES) {
  test(`UI-02: ${routePath} has zero horizontal overflow and passes 5-point hit-testing on mobile`, async ({
    page,
  }) => {
    const vp = page.viewportSize() ?? { width: 390, height: 844 };
    await page.goto(routePath, { waitUntil: "networkidle" });
    if (
      page.url().includes("/login") &&
      !process.env.PLAYWRIGHT_STORAGE_STATE
    ) {
      test.skip(true, `Authenticated storage state required for ${routePath}`);
    }

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    const controls = await page.evaluate(() => {
      const results: Array<{ selector: string; rect: Rect }> = [];
      const nodes = Array.from(
        document.querySelectorAll(
          'button, a[href], input:not([type="hidden"]), select, [role="button"]',
        ),
      );
      nodes.forEach((el, idx) => {
        const style = window.getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0
        )
          return;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8) return;
        const idSel = el.id
          ? `#${CSS.escape(el.id)}`
          : `[data-a11y-probe="${idx}"]`;
        if (!el.id) el.setAttribute("data-a11y-probe", String(idx));
        results.push({
          selector: idSel,
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
        });
      });
      return results;
    });

    for (const ctrl of controls) {
      const loc = page.locator(ctrl.selector).first();
      await loc.scrollIntoViewIfNeeded();
      const box = await loc.boundingBox();
      if (!box) continue;
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
      const pts = [
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25 },
        { x: box.x + box.width * 0.75, y: box.y + box.height * 0.25 },
        { x: box.x + box.width * 0.25, y: box.y + box.height * 0.75 },
        { x: box.x + box.width * 0.75, y: box.y + box.height * 0.75 },
      ];
      for (const pt of pts) {
        const ok = await page.evaluate(
          ({ sel, x, y }) => {
            const target = document.querySelector(sel);
            const hit = document.elementFromPoint(x, y);
            return Boolean(
              target && hit && (target === hit || target.contains(hit)),
            );
          },
          { sel: ctrl.selector, x: pt.x, y: pt.y },
        );
        expect(
          ok,
          `${ctrl.selector} intercepted at (${Math.round(pt.x)}, ${Math.round(pt.y)})`,
        ).toBe(true);
      }
    }
  });
}
