"""
verifications/tier1/api/schemathesis_hooks.py

Protected Tier 1 Schemathesis v4 hooks and custom invariant checks for LedgerSplit.
Load in CI via:
  SCHEMATHESIS_HOOKS=verifications/tier1/api/schemathesis_hooks.py
"""

import os
import uuid
import schemathesis

LEAK_MARKERS = (
    "traceback (most recent call last)",
    "syntax error at or near",
    "pgrst",
    "postgrest",
    "supabase_service_role_key",
    "postgres://",
    "postgresql://",
    "/node_modules/",
    "/working_dir/",
    "at nextresponse.",
    "econnrefused",
)

TENANT_B_GROUP_ID = os.environ.get("TENANT_B_GROUP_ID", "").strip()
TENANT_B_EXPENSE_ID = os.environ.get("TENANT_B_EXPENSE_ID", "").strip()
REACHABILITY_IGNORED_OPERATIONS = {
    "GET /api/dev/demo-login",
    "GET /api/cron/cycle-reset",
    "POST /api/cron/cycle-reset",
    "DELETE /api/account",
}
_tested_operations: set[str] = set()
_reached_2xx_operations: set[str] = set()


@schemathesis.hook
def before_call(ctx, case, kwargs):
    """Inject correlation and idempotency headers on every outbound request."""
    case.headers = case.headers or {}
    case.headers["X-Correlation-ID"] = f"st-{uuid.uuid4()}"
    if case.method in ("POST", "PUT", "PATCH") and "Idempotency-Key" not in case.headers:
        case.headers["Idempotency-Key"] = f"idem-{uuid.uuid4()}"


@schemathesis.check
def no_internals_in_errors(ctx, response, case):
    """API-02: 4xx/5xx responses must never leak stack traces, Postgres/Supabase internals, or paths."""
    if response.status_code >= 400:
        body_lower = response.text.lower()
        for marker in LEAK_MARKERS:
            if marker in body_lower:
                raise AssertionError(
                    f"Error response on {case.method} {case.path} leaked internal marker: {marker!r}"
                )


@schemathesis.check
def check_tenant_isolation(ctx, response, case):
    """SEC-02: Requests authenticated as Tenant A must never return Tenant B group/expense records (including in error bodies)."""
    if not TENANT_B_GROUP_ID or not TENANT_B_EXPENSE_ID:
        if os.environ.get("CI") in ("true", "1"):
            raise AssertionError(
                "TENANT_B_GROUP_ID and TENANT_B_EXPENSE_ID must be set in CI for tenant isolation checks."
            )
        return
    body = response.text
    if TENANT_B_GROUP_ID in body:
        raise AssertionError(
            f"Cross-group IDOR leak (Tenant B group ID) detected on {case.method} {case.path} (HTTP {response.status_code})"
        )
    if TENANT_B_EXPENSE_ID in body:
        raise AssertionError(
            f"Cross-group IDOR leak (Tenant B expense ID) detected on {case.method} {case.path} (HTTP {response.status_code})"
        )


@schemathesis.hook
def after_call(ctx, case, response):
    """Track every tested operation and whether it ever reached a 2xx response."""
    op = f"{case.method.upper()} {case.path}"
    if op not in REACHABILITY_IGNORED_OPERATIONS:
        _tested_operations.add(op)
        if 200 <= response.status_code < 300:
            _reached_2xx_operations.add(op)


@schemathesis.hook
def after_run(ctx):
    """Prevents silent auth/routing misconfigurations where documented routes only return 401/404."""
    unreached = _tested_operations - _reached_2xx_operations
    if unreached:
        raise AssertionError(
            f"Operations never reached a 2xx response: {sorted(unreached)}"
        )
