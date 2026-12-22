import {
  test as base,
  expect,
  type ConsoleMessage,
  type Page,
  type Response,
} from "@playwright/test";

export interface ErrorGuardOptions {
  allowedStatuses?: number[];
  allowedUrlPatterns?: RegExp[];
  allowedConsolePatterns?: RegExp[];
  allow404Urls?: RegExp[];
}

export interface ErrorGuard {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  allowStatus: (status: number) => void;
  allowUrl: (pattern: RegExp) => void;
  allowConsole: (pattern: RegExp) => void;
  allow404Url: (pattern: RegExp) => void;
  assertNoErrors: () => void;
  clear: () => void;
  detach: () => void;
}

export async function stubExternalFonts(page: Page): Promise<void> {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => {
    const { hostname } = new URL(route.request().url());
    return route.fulfill({
      status: 200,
      contentType:
        hostname === "fonts.googleapis.com"
          ? "text/css; charset=utf-8"
          : "font/woff2",
      body: "",
    });
  });
}

export function attachErrorGuard(
  page: Page,
  options: ErrorGuardOptions = {},
): ErrorGuard {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];

  const allowedStatuses = new Set<number>(options.allowedStatuses ?? []);
  const allowedUrlPatterns: RegExp[] = [...(options.allowedUrlPatterns ?? [])];
  const allowedConsolePatterns: RegExp[] = [
    ...(options.allowedConsolePatterns ?? []),
  ];
  const allow404Urls: RegExp[] = [...(options.allow404Urls ?? [])];

  const onPageError = (err: Error) => {
    pageErrors.push(err.stack || err.message || String(err));
  };

  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const locUrl = msg.location()?.url ?? "";

    const statusMatch = text.match(
      /Failed to load resource: the server responded with a status of (\d{3})/,
    );
    if (statusMatch) {
      const code = Number(statusMatch[1]);
      if (code === 404 && allow404Urls.some((re) => re.test(locUrl))) {
        return;
      }
      if (allowedStatuses.has(code)) {
        return;
      }
    }

    if (allowedUrlPatterns.some((re) => re.test(locUrl))) {
      return;
    }
    if (allowedConsolePatterns.some((re) => re.test(text))) {
      return;
    }

    consoleErrors.push(locUrl ? `${text} (${locUrl})` : text);
  };

  const onResponse = (res: Response) => {
    const status = res.status();
    if (status < 500) return;

    const url = res.url();
    if (allowedStatuses.has(status)) return;
    if (allowedUrlPatterns.some((re) => re.test(url))) return;

    serverErrors.push(`${status} ${res.request().method()} ${url}`);
  };

  page.on("pageerror", onPageError);
  page.on("console", onConsole);
  page.on("response", onResponse);

  const assertNoErrors = () => {
    expect(
      pageErrors,
      `Uncaught pageerror(s):\n${pageErrors.join("\n")}`,
    ).toEqual([]);
    expect(
      consoleErrors,
      `Console error(s):\n${consoleErrors.join("\n")}`,
    ).toEqual([]);
    expect(
      serverErrors,
      `HTTP >= 500 response(s):\n${serverErrors.join("\n")}`,
    ).toEqual([]);
  };

  const clear = () => {
    pageErrors.length = 0;
    consoleErrors.length = 0;
    serverErrors.length = 0;
  };

  const detach = () => {
    page.off("pageerror", onPageError);
    page.off("console", onConsole);
    page.off("response", onResponse);
  };

  return {
    pageErrors,
    consoleErrors,
    serverErrors,
    allowStatus: (status: number) => {
      allowedStatuses.add(status);
    },
    allowUrl: (pattern: RegExp) => {
      allowedUrlPatterns.push(pattern);
    },
    allowConsole: (pattern: RegExp) => {
      allowedConsolePatterns.push(pattern);
    },
    allow404Url: (pattern: RegExp) => {
      allow404Urls.push(pattern);
    },
    assertNoErrors,
    clear,
    detach,
  };
}

const guardByPage = new WeakMap<Page, ErrorGuard>();

export const test = base.extend<{ errorGuard: ErrorGuard }>({
  page: async ({ page }, use) => {
    await stubExternalFonts(page);
    const guard = attachErrorGuard(page);
    guardByPage.set(page, guard);
    try {
      await use(page);
      guard.assertNoErrors();
    } finally {
      guard.detach();
      guardByPage.delete(page);
    }
  },
  errorGuard: async ({ page }, use) => {
    const guard = guardByPage.get(page) ?? attachErrorGuard(page);
    await use(guard);
  },
});

export { expect, type Page };
