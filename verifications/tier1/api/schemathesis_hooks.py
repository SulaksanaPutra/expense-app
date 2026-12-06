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

TENANT_B_GROUP_ID = os.environ.get(
    "TENANT_B_GROUP_ID", "00000000-0000-4000-8000-0000000000b2"
)
TENANT_B_EXPENSE_ID = os.environ.get(
    "TENANT_B_EXPENSE_ID", "00000000-0000-4000-8000-0000000000e2"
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
    """SEC-02: Requests authenticated as Tenant A must never return Tenant B group/expense records."""
    if response.status_code < 300:
        body = response.text
        if TENANT_B_GROUP_ID and TENANT_B_GROUP_ID in body:
            raise AssertionError(
                f"Cross-group IDOR leak (Tenant B group ID) detected on {case.method} {case.path}"
            )
        if TENANT_B_EXPENSE_ID and TENANT_B_EXPENSE_ID in body:
            raise AssertionError(
                f"Cross-group IDOR leak (Tenant B expense ID) detected on {case.method} {case.path}"
            )


@schemathesis.check
class EnsureReachability:
    """Prevents silent auth/routing misconfigurations where documented routes only return 401/404."""

    def __init__(self, *, ignore_operations: list[str] | None = None):
        self.ignored = set(ignore_operations or [])
        self.tested: set[str] = set()
        self.reached_2xx: set[str] = set()

    def after_response(self, ctx, response, case):
        op = f"{case.method.upper()} {case.path}"
        if op not in self.ignored:
            self.tested.add(op)
            if 200 <= response.status_code < 300:
                self.reached_2xx.add(op)

    def after_run(self, ctx):
        unreached = self.tested - self.reached_2xx
        if unreached:
            raise AssertionError(
                f"Operations never reached a 2xx response: {sorted(unreached)}"
            )
