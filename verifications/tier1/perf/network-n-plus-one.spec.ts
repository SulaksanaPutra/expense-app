// verifications/tier1/perf/network-n-plus-one.spec.ts
// Protected Tier 1 deterministic Playwright network audit gate for LedgerSplit.
// Detects page-load N+1 bleeding, request loops, and duplicate/double/triple API requests
// while allowlisting legitimate notification polling, SSE streams, and auth handshakes.

import { test, expect, type Request, type TestInfo } from "@playwright/test";

interface RecordedApiRequest {
  method: string;
  pathname: string;
  search: string;
  exactKey: string;
  normalizedPathname: string;
  patternKey: string;
  resourceType: string;
  timestampMs: number;
  offsetMs: number;
  isoTime: string;
  allowlistedReason: string | null;
}

interface NetworkViolation {
  rule: "DUPLICATE_REQUEST" | "N_PLUS_ONE_OR_LOOP";
  route: string;
  method: string;
  endpoint: string;
  count: number;
  limit: number;
  requests: Array<{ offsetMs: number; isoTime: string; rawUrl: string }>;
}

interface AllowlistEntry {
  method?: string;
  pattern: RegExp;
  reason: string;
}

const DEFAULT_N_PLUS_ONE_THRESHOLD = 2;
const DEFAULT_SETTLE_MS = 400;

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const N_PLUS_ONE_THRESHOLD = parsePositiveIntEnv(
  "PERF_N_PLUS_ONE_THRESHOLD",
  DEFAULT_N_PLUS_ONE_THRESHOLD,
);
const SETTLE_WINDOW_MS = parsePositiveIntEnv("PERF_SETTLE_MS", DEFAULT_SETTLE_MS);

/**
 * Explicit, narrow allowlist for intentional micro-polling, realtime streams,
 * and auth/session probes. All page-load data APIs remain strictly enforced.
 */
const ALLOWLIST_ENTRIES: AllowlistEntry[] = [
  {
    method: "GET",
    pattern: /^\/api\/notifications(?:\/|$)/,
    reason: "Intentional notification badge micro-polling",
  },
  {
    method: "GET",
    pattern: /^\/api\/realtime\/events(?:\/|$)/,
    reason: "Realtime Server-Sent Events (SSE) stream",
  },
  {
    pattern: /^\/api\/auth\/(?:callback|passkey|session|csrf)(?:\/|$)/,
    reason: "Auth session/CSRF handshake",
  },
  {
    method: "GET",
    pattern: /^\/api\/(?:health|ready)$/,
    reason: "Liveness/readiness health probe",
  },
];

const UUID_SEGMENT_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_RE = /^\d+$/;
const CUID_SEGMENT_RE = /^c[a-z0-9]{20,}$/i;
const LONG_HEX_SEGMENT_RE = /^[0-9a-f]{16,}$/i;

function normalizeDynamicPath(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => {
      if (!segment) return segment;
      if (
        UUID_SEGMENT_RE.test(segment) ||
        NUMERIC_SEGMENT_RE.test(segment) ||
        CUID_SEGMENT_RE.test(segment) ||
        LONG_HEX_SEGMENT_RE.test(segment)
      ) {
        return ":id";
      }
      return segment;
    })
    .join("/");
}

function canonicalizeSearch(searchParams: URLSearchParams): string {
  const entries = Array.from(searchParams.entries()).sort(([ak, av], [bk, bv]) =>
    ak === bk ? av.localeCompare(bv) : ak.localeCompare(bk),
  );
  if (entries.length === 0) return "";
  const sorted = new URLSearchParams(entries);
  return `?${sorted.toString()}`;
}

function getAllowlistReason(
  method: string,
  pathname: string,
  resourceType: string,
): string | null {
  if (resourceType === "eventsource") {
    return "EventSource / SSE streaming connection";
  }
  for (const entry of ALLOWLIST_ENTRIES) {
    if (entry.method && entry.method !== method) continue;
    if (entry.pattern.test(pathname)) return entry.reason;
  }
  return null;
}

function recordIfApiRequest(
  request: Request,
  startMs: number,
  bucket: RecordedApiRequest[],
): void {
  const resourceType = request.resourceType();
  if (
    resourceType === "document" ||
    resourceType === "stylesheet" ||
    resourceType === "script" ||
    resourceType === "image" ||
    resourceType === "font" ||
    resourceType === "media"
  ) {
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(request.url());
  } catch {
    return;
  }

  if (!parsed.pathname.startsWith("/api/")) return;

  const method = request.method().toUpperCase();
  const pathname = parsed.pathname;
  const search = canonicalizeSearch(parsed.searchParams);
  const normalizedPathname = normalizeDynamicPath(pathname);
  const timestampMs = Date.now();

  bucket.push({
    method,
    pathname,
    search,
    exactKey: `${method} ${pathname}${search}`,
    normalizedPathname,
    patternKey: `${method} ${normalizedPathname}`,
    resourceType,
    timestampMs,
    offsetMs: Math.max(0, timestampMs - startMs),
    isoTime: new Date(timestampMs).toISOString(),
    allowlistedReason: getAllowlistReason(method, pathname, resourceType),
  });
}

function evaluateNetworkRules(
  routePath: string,
  requests: RecordedApiRequest[],
): NetworkViolation[] {
  const violations: NetworkViolation[] = [];
  const enforced = requests.filter((r) => r.allowlistedReason === null);

  // Rule 1: No duplicate/double/triple exact requests during initial page load
  const byExact = new Map<string, RecordedApiRequest[]>();
  for (const req of enforced) {
    const list = byExact.get(req.exactKey) ?? [];
    list.push(req);
    byExact.set(req.exactKey, list);
  }
  for (const [exactKey, list] of byExact.entries()) {
    if (list.length > 1) {
      violations.push({
        rule: "DUPLICATE_REQUEST",
        route: routePath,
        method: list[0].method,
        endpoint: exactKey.slice(list[0].method.length + 1),
        count: list.length,
        limit: 1,
        requests: list.map((r) => ({
          offsetMs: r.offsetMs,
          isoTime: r.isoTime,
          rawUrl: `${r.pathname}${r.search}`,
        })),
      });
    }
  }

  // Rule 2: No N+1 bleeding or request loops on normalized parameterized endpoint patterns
  const byPattern = new Map<string, RecordedApiRequest[]>();
  for (const req of enforced) {
    const list = byPattern.get(req.patternKey) ?? [];
    list.push(req);
    byPattern.set(req.patternKey, list);
  }
  for (const [patternKey, list] of byPattern.entries()) {
    if (list.length > N_PLUS_ONE_THRESHOLD) {
      violations.push({
        rule: "N_PLUS_ONE_OR_LOOP",
        route: routePath,
        method: list[0].method,
        endpoint: patternKey.slice(list[0].method.length + 1),
        count: list.length,
        limit: N_PLUS_ONE_THRESHOLD,
        requests: list.map((r) => ({
          offsetMs: r.offsetMs,
          isoTime: r.isoTime,
          rawUrl: `${r.pathname}${r.search}`,
        })),
      });
    }
  }

  return violations;
}

function formatDiagnosticReport(
  routePath: string,
  violations: NetworkViolation[],
): string {
  const lines = [
    `[tier1:network-n-plus-one] ${violations.length} violation(s) on route ${routePath}:`,
  ];
  for (const v of violations) {
    lines.push(
      `  - [${v.rule}] ${v.method} ${v.endpoint} called ${v.count}x (limit: ${v.limit}x)`,
    );
    for (const r of v.requests) {
      lines.push(`      +${r.offsetMs}ms (${r.isoTime}) -> ${r.rawUrl}`);
    }
  }
  return lines.join("\n");
}

async function attachAuditReport(
  testInfo: TestInfo,
  routeName: string,
  routePath: string,
  requests: RecordedApiRequest[],
  violations: NetworkViolation[],
): Promise<void> {
  await testInfo.attach(`network-audit-${routeName}.json`, {
    body: JSON.stringify(
      {
        route: routePath,
        nPlusOneThreshold: N_PLUS_ONE_THRESHOLD,
        settleWindowMs: SETTLE_WINDOW_MS,
        totalApiRequests: requests.length,
        allowlistedRequests: requests.filter((r) => r.allowlistedReason !== null)
          .length,
        violations,
        requests,
      },
      null,
      2,
    ),
    contentType: "application/json",
  });
}

interface RouteTarget {
  name: string;
  path: string;
  requiresAuth: boolean;
}

// Public + authenticated app routes matching src/app/ and a11y/mobile Playwright conventions
const AUDIT_ROUTES: RouteTarget[] = [
  { name: "login", path: "/login", requiresAuth: false },
  { name: "dashboard", path: "/dashboard", requiresAuth: true },
  { name: "expenses", path: "/expenses", requiresAuth: true },
  { name: "split-groups", path: "/split-groups", requiresAuth: true },
  { name: "reports", path: "/reports", requiresAuth: true },
  { name: "settings", path: "/settings", requiresAuth: true },
  ...(process.env.PLAYWRIGHT_REPORT_ID
    ? [
        {
          name: "report-detail",
          path: `/reports/${process.env.PLAYWRIGHT_REPORT_ID}`,
          requiresAuth: true,
        },
      ]
    : []),
  ...(process.env.PLAYWRIGHT_JOIN_SLUG
    ? [
        {
          name: "join-invite",
          path: `/join/${process.env.PLAYWRIGHT_JOIN_SLUG}`,
          requiresAuth: false,
        },
      ]
    : []),
  ...(process.env.PLAYWRIGHT_GROUP_ID
    ? [
        {
          name: "group-detail",
          path: `/groups/${process.env.PLAYWRIGHT_GROUP_ID}`,
          requiresAuth: true,
        },
      ]
    : []),
];

for (const route of AUDIT_ROUTES) {
  test(`PERF-01: ${route.path} has zero duplicate or N+1 API requests on page load`, async ({
    page,
  }, testInfo) => {
    const recorded: RecordedApiRequest[] = [];
    const startMs = Date.now();
    const onRequest = (req: Request): void => {
      recordIfApiRequest(req, startMs, recorded);
    };

    page.on("request", onRequest);
    try {
      const response = await page.goto(route.path, {
        waitUntil: "networkidle",
      });
      await page.waitForTimeout(SETTLE_WINDOW_MS);

      if (
        route.requiresAuth &&
        page.url().includes("/login") &&
        !process.env.PLAYWRIGHT_STORAGE_STATE
      ) {
        test.skip(
          true,
          `Authenticated storage state required for ${route.path}`,
        );
      }

      expect(response?.status() ?? 200).toBeLessThan(400);

      const violations = evaluateNetworkRules(route.path, recorded);
      await attachAuditReport(
        testInfo,
        route.name,
        route.path,
        recorded,
        violations,
      );

      expect(
        violations,
        violations.length > 0
          ? formatDiagnosticReport(route.path, violations)
          : undefined,
      ).toEqual([]);
    } finally {
      page.off("request", onRequest);
    }
  });
}
