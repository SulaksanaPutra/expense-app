#!/usr/bin/env python3
"""Unit tests for verifications/tier1/db/check-migration-policy.py (C-20..C-24)."""

from __future__ import annotations

import importlib.util
from pathlib import Path
import sys
import unittest


def _load_module():
    module_path = Path(__file__).resolve().parents[1] / "db" / "check-migration-policy.py"
    spec = importlib.util.spec_from_file_location("check_migration_policy", module_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["check_migration_policy"] = module
    spec.loader.exec_module(module)
    return module


mod = _load_module()


class TestMigrationPolicy(unittest.TestCase):
    def test_allows_safe_migrations_and_ignores_comments_and_strings(self):
        safe_sql = """
        -- Do not run DROP SCHEMA public CASCADE or GRANT ALL TO anon
        /* ALTER TABLE public.expenses DISABLE ROW LEVEL SECURITY; */
        CREATE TABLE public.audit_notes (
            id uuid PRIMARY KEY,
            note text DEFAULT 'DELETE FROM public.expenses'
        );
        ALTER TABLE public.audit_notes ENABLE ROW LEVEL SECURITY;
        UPDATE public.expenses SET is_locked = true WHERE expense_date < '2026-01-01';
        DELETE FROM public.audit_notes WHERE id = '00000000-0000-4000-8000-000000000001';
        """
        self.assertEqual(mod.check_migration_sql(safe_sql, force_fallback=True), [])
        self.assertEqual(mod.check_migration_sql(safe_sql), [])

    def test_blocks_forbidden_statements(self):
        cases = [
            ("DROP SCHEMA public CASCADE;", "no-drop-schema-cascade"),
            ("UPDATE public.expenses SET amount_cents = 0;", "no-unbounded-update"),
            ("DELETE FROM public.expenses;", "no-unbounded-delete"),
            ("ALTER TABLE public.expenses DISABLE ROW LEVEL SECURITY;", "no-disable-rls"),
            ("GRANT SELECT, INSERT ON public.expenses TO anon;", "no-grant-to-anon"),
        ]
        for sql, expected_rule in cases:
            violations_fb = mod.check_migration_sql(sql, force_fallback=True)
            self.assertTrue(
                any(v["rule"] == expected_rule for v in violations_fb),
                f"Fallback failed to catch {expected_rule} for: {sql}",
            )
            violations = mod.check_migration_sql(sql)
            self.assertTrue(
                any(v["rule"] == expected_rule for v in violations),
                f"Primary parser failed to catch {expected_rule} for: {sql}",
            )


    def test_ignores_escape_strings_and_blocks_do_block_and_default_priv_bypasses(self):
        safe_escape_sql = r"""
        CREATE TABLE public.audit_notes (
            id uuid PRIMARY KEY,
            note text DEFAULT E'it\'s safe: DROP SCHEMA public CASCADE; GRANT ALL TO anon; ALTER TABLE x DISABLE ROW LEVEL SECURITY'
        );
        ALTER TABLE public.audit_notes ENABLE ROW LEVEL SECURITY;
        """
        self.assertEqual(mod.check_migration_sql(safe_escape_sql, force_fallback=True), [])
        self.assertEqual(mod.check_migration_sql(safe_escape_sql), [])

        bypass_cases = [
            (
                "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;",
                "no-grant-to-anon",
            ),
            (
                "DO $$ BEGIN ALTER TABLE public.expenses DISABLE ROW LEVEL SECURITY; END $$;",
                "no-disable-rls",
            ),
            (
                "DO $$ BEGIN EXECUTE 'DROP SCHEMA public CASCADE'; END $$;",
                "no-drop-schema-cascade",
            ),
            (
                "DO $$ BEGIN DELETE FROM public.expenses; END $$;",
                "no-unbounded-delete",
            ),
        ]
        for sql, expected_rule in bypass_cases:
            violations_fb = mod.check_migration_sql(sql, force_fallback=True)
            self.assertTrue(
                any(v["rule"] == expected_rule for v in violations_fb),
                f"Fallback failed to catch {expected_rule} for: {sql}",
            )
            violations = mod.check_migration_sql(sql)
            self.assertTrue(
                any(v["rule"] == expected_rule for v in violations),
                f"Primary parser failed to catch {expected_rule} for: {sql}",
            )



    def test_v5_blocks_grant_and_default_privileges_to_public(self):
        cases = [
            ("GRANT SELECT ON public.expenses TO PUBLIC;", "no-grant-to-anon"),
            ("GRANT ALL PRIVILEGES ON TABLE public.expenses TO public;", "no-grant-to-anon"),
            ("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO PUBLIC;", "no-grant-to-anon"),
        ]
        for sql, expected_rule in cases:
            violations_fb = mod.check_migration_sql(sql, force_fallback=True)
            self.assertTrue(
                any(v["rule"] == expected_rule for v in violations_fb),
                f"Fallback failed to catch {expected_rule} for: {sql}",
            )
            violations = mod.check_migration_sql(sql)
            self.assertTrue(
                any(v["rule"] == expected_rule for v in violations),
                f"Primary parser failed to catch {expected_rule} for: {sql}",
            )

if __name__ == "__main__":
    unittest.main()
