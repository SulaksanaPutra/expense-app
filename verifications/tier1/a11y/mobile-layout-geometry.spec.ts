// verifications/tier1/a11y/mobile-layout-geometry.spec.ts
// Protected Tier 1 deterministic mobile viewport geometry regression tests for LedgerSplit.

import { test, expect } from "@playwright/test";

const MOBILE_VIEWPORTS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "375x812", width: 375, height: 812 },
] as const;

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

for (const vp of MOBILE_VIEWPORTS) {
  test(`UI-02: /login has zero horizontal overflow and unobstructed CTAs at ${vp.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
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

    const ctaBoxes: Array<{ selector: string; box: Rect }> = [];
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
      ctaBoxes.push({ selector, box: rect });
    }

    // 3. Adjacent CTAs must not overlap each other
    for (let i = 0; i < ctaBoxes.length; i += 1) {
      for (let j = i + 1; j < ctaBoxes.length; j += 1) {
        expect(
          rectsOverlap(ctaBoxes[i].box, ctaBoxes[j].box),
          `${ctaBoxes[i].selector} overlaps ${ctaBoxes[j].selector}`,
        ).toBe(false);
      }
    }

    // 4. Primary CTAs must not be obscured by any visible fixed or sticky element
    const stickyRects = await page.evaluate((selectors: string[]) => {
      const ctaElements = selectors
        .map((sel) => document.querySelector(sel))
        .filter((el): el is Element => el !== null);
      const rects: Rect[] = [];

      for (const el of Array.from(document.querySelectorAll("*"))) {
        const style = window.getComputedStyle(el);
        if (style.position !== "fixed" && style.position !== "sticky") continue;
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number(style.opacity) === 0
        ) {
          continue;
        }
        // Skip the CTA itself or an ancestor container holding the CTA
        if (
          ctaElements.some((ctaEl) => el === ctaEl || el.contains(ctaEl))
        ) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          rects.push({ x: r.x, y: r.y, width: r.width, height: r.height });
        }
      }
      return rects;
    }, ctaSelectors);

    for (const cta of ctaBoxes) {
      for (const sticky of stickyRects) {
        expect(
          rectsOverlap(cta.box, sticky),
          `${cta.selector} is obscured by a fixed/sticky element`,
        ).toBe(false);
      }
    }

    // 5. Hit-test each CTA center via document.elementFromPoint to confirm zero pointer interception
    for (const cta of ctaBoxes) {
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
}
