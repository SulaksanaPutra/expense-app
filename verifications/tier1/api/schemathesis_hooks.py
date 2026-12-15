"""
verifications/tier1/api/schemathesis_hooks.py

Protected Tier 1 Schemathesis v4 hooks and custom invariant checks for LedgerSplit.
Load in CI via:
  SCHEMATHESIS_HOOKS=verifications/tier1/api/schemathesis_hooks.py
"""

import os
import re
import uuid
try:
    import schemathesis
except ImportError:  # pragma: no cover - allows standalone unit testing without schemathesis
    class _SchemathesisShim:
        @staticmethod
        def hook(fn):
            return fn

        @staticmethod
        def check(fn):
            return fn

    schemathesis = _SchemathesisShim()

LEAK_MARKERS = (
    "traceback (most recent call last)",
    "syntax error at or near",
    "pgrst",
    "postgrest",
    "supabase_service_role_key",
    "jwt_secret",
    "jwt expired",
    "duplicate key value violates",
    "invalid input syntax for type",
    "postgres://",
    "postgresql://",
    "/node_modules/",
    "/working_dir/",
    "/app/src/",
    "at nextresponse.",
    "econnrefused",
    "econnreset",
)

LEAK_REGEXES = (
    ("v8_stack_frame", re.compile(r"\bat\s+[^\n]*\.(?:ts|tsx|js|jsx|mjs|cjs):\d+:\d+")),
    ("pg_relation_missing", re.compile(r'relation\s+"[^"]+"\s+does not exist', re.IGNORECASE)),
    ("raw_jwt_token", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")),
)

TENANT_B_GROUP_ID = os.environ.get("TENANT_B_GROUP_ID", "").strip()
TENANT_B_EXPENSE_ID = os.environ.get("TENANT_B_EXPENSE_ID", "").strip()
TENANT_B_EMAIL = os.environ.get("TENANT_B_EMAIL", "").strip()
TENANT_B_TITLE = os.environ.get("TENANT_B_TITLE", "").strip()
TENANT_B_CANARY = os.environ.get("TENANT_B_CANARY", "").strip()
TENANT_B_AMOUNT_CENTS = os.environ.get("TENANT_B_AMOUNT_CENTS", "").strip()


def _get_tenant_b_canaries():
    pairs = [
        ("TENANT_B_GROUP_ID", os.environ.get("TENANT_B_GROUP_ID", TENANT_B_GROUP_ID).strip()),
        ("TENANT_B_EXPENSE_ID", os.environ.get("TENANT_B_EXPENSE_ID", TENANT_B_EXPENSE_ID).strip()),
        ("TENANT_B_EMAIL", os.environ.get("TENANT_B_EMAIL", TENANT_B_EMAIL).strip()),
        ("TENANT_B_TITLE", os.environ.get("TENANT_B_TITLE", TENANT_B_TITLE).strip()),
        ("TENANT_B_CANARY", os.environ.get("TENANT_B_CANARY", TENANT_B_CANARY).strip()),
        ("TENANT_B_AMOUNT_CENTS", os.environ.get("TENANT_B_AMOUNT_CENTS", TENANT_B_AMOUNT_CENTS).strip()),
    ]
    return [(k, v) for k, v in pairs if v]

DEFAULT_REACHABILITY_IGNORED_OPERATIONS = (
    "GET /api/dev/demo-login",
    "GET /api/cron/cycle-reset",
    "POST /api/cron/cycle-reset",
    "DELETE /api/account",
)


@schemathesis.hook
def before_call(ctx, case, kwargs):
    """Inject correlation and idempotency headers on every outbound request."""
    case.headers = case.headers or {}
    case.headers["X-Correlation-ID"] = f"st-{uuid.uuid4()}"
    if case.method in ("POST", "PUT", "PATCH") and "Idempotency-Key" not in case.headers:
        case.headers["Idempotency-Key"] = f"idem-{uuid.uuid4()}"


@schemathesis.check
def no_internals_in_errors(ctx, response, case):
    """API-02: Responses of ANY status (including 2xx/3xx/4xx/5xx) must never leak stack traces, Postgres/Supabase internals, secrets, or raw JWTs (F-20, F-56, SCN-26–SCN-28, SCN-152)."""
    body = response.text or ""
    body_lower = body.lower()
    for marker in LEAK_MARKERS:
        if marker in body_lower:
            raise AssertionError(
                f"Response (HTTP {response.status_code}) on {case.method} {case.path} leaked internal marker: {marker!r}"
            )
    for label, pattern in LEAK_REGEXES:
        if pattern.search(body):
            raise AssertionError(
                f"Response (HTTP {response.status_code}) on {case.method} {case.path} leaked internal pattern: {label}"
            )


@schemathesis.check
def check_tenant_isolation(ctx, response, case):
    """SEC-02: Requests authenticated as Tenant A must never return Tenant B group/expense records or PII canaries (case-insensitive; F-20, SCN-29, SCN-30)."""
    group_id = os.environ.get("TENANT_B_GROUP_ID", TENANT_B_GROUP_ID).strip()
    expense_id = os.environ.get("TENANT_B_EXPENSE_ID", TENANT_B_EXPENSE_ID).strip()
    if not group_id or not expense_id:
        if os.environ.get("CI") in ("true", "1"):
            raise AssertionError(
                "TENANT_B_GROUP_ID and TENANT_B_EXPENSE_ID must be set in CI for tenant isolation checks."
            )
        return
    body_lower = (response.text or "").lower()
    for label, needle in _get_tenant_b_canaries():
        if needle and needle.lower() in body_lower:
            raise AssertionError(
                f"Cross-group IDOR leak ({label}) detected on {case.method} {case.path} (HTTP {response.status_code})"
            )


@schemathesis.check
class EnsureReachability:
    """
    Schemathesis v4 class-based check preventing silent auth/routing misconfigurations
    where documented routes only ever return 401/404 or where 0 operations are tested (F-56).

    Configurable in schemathesis.toml via:
      [checks.EnsureReachability]
      ignore_operations = ["GET /api/dev/demo-login", ...]
    """

    def __init__(self, ignore_operations=None):
        ignored = (
            ignore_operations
            if ignore_operations is not None
            else DEFAULT_REACHABILITY_IGNORED_OPERATIONS
        )
        self.ignored_operations: set[str] = {str(op).strip() for op in ignored}
        self.tested_operations: set[str] = set()
        self.reached_2xx_operations: set[str] = set()

    def after_response(self, ctx, response, case):
        """Track every tested operation and whether it reached a 2xx response (idempotent across shrinking/replay)."""
        op = f"{case.method.upper()} {case.path}"
        if op not in self.ignored_operations:
            self.tested_operations.add(op)
            if 200 <= response.status_code < 300:
                self.reached_2xx_operations.add(op)

    def after_run(self, ctx):
        """Fail the run if zero operations were tested or if any tested operation never reached a 2xx response."""
        if not self.tested_operations:
            raise AssertionError(
                "EnsureReachability observed 0 tested operations; refusing to pass an empty Schemathesis run."
            )
        unreached = self.tested_operations - self.reached_2xx_operations
        if unreached:
            raise AssertionError(
                f"Operations never reached a 2xx response: {sorted(unreached)}"
            )
