#!/usr/bin/env python3
"""Unit tests for verifications/tier2/db-explain-hypopg.py."""

from __future__ import annotations

import importlib.util
from pathlib import Path
import sys
import unittest


def _load_module():
    module_path = Path(__file__).resolve().parent / "db-explain-hypopg.py"
    spec = importlib.util.spec_from_file_location("db_explain_hypopg", module_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["db_explain_hypopg"] = module
    spec.loader.exec_module(module)
    return module


mod = _load_module()


class FakeCursor:
    def __init__(self, conn: "FakeConnection"):
        self.conn = conn
        self._last_result = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, sql: str, params=None):
        self.conn.executed.append((sql, params))
        self._last_result = self.conn.resolve(sql, params)

    def fetchone(self):
        return self._last_result

    def fetchall(self):
        return self._last_result


class FakeConnection:
    def __init__(
        self,
        *,
        auth_uid_result=(True,),
        baseline_cost: float = 1200.0,
        hyp_cost: float = 45.0,
        hyp_name: str = "<12345>btree_expenses_group_id_expense_date",
        fail_on_hyp_explain: bool = False,
        fail_on_second_auth: bool = False,
    ):
        self.executed: list[tuple[str, object]] = []
        self.auth_uid_result = auth_uid_result
        self.baseline_cost = baseline_cost
        self.hyp_cost = hyp_cost
        self.hyp_name = hyp_name
        self.fail_on_hyp_explain = fail_on_hyp_explain
        self.fail_on_second_auth = fail_on_second_auth
        self._hyp_active = False
        self._auth_calls = 0

    def cursor(self):
        return FakeCursor(self)

    def resolve(self, sql: str, params=None):
        normalized = sql.strip()
        if normalized == "SELECT version()":
            return ("PostgreSQL 17.4 (Supabase)",)
        if "FROM pg_settings" in normalized:
            return [("shared_buffers", "128MB", "8kB")]
        if "FROM pg_stat_statements" in normalized:
            return [("SELECT 1", 10, 0.42, 10)]
        if normalized.startswith("SELECT auth.uid() ="):
            self._auth_calls += 1
            if self.fail_on_second_auth and self._auth_calls >= 2:
                return (False,)
            return self.auth_uid_result
        if normalized.startswith("SELECT indexrelid, indexname FROM hypopg_create_index"):
            self._hyp_active = True
            return (12345, self.hyp_name)
        if normalized == "SELECT hypopg_reset()":
            self._hyp_active = False
            return (None,)
        if normalized.startswith("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)"):
            return (
                [
                    {
                        "Planning Time": 0.35,
                        "Execution Time": 4.25,
                        "Plan": {
                            "Node Type": "Limit",
                            "Actual Rows": 50,
                            "Total Cost": self.baseline_cost,
                            "Shared Hit Blocks": 120,
                            "Shared Read Blocks": 4,
                            "Plans": [
                                {
                                    "Node Type": "Index Only Scan",
                                    "Actual Rows": 50,
                                    "Shared Hit Blocks": 80,
                                    "Shared Read Blocks": 2,
                                    "Heap Fetches": 0,
                                }
                            ],
                        },
                    }
                ],
            )
        if normalized.startswith("EXPLAIN (FORMAT JSON)"):
            if self._hyp_active:
                if self.fail_on_hyp_explain:
                    raise RuntimeError("Simulated planner failure during hypopg explain")
                return (
                    [
                        {
                            "Plan": {
                                "Node Type": "Index Scan",
                                "Index Name": self.hyp_name,
                                "Total Cost": self.hyp_cost,
                            }
                        }
                    ],
                )
            return (
                [
                    {
                        "Plan": {
                            "Node Type": "Seq Scan",
                            "Total Cost": self.baseline_cost,
                        }
                    }
                ],
            )
        return None


class TestJwtImpersonation(unittest.TestCase):
    def test_build_impersonation_statements_exact_sql(self):
        uid = "11111111-1111-4111-8111-111111111101"
        set_role, set_claims, assert_uid = mod.build_impersonation_statements(uid)

        self.assertEqual(set_role, "SET LOCAL ROLE authenticated")
        self.assertEqual(
            set_claims,
            'SET LOCAL request.jwt.claims = \'{"sub":"11111111-1111-4111-8111-111111111101","role":"authenticated"}\'',
        )
        self.assertEqual(
            assert_uid,
            "SELECT auth.uid() = '11111111-1111-4111-8111-111111111101'::uuid",
        )

    def test_validate_uuid_rejects_injection_and_invalid_values(self):
        for bad in ("", "   ", "not-a-uuid", "11111111-1111-4111-8111-111111111101'; DROP TABLE public.users;--"):
            with self.assertRaises(ValueError):
                mod.validate_uuid(bad)

    def test_execute_as_authenticated_user_wraps_in_rolled_back_tx(self):
        conn = FakeConnection(auth_uid_result=(True,))
        uid = mod.DEFAULT_SEEDED_USER_ID
        called = []

        result = mod.execute_as_authenticated_user(
            conn,
            uid,
            lambda cur: (called.append(True), "ok")[1],
        )

        self.assertEqual(result, "ok")
        self.assertEqual(called, [True])
        sqls = [sql for sql, _ in conn.executed]
        self.assertEqual(
            sqls,
            [
                "BEGIN",
                "SET LOCAL ROLE authenticated",
                f'SET LOCAL request.jwt.claims = \'{{"sub":"{uid}","role":"authenticated"}}\'',
                f"SELECT auth.uid() = '{uid}'::uuid",
                "ROLLBACK",
            ],
        )

    def test_auth_uid_null_fails_fast_and_rolls_back(self):
        conn = FakeConnection(auth_uid_result=(None,))
        callback_ran = False

        def _cb(_cur):
            nonlocal callback_ran
            callback_ran = True

        with self.assertRaises(mod.AuthImpersonationError):
            mod.execute_as_authenticated_user(conn, mod.DEFAULT_SEEDED_USER_ID, _cb)

        self.assertFalse(callback_ran)
        sqls = [sql for sql, _ in conn.executed]
        self.assertEqual(sqls[0], "BEGIN")
        self.assertEqual(sqls[-1], "ROLLBACK")

    def test_auth_uid_mismatch_fails_fast_and_rolls_back(self):
        conn = FakeConnection(auth_uid_result=(False,))
        callback_ran = False

        def _cb(_cur):
            nonlocal callback_ran
            callback_ran = True

        with self.assertRaises(mod.AuthImpersonationError):
            mod.execute_as_authenticated_user(conn, mod.DEFAULT_SEEDED_USER_ID, _cb)

        self.assertFalse(callback_ran)
        sqls = [sql for sql, _ in conn.executed]
        self.assertEqual(sqls[0], "BEGIN")
        self.assertEqual(sqls[-1], "ROLLBACK")

    def test_auth_uid_empty_row_fails_fast_and_rolls_back(self):
        conn = FakeConnection(auth_uid_result=None)
        with self.assertRaises(mod.AuthImpersonationError):
            mod.execute_as_authenticated_user(
                conn, mod.DEFAULT_SEEDED_USER_ID, lambda _cur: None
            )
        self.assertEqual(conn.executed[-1][0], "ROLLBACK")


class TestTwoStepExplainAndHypoPG(unittest.TestCase):
    def test_step1_collect_grounded_context_uses_explain_analyze_buffers(self):
        conn = FakeConnection(auth_uid_result=(True,))
        query = mod.LEDGERSPLIT_HOT_QUERIES["group_active_expenses"]

        ctx = mod.collect_grounded_context(conn, query, user_id=mod.DEFAULT_SEEDED_USER_ID)

        self.assertEqual(ctx["impersonated_user_id"], mod.DEFAULT_SEEDED_USER_ID)
        self.assertEqual(ctx["explain_analyze_summary"]["execution_time_ms"], 4.25)
        self.assertEqual(ctx["explain_analyze_summary"]["shared_hit_blocks"], 200)
        self.assertEqual(ctx["explain_analyze_summary"]["shared_read_blocks"], 6)
        self.assertEqual(ctx["explain_analyze_summary"]["heap_fetches"], 0)

        explain_calls = [sql for sql, _ in conn.executed if sql.startswith("EXPLAIN")]
        self.assertEqual(len(explain_calls), 1)
        self.assertTrue(explain_calls[0].startswith("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "))

    def test_step2_hypopg_strictly_uses_non_analyze_explain_and_impersonates(self):
        conn = FakeConnection(auth_uid_result=(True,), baseline_cost=1000.0, hyp_cost=50.0)
        query = mod.LEDGERSPLIT_HOT_QUERIES["group_active_expenses"]
        ddl = "CREATE INDEX ON expenses (group_id, expense_date DESC)"

        result = mod.validate_index_with_hypopg(
            conn, query, ddl, user_id=mod.DEFAULT_SEEDED_USER_ID
        )

        self.assertEqual(result["status"], "PLANNER_VALIDATED")
        self.assertTrue(result["index_chosen"])
        self.assertEqual(result["baseline_cost"], 1000.0)
        self.assertEqual(result["hypothetical_cost"], 50.0)
        self.assertEqual(result["cost_reduction_pct"], 95.0)
        self.assertEqual(
            result["safe_production_ddl"],
            "CREATE INDEX CONCURRENTLY ON expenses (group_id, expense_date DESC)",
        )

        sqls = [sql for sql, _ in conn.executed]
        explain_calls = [sql for sql in sqls if sql.startswith("EXPLAIN")]
        self.assertEqual(len(explain_calls), 2)
        for call in explain_calls:
            self.assertTrue(call.startswith("EXPLAIN (FORMAT JSON) "))
            self.assertNotIn("ANALYZE", call.upper())

        # Both baseline and hypothetical EXPLAIN calls must be wrapped in authenticated transactions
        self.assertEqual(sqls.count("BEGIN"), 2)
        self.assertEqual(sqls.count("SET LOCAL ROLE authenticated"), 2)
        self.assertEqual(sqls.count("ROLLBACK"), 2)
        # hypopg_create_index must happen between the two EXPLAIN calls, followed by hypopg_reset()
        create_idx_pos = next(
            i for i, sql in enumerate(sqls) if "hypopg_create_index" in sql
        )
        reset_pos = next(i for i, sql in enumerate(sqls) if sql == "SELECT hypopg_reset()")
        first_explain_pos = sqls.index(explain_calls[0])
        second_explain_pos = len(sqls) - 1 - sqls[::-1].index(explain_calls[1])
        self.assertLess(first_explain_pos, create_idx_pos)
        self.assertLess(create_idx_pos, second_explain_pos)
        self.assertLess(second_explain_pos, reset_pos)

    def test_hypopg_resets_even_when_hypothetical_explain_fails(self):
        conn = FakeConnection(auth_uid_result=(True,), fail_on_hyp_explain=True)
        query = mod.LEDGERSPLIT_HOT_QUERIES["group_confirmed_settlements"]
        ddl = "CREATE INDEX ON settlements (group_id, status, settled_at DESC)"

        with self.assertRaises(RuntimeError):
            mod.validate_index_with_hypopg(
                conn, query, ddl, user_id=mod.DEFAULT_SEEDED_USER_ID
            )

        sqls = [sql for sql, _ in conn.executed]
        self.assertEqual(sqls[-1], "SELECT hypopg_reset()")
        self.assertEqual(sqls.count("ROLLBACK"), 2)

    def test_hypopg_resets_even_when_second_auth_uid_assertion_fails(self):
        conn = FakeConnection(auth_uid_result=(True,), fail_on_second_auth=True)
        query = mod.LEDGERSPLIT_HOT_QUERIES["user_active_memberships"]
        ddl = "CREATE INDEX ON group_members (user_id, status, group_id)"

        with self.assertRaises(mod.AuthImpersonationError):
            mod.validate_index_with_hypopg(
                conn, query, ddl, user_id=mod.DEFAULT_SEEDED_USER_ID
            )

        sqls = [sql for sql, _ in conn.executed]
        self.assertEqual(sqls[-1], "SELECT hypopg_reset()")
        self.assertEqual(sqls.count("ROLLBACK"), 2)

    def test_rejects_unsafe_index_ddl_and_dml_queries(self):
        conn = FakeConnection(auth_uid_result=(True,))
        query = mod.LEDGERSPLIT_HOT_QUERIES["group_active_expenses"]

        res = mod.validate_index_with_hypopg(
            conn,
            query,
            "CREATE INDEX ON expenses (group_id); DROP TABLE public.expenses",
        )
        self.assertEqual(res["status"], "REJECTED_UNSAFE_DDL")
        self.assertEqual(conn.executed, [])

        with self.assertRaises(ValueError):
            mod.run_explain_plan_only(conn, "DELETE FROM public.expenses")


if __name__ == "__main__":
    unittest.main()
