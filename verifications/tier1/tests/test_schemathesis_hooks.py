#!/usr/bin/env python3
"""Unit tests for verifications/tier1/api/schemathesis_hooks.py (C-18)."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest


def _load_module():
    module_path = Path(__file__).resolve().parents[1] / "api" / "schemathesis_hooks.py"
    spec = importlib.util.spec_from_file_location("schemathesis_hooks", module_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["schemathesis_hooks"] = module
    spec.loader.exec_module(module)
    return module


mod = _load_module()


def _make_case(method="GET", path="/api/expenses"):
    return SimpleNamespace(method=method, path=path, headers={})


def _make_response(status_code=200, text="{}"):
    return SimpleNamespace(status_code=status_code, text=text)


class TestSchemathesisHooks(unittest.TestCase):
    def test_no_internals_scans_200_ok_responses_for_leaks(self):
        case = _make_case()
        # 200 OK leaking V8 stack frame
        with self.assertRaises(AssertionError):
            mod.no_internals_in_errors(
                None,
                _make_response(200, '{"debug": "at createExpense (/app/src/controllers/expense.ts:42:11)"}'),
                case,
            )
        # 200 OK leaking raw Postgres error
        with self.assertRaises(AssertionError):
            mod.no_internals_in_errors(
                None,
                _make_response(200, 'relation "public.expenses" does not exist'),
                case,
            )
        # 200 OK leaking raw JWT token
        with self.assertRaises(AssertionError):
            mod.no_internals_in_errors(
                None,
                _make_response(
                    200,
                    '{"token":"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"}',
                ),
                case,
            )
        # Clean 200 OK passes
        mod.no_internals_in_errors(None, _make_response(200, '{"ok": true}'), case)

    def test_tenant_isolation_case_insensitive_and_non_uuid_canaries(self):
        prev = {k: os.environ.get(k) for k in ("TENANT_B_GROUP_ID", "TENANT_B_EXPENSE_ID", "TENANT_B_EMAIL", "TENANT_B_TITLE")}
        try:
            os.environ["TENANT_B_GROUP_ID"] = "B0000000-0000-4000-8000-000000000099"
            os.environ["TENANT_B_EXPENSE_ID"] = "E0000000-0000-4000-8000-000000000099"
            os.environ["TENANT_B_EMAIL"] = "victim.tenantb@example.com"
            os.environ["TENANT_B_TITLE"] = "Secret TenantB Retreat"

            # Lowercase UUID leak caught
            with self.assertRaises(AssertionError):
                mod.check_tenant_isolation(
                    None,
                    _make_response(200, '{"group":"b0000000-0000-4000-8000-000000000099"}'),
                    _make_case(),
                )
            # Non-UUID email canary leak caught (case-insensitive)
            with self.assertRaises(AssertionError):
                mod.check_tenant_isolation(
                    None,
                    _make_response(200, '{"owner":"VICTIM.TENANTB@EXAMPLE.COM"}'),
                    _make_case(),
                )
            # Clean Tenant A payload passes
            mod.check_tenant_isolation(None, _make_response(200, '{"title":"Team Lunch"}'), _make_case())
        finally:
            for k, v in prev.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_ensure_reachability_fails_closed_on_zero_tested_operations(self):
        check = mod.EnsureReachability()
        with self.assertRaises(AssertionError):
            check.after_run(None)

        check.after_response(None, _make_response(200), _make_case("GET", "/api/expenses"))
        check.after_run(None)


if __name__ == "__main__":
    unittest.main()
