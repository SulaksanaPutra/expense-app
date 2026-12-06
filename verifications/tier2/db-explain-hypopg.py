#!/usr/bin/env python3
"""
Tier 2 Grounded PostgreSQL 17 Performance Audit for LedgerSplit.

Workflow:
1. Capture PostgreSQL version, non-default pg_settings, top pg_stat_statements
   rows, and real EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) plans for LedgerSplit's
   hot queries (expenses, settlements, group_members) on an ANALYZEd staging DB.
2. Hypothesize candidate B-tree CREATE INDEX statements ONLY (never auto-applied).
3. Validate each candidate safely in session memory via hypopg_create_index(),
   comparing baseline vs hypothetical planner Total Cost, and always rolling back
   and resetting via hypopg_reset() in a finally block.
4. Emit advisory CREATE INDEX CONCURRENTLY proposals with explicit HypoPG caveats.
"""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Callable

ALLOWED_INDEX_RE = re.compile(
    r"^CREATE\s+INDEX\s+ON\s+[a-z_][a-z0-9_]*\s*\(\s*[a-z_][a-z0-9_]*"
    r"(\s+(ASC|DESC))?(\s*,\s*[a-z_][a-z0-9_]*(\s+(ASC|DESC))?)*\s*\)$",
    re.IGNORECASE,
)

SELECT_START_RE = re.compile(r"^\s*SELECT\b", re.IGNORECASE)
DISALLOWED_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|CALL|DO)\b",
    re.IGNORECASE,
)

# Canonical LedgerSplit hot queries grounded in public.expenses, public.settlements,
# and public.group_members (from src/types/database.ts & docs/domain-model.md).
LEDGERSPLIT_HOT_QUERIES: dict[str, str] = {
    "group_active_expenses": (
        "SELECT id, group_id, paid_by, amount_cents, currency, split_method, "
        "split_breakdown, expense_date, is_locked "
        "FROM public.expenses "
        "WHERE group_id = '00000000-0000-0000-0000-000000000001' "
        "AND deleted_at IS NULL "
        "ORDER BY expense_date DESC LIMIT 50"
    ),
    "group_confirmed_settlements": (
        "SELECT id, group_id, payer_id, recipient_id, amount_cents, status, settled_at "
        "FROM public.settlements "
        "WHERE group_id = '00000000-0000-0000-0000-000000000001' "
        "AND status = 'CONFIRMED' "
        "ORDER BY settled_at DESC LIMIT 50"
    ),
    "user_active_memberships": (
        "SELECT group_id, user_id, role, status, share_percentage, share_units "
        "FROM public.group_members "
        "WHERE user_id = '00000000-0000-0000-0000-000000000002' "
        "AND status = 'ACTIVE'"
    ),
}

DEFAULT_HYPOTHESIS_CANDIDATES: dict[str, list[str]] = {
    "group_active_expenses": [
        "CREATE INDEX ON expenses (group_id, expense_date DESC)",
        "CREATE INDEX ON expenses (group_id, deleted_at, expense_date DESC)",
    ],
    "group_confirmed_settlements": [
        "CREATE INDEX ON settlements (group_id, status, settled_at DESC)",
    ],
    "user_active_memberships": [
        "CREATE INDEX ON group_members (user_id, status, group_id)",
    ],
}

HYPOPG_CAVEATS: list[str] = [
    "HypoPG models B-tree indexes fully (and partial BRIN/hash), not GIN/GiST/SP-GiST.",
    "Planner cost drops confirm planner selection under current pg_statistic, not guaranteed heap-fetch wall-clock speed.",
    "Verify visibility-map/index-only behavior on a staging replica before human CREATE INDEX CONCURRENTLY.",
]


def is_safe_index_ddl(candidate_ddl: str) -> bool:
    """Enforces strict B-tree CREATE INDEX whitelist to block arbitrary SQL/DDL."""
    cleaned = candidate_ddl.strip().rstrip(";")
    return bool(ALLOWED_INDEX_RE.match(cleaned))


def is_safe_select_query(query_sql: str) -> bool:
    """Validates that query_sql is a single read-only SELECT statement (no DML/DDL)."""
    if not isinstance(query_sql, str):
        return False
    cleaned = query_sql.strip().rstrip(";").strip()
    if not cleaned or ";" in cleaned:
        return False
    if not SELECT_START_RE.match(cleaned):
        return False
    if DISALLOWED_SQL_RE.search(cleaned):
        return False
    return True


def _require_safe_select(query_sql: str) -> str:
    if not is_safe_select_query(query_sql):
        raise ValueError(
            "query_sql must be a single read-only SELECT statement without DML/DDL."
        )
    return query_sql.strip().rstrip(";")


def collect_grounded_context(conn, query_sql: str) -> dict:
    """Captures deterministic PG17 runtime metadata and EXPLAIN (ANALYZE, BUFFERS)."""
    safe_sql = _require_safe_select(query_sql)
    with conn.cursor() as cur:
        cur.execute("SELECT version()")
        pg_version = cur.fetchone()[0]
        cur.execute(
            "SELECT name, setting, unit FROM pg_settings "
            "WHERE source NOT IN ('default', 'override') ORDER BY name"
        )
        non_default_settings = [
            dict(zip(("name", "setting", "unit"), row)) for row in cur.fetchall()
        ]
        cur.execute(
            "SELECT query, calls, round(mean_exec_time::numeric, 2), rows "
            "FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10"
        )
        top_queries = [
            dict(zip(("query", "calls", "mean_exec_ms", "rows"), row))
            for row in cur.fetchall()
        ]
        cur.execute(f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {safe_sql}")
        actual_plan = cur.fetchone()[0][0]
    return {
        "pg_version": pg_version,
        "non_default_settings": non_default_settings,
        "top_pg_stat_statements": top_queries,
        "explain_analyze_buffers": actual_plan,
    }


def validate_index_with_hypopg(conn, query_sql: str, candidate_ddl: str) -> dict:
    """Tests a candidate index strictly in session memory via HypoPG and always resets."""
    safe_sql = _require_safe_select(query_sql)
    cleaned = candidate_ddl.strip().rstrip(";")
    if not is_safe_index_ddl(cleaned):
        return {
            "candidate": candidate_ddl,
            "status": "REJECTED_UNSAFE_DDL",
        }

    with conn.cursor() as cur:
        cur.execute(f"EXPLAIN (FORMAT JSON) {safe_sql}")
        base_cost = float(cur.fetchone()[0][0]["Plan"]["Total Cost"])

        cur.execute("SELECT indexrelid, indexname FROM hypopg_create_index(%s)", (cleaned,))
        _, hyp_name = cur.fetchone()
        try:
            cur.execute(f"EXPLAIN (FORMAT JSON) {safe_sql}")
            new_plan = cur.fetchone()[0][0]["Plan"]
            new_cost = float(new_plan["Total Cost"])
            index_chosen = hyp_name in json.dumps(new_plan)
            reduction_pct = (
                round((1.0 - (new_cost / base_cost)) * 100.0, 1)
                if base_cost > 0
                else 0.0
            )
            return {
                "candidate": cleaned,
                "status": (
                    "PLANNER_VALIDATED"
                    if index_chosen and reduction_pct >= 25.0
                    else "NOT_CHOSEN_OR_NEGLIGIBLE"
                ),
                "index_chosen": index_chosen,
                "baseline_cost": base_cost,
                "hypothetical_cost": new_cost,
                "cost_reduction_pct": reduction_pct,
                "safe_production_ddl": re.sub(
                    r"^CREATE\s+INDEX",
                    "CREATE INDEX CONCURRENTLY",
                    cleaned,
                    count=1,
                    flags=re.IGNORECASE,
                ),
            }
        finally:
            conn.rollback()
            cur.execute("SELECT hypopg_reset()")


def run_db_audit(
    db_uri: str,
    query_sql: str,
    propose_indexes_fn: Callable[[dict], list[str]],
) -> dict:
    """Runs the full grounded Capture -> Hypothesize -> HypoPG Validate -> Report loop."""
    safe_sql = _require_safe_select(query_sql)
    import psycopg  # Lazy import so unit tests can import helpers without psycopg

    with psycopg.connect(db_uri) as conn:
        conn.read_only = True
        context = collect_grounded_context(conn, safe_sql)
        candidates = propose_indexes_fn(context)
        validations = [
            validate_index_with_hypopg(conn, safe_sql, ddl) for ddl in candidates
        ]
        return {
            "pg_version": context["pg_version"],
            "actual_execution_ms": context["explain_analyze_buffers"].get("Execution Time"),
            "hypopg_validations": validations,
            "caveats": HYPOPG_CAVEATS,
        }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="LedgerSplit Tier 2 Grounded PG17 EXPLAIN + HypoPG Audit"
    )
    parser.add_argument(
        "--db-uri",
        default=os.environ.get("STAGING_DB_RO_URI", ""),
        help="Read-only PostgreSQL 17 staging URI (verifier_ro).",
    )
    parser.add_argument(
        "--output",
        default=os.environ.get("OUTPUT_PATH") or "reports/tier2-db-explain-hypopg.json",
        help="Output JSON report path (defaults to OUTPUT_PATH env var or reports/tier2-db-explain-hypopg.json).",
    )
    args = parser.parse_args()

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if not args.db_uri:
        report = {
            "status": "UNKNOWN_NEEDS_HUMAN",
            "rationale": "STAGING_DB_RO_URI not provided; skipped live EXPLAIN/HypoPG capture.",
            "queries": list(LEDGERSPLIT_HOT_QUERIES.keys()),
            "caveats": HYPOPG_CAVEATS,
        }
        out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0

    results = {}
    for name, sql in LEDGERSPLIT_HOT_QUERIES.items():
        candidates = DEFAULT_HYPOTHESIS_CANDIDATES.get(name, [])
        results[name] = run_db_audit(args.db_uri, sql, lambda _ctx, c=candidates: c)

    report = {
        "status": "COMPLETED",
        "results": results,
        "caveats": HYPOPG_CAVEATS,
    }
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
