#!/usr/bin/env python3
"""
Tier 2 Grounded PostgreSQL 17 Performance Audit for LedgerSplit.

4-Layer Sandbox Hardening (Audit C-26 / SCN-31..33 / SCN-111):
1. Strict read-only SQL allowlist validator (`is_safe_select_query`):
   - Rejects comments, semicolons, dollar-quoted strings, DML/DDL, `SELECT INTO`,
     `FOR UPDATE`/`FOR SHARE`, non-`public` schema references (`auth.*`, `storage.*`,
     `pg_catalog.*`, etc.), and any function call not in the pure-SQL read-only allowlist
     (blocking `pg_terminate_backend`, `pg_sleep`, `lo_import`, `set_config`, RPCs, etc.).
2. Transaction isolation: wraps EVERY query explanation in
   `BEGIN TRANSACTION READ ONLY` + `SET LOCAL statement_timeout = '2000ms'` + `ROLLBACK`.
3. Impersonates seeded user via `SET LOCAL ROLE authenticated` + `SET LOCAL request.jwt.claims`
   and asserts `SELECT auth.uid() = '<seeded-user-uuid>'::uuid`.
4. Splits measurement into:
   (a) Optional baseline EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) only for validated safe SELECTs
       (defaults to plain EXPLAIN when `explain_only=True` for untrusted inputs).
   (b) Plain EXPLAIN (FORMAT JSON) (strictly WITHOUT ANALYZE) before and after
       `hypopg_create_index(...)`, always resetting via `hypopg_reset()` in a `finally` block.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import uuid
from pathlib import Path
from typing import Any, Callable

DEFAULT_SEEDED_USER_ID = "11111111-1111-4111-8111-111111111101"
DEFAULT_SEEDED_GROUP_ID = "b0000000-0000-4000-8000-000000000001"
DEFAULT_STATEMENT_TIMEOUT_MS = "2000ms"

ALLOWED_INDEX_RE = re.compile(
    r"^CREATE\s+INDEX\s+ON\s+(?:public\.)?[a-z_][a-z0-9_]*\s*\(\s*[a-z_][a-z0-9_]*"
    r"(\s+(ASC|DESC))?(\s*,\s*[a-z_][a-z0-9_]*(\s+(ASC|DESC))?)*\s*\)$",
    re.IGNORECASE,
)

SELECT_START_RE = re.compile(r"^\s*SELECT\b", re.IGNORECASE)
DISALLOWED_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|CALL|DO|INTO|EXECUTE|PREPARE|DEALLOCATE|LISTEN|NOTIFY|LOCK|VACUUM|ANALYZE|REINDEX|CLUSTER|CHECKPOINT|DISCARD|SET|RESET|SHOW)\b",
    re.IGNORECASE,
)
DISALLOWED_LOCKING_RE = re.compile(
    r"\bFOR\s+(?:UPDATE|NO\s+KEY\s+UPDATE|SHARE|KEY\s+SHARE)\b",
    re.IGNORECASE,
)
SQL_COMMENT_OR_DOLLAR_RE = re.compile(r"--|/\*|\*/|\$[a-zA-Z0-9_]*\$")
ESCAPE_STRING_PREFIX_RE = re.compile(r"(?:^|[^a-zA-Z0-9_$])(?:[Ee]|[Uu]&)'")
STATEMENT_TIMEOUT_RE = re.compile(r"^\d+(?:ms|s)$")

# Statically block all PostgreSQL system catalogs/views (pg_shadow, pg_authid,
# pg_roles, pg_stat_activity, pg_user, pg_settings, pg_catalog, etc.) and
# information_schema whether qualified or unqualified.
BLOCKED_SYSTEM_IDENT_RE = re.compile(
    r'(?:^|[^a-zA-Z0-9_])"?(?:pg_[a-zA-Z0-9_]+|information_schema)"?(?=$|[^a-zA-Z0-9_])',
    re.IGNORECASE,
)

# Statically block any schema-qualified access to sensitive / non-public schemas
# anywhere in the query (including comma-joins, subqueries, and ONLY clauses).
BLOCKED_SENSITIVE_SCHEMA_RE = re.compile(
    r'(?:^|[^a-zA-Z0-9_])"?(?:auth|storage|vault|pg_catalog|information_schema|pg_toast|pg_temp[a-zA-Z0-9_]*|pgsodium|realtime|extensions|supabase_functions|supabase_migrations|graphql|graphql_public|net|cron)"?\s*\.',
    re.IGNORECASE,
)

# Strict pure-SQL read-only function allowlist (blocks pg_terminate_backend,
# pg_sleep, lo_import, set_config, query_to_xml, dblink, and SECURITY DEFINER RPCs)
ALLOWED_SQL_FUNCTIONS: frozenset[str] = frozenset(
    {
        "abs",
        "array_agg",
        "avg",
        "bool_and",
        "bool_or",
        "cast",
        "ceil",
        "ceiling",
        "coalesce",
        "count",
        "date_trunc",
        "extract",
        "floor",
        "greatest",
        "jsonb_build_object",
        "least",
        "length",
        "lower",
        "max",
        "min",
        "now",
        "nullif",
        "round",
        "sum",
        "trim",
        "upper",
    }
)

SQL_KEYWORDS_BEFORE_PAREN: frozenset[str] = frozenset(
    {
        "and",
        "any",
        "all",
        "as",
        "between",
        "case",
        "distinct",
        "else",
        "exists",
        "filter",
        "from",
        "group",
        "having",
        "in",
        "is",
        "join",
        "left",
        "not",
        "on",
        "or",
        "order",
        "over",
        "partition",
        "select",
        "some",
        "then",
        "union",
        "using",
        "values",
        "when",
        "where",
    }
)

# Canonical LedgerSplit hot queries grounded in public.expenses, public.settlements,
# and public.group_members (populated by verifications/tier2/seed-scale-synthetic.sql).
LEDGERSPLIT_HOT_QUERIES: dict[str, str] = {
    "group_active_expenses": (
        "SELECT id, group_id, paid_by, amount_cents, currency, split_method, "
        "split_breakdown, expense_date, is_locked "
        "FROM public.expenses "
        f"WHERE group_id = '{DEFAULT_SEEDED_GROUP_ID}' "
        "AND deleted_at IS NULL "
        "ORDER BY expense_date DESC LIMIT 50"
    ),
    "group_confirmed_settlements": (
        "SELECT id, group_id, payer_id, recipient_id, amount_cents, status, settled_at "
        "FROM public.settlements "
        f"WHERE group_id = '{DEFAULT_SEEDED_GROUP_ID}' "
        "AND status = 'CONFIRMED' "
        "ORDER BY settled_at DESC LIMIT 50"
    ),
    "user_active_memberships": (
        "SELECT group_id, user_id, role, status, share_percentage, share_units "
        "FROM public.group_members "
        f"WHERE user_id = '{DEFAULT_SEEDED_USER_ID}' "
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
    "HypoPG is evaluated strictly via plain EXPLAIN (FORMAT JSON) without ANALYZE because PostgreSQL ignores hypothetical indexes during EXPLAIN ANALYZE.",
    "HypoPG is session-local and models btree, brin, hash, and bloom indexes only (not GIN/GiST/SP-GiST).",
    "Planner cost drops confirm planner selection under current pg_statistic, not guaranteed heap-fetch wall-clock speed.",
    "Verify visibility-map/index-only behavior after VACUUM ANALYZE before human CREATE INDEX CONCURRENTLY.",
]


class AuthImpersonationError(RuntimeError):
    """Raised when SET LOCAL request.jwt.claims / auth.uid() verification fails."""


def validate_uuid(raw_uuid: str) -> str:
    """Validates and normalizes a UUID string to prevent SQL injection in SET LOCAL."""
    if not isinstance(raw_uuid, str) or not raw_uuid.strip():
        raise ValueError("user_id must be a non-empty valid UUID string.")
    try:
        return str(uuid.UUID(raw_uuid.strip()))
    except (ValueError, AttributeError) as exc:
        raise ValueError(f"Invalid UUID for JWT impersonation: {raw_uuid!r}") from exc


def build_jwt_claims_json(user_id: str) -> str:
    """Builds deterministic compact JSON for SET LOCAL request.jwt.claims."""
    normalized = validate_uuid(user_id)
    return json.dumps(
        {"sub": normalized, "role": "authenticated"},
        separators=(",", ":"),
    )


def build_impersonation_statements(user_id: str) -> tuple[str, str, str]:
    """Returns (set_role_sql, set_claims_sql, assert_uid_sql) for authenticated RLS."""
    normalized = validate_uuid(user_id)
    claims_json = build_jwt_claims_json(normalized)
    return (
        "SET LOCAL ROLE authenticated",
        f"SET LOCAL request.jwt.claims = '{claims_json}'",
        f"SELECT auth.uid() = '{normalized}'::uuid",
    )


def is_safe_index_ddl(candidate_ddl: str) -> bool:
    """Enforces strict B-tree CREATE INDEX whitelist to block arbitrary SQL/DDL."""
    if not isinstance(candidate_ddl, str):
        return False
    cleaned = candidate_ddl.strip().rstrip(";")
    if not ALLOWED_INDEX_RE.match(cleaned):
        return False
    if BLOCKED_SYSTEM_IDENT_RE.search(cleaned):
        return False
    return True


def _strip_single_quoted_literals(sql: str) -> str:
    """Replaces single-quoted string literals with empty quotes so regexes inspect SQL tokens only."""
    return re.sub(r"'(?:''|[^'])*'", "''", sql)


def is_safe_select_query(query_sql: str) -> bool:
    """
    4-Layer Sandbox SQL Validator:
    Validates that query_sql is a single read-only SELECT statement targeting only
    the `public` schema, with no comments, semicolons, dollar quotes, escape strings,
    DML/DDL, `SELECT INTO`, row locking, PostgreSQL system catalogs (`pg_*`,
    `information_schema`), sensitive schemas (`auth.*`, `storage.*`, `vault.*`),
    or non-allowlisted function calls.
    """
    if not isinstance(query_sql, str):
        return False
    cleaned = query_sql.strip().rstrip(";").strip()
    if not cleaned or ";" in cleaned:
        return False
    if SQL_COMMENT_OR_DOLLAR_RE.search(cleaned):
        return False
    if ESCAPE_STRING_PREFIX_RE.search(cleaned):
        return False

    unquoted = _strip_single_quoted_literals(cleaned)
    # Reject unbalanced single quotes
    if unquoted.replace("''", "").count("'") != 0:
        return False

    if not SELECT_START_RE.match(unquoted):
        return False
    if DISALLOWED_SQL_RE.search(unquoted):
        return False
    if DISALLOWED_LOCKING_RE.search(unquoted):
        return False

    # Reject any PostgreSQL system catalog / sensitive table (qualified or unqualified)
    # e.g. pg_shadow, pg_authid, pg_roles, pg_stat_activity, pg_user, pg_settings,
    # pg_catalog, information_schema
    if BLOCKED_SYSTEM_IDENT_RE.search(unquoted):
        return False

    # Reject any reference to sensitive schemas anywhere (auth.*, storage.*, vault.*, etc.)
    if BLOCKED_SENSITIVE_SCHEMA_RE.search(unquoted):
        return False

    # Reject any non-public schema reference in FROM/JOIN (including ONLY and comma-joined FROM clauses)
    for match in re.finditer(
        r"\b(?:FROM|JOIN)(?:\s+ONLY)?\s+\"?([a-zA-Z_][a-zA-Z0-9_]*)\"?\s*\.\s*\"?([a-zA-Z_][a-zA-Z0-9_]*)\"?",
        unquoted,
        re.IGNORECASE,
    ):
        schema_name = match.group(1).lower()
        if schema_name != "public":
            return False

    for from_clause in re.finditer(
        r"\bFROM\s+(.*?)(?=\b(?:WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|FETCH|UNION|INTERSECT|EXCEPT|WINDOW)\b|\)|$)",
        unquoted,
        re.IGNORECASE | re.DOTALL,
    ):
        clause_body = from_clause.group(1)
        for comma_ref in re.finditer(
            r",\s*(?:ONLY\s+)?\"?([a-zA-Z_][a-zA-Z0-9_]*)\"?\s*\.\s*\"?([a-zA-Z_][a-zA-Z0-9_]*)\"?",
            clause_body,
            re.IGNORECASE,
        ):
            if comma_ref.group(1).lower() != "public":
                return False

    # Reject schema-qualified function calls (e.g. pg_catalog.lo_import(), public.my_rpc(), auth.uid())
    if re.search(
        r"\"?[a-zA-Z_][a-zA-Z0-9_]*\"?\s*\.\s*\"?[a-zA-Z_][a-zA-Z0-9_]*\"?\s*\(",
        unquoted,
    ):
        return False

    # Reject any double-quoted function identifier (blocks "query_to_xml"(...), "pg_sleep"(...), etc.)
    if re.search(r'"[^"]*"\s*\(', unquoted):
        return False

    # Enforce explicit FROM/JOIN table allowlist (public.expenses, public.settlements, public.group_members, public.groups)
    allowed_tables = {"expenses", "settlements", "group_members", "groups"}
    cte_names = {
        m.group(1).lower()
        for m in re.finditer(r"(?:\bWITH\s+(?:RECURSIVE\s+)?|,\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(", unquoted, re.IGNORECASE)
    }
    for tbl_match in re.finditer(
        r'\b(?:FROM|JOIN)(?:\s+ONLY)?\s+(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?)',
        unquoted,
        re.IGNORECASE,
    ):
        tbl_schema = (tbl_match.group(1) or "public").lower()
        tbl_name = tbl_match.group(2).lower()
        if tbl_name in cte_names:
            continue
        if tbl_schema != "public" or tbl_name not in allowed_tables:
            return False

    # Also enforce allowed_tables on comma-joined relations inside FROM clauses
    for from_clause in re.finditer(
        r"\bFROM\s+(.*?)(?=\b(?:WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|FETCH|UNION|INTERSECT|EXCEPT|WINDOW)\b|\)|$)",
        unquoted,
        re.IGNORECASE | re.DOTALL,
    ):
        for comma_tbl in re.finditer(
            r',\s*(?:ONLY\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?)',
            from_clause.group(1),
            re.IGNORECASE,
        ):
            c_schema = (comma_tbl.group(1) or "public").lower()
            c_name = comma_tbl.group(2).lower()
            if c_name in cte_names:
                continue
            if c_schema != "public" or c_name not in allowed_tables:
                return False

    # Reject non-allowlisted bare function calls (blocks pg_terminate_backend, pg_sleep, lo_import, set_config, etc.)
    for match in re.finditer(r"\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(", unquoted):
        ident = match.group(1).lower()
        if ident in SQL_KEYWORDS_BEFORE_PAREN:
            continue
        if ident not in ALLOWED_SQL_FUNCTIONS:
            return False

    return True


def _require_safe_select(query_sql: str) -> str:
    if not is_safe_select_query(query_sql):
        raise ValueError(
            "query_sql must be a single read-only public-schema SELECT statement without DML/DDL, SELECT INTO, non-public schemas, or unapproved functions."
        )
    return query_sql.strip().rstrip(";")


def build_explain_sql(query_sql: str, *, analyze: bool = False) -> str:
    """Builds either EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) or plain EXPLAIN (FORMAT JSON)."""
    safe_sql = _require_safe_select(query_sql)
    if analyze:
        normalized_hot = {q.strip().rstrip(";") for q in LEDGERSPLIT_HOT_QUERIES.values()}
        if safe_sql not in normalized_hot:
            raise ValueError(
                "EXPLAIN ANALYZE is restricted strictly to hardcoded LEDGERSPLIT_HOT_QUERIES."
            )
        return f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {safe_sql}"
    return f"EXPLAIN (FORMAT JSON) {safe_sql}"


def execute_as_authenticated_user(
    conn: Any,
    user_id: str,
    callback: Callable[[Any], Any],
    *,
    statement_timeout: str = DEFAULT_STATEMENT_TIMEOUT_MS,
) -> Any:
    """
    Executes `callback(cur)` inside a rolled-back READ ONLY transaction with a strict
    local statement_timeout, impersonating `user_id` as PostgreSQL role `authenticated`
    with JWT claims, asserting `SELECT auth.uid() = '<user_id>'::uuid` before running.
    """
    normalized = validate_uuid(user_id)
    if not isinstance(statement_timeout, str) or not STATEMENT_TIMEOUT_RE.match(statement_timeout):
        raise ValueError(f"Invalid statement_timeout value: {statement_timeout!r}")
    set_role_sql, set_claims_sql, assert_uid_sql = build_impersonation_statements(
        normalized
    )

    with conn.cursor() as cur:
        cur.execute("BEGIN TRANSACTION READ ONLY")
        try:
            cur.execute(f"SET LOCAL statement_timeout = '{statement_timeout}'")
            cur.execute(set_role_sql)
            cur.execute(set_claims_sql)
            cur.execute(assert_uid_sql)
            row = cur.fetchone()
            if not row or row[0] is not True:
                raise AuthImpersonationError(
                    f"auth.uid() assertion failed for user {normalized}: expected True, got {row!r}"
                )
            return callback(cur)
        finally:
            cur.execute("ROLLBACK")


def run_explain_analyze_buffers(
    conn: Any,
    query_sql: str,
    user_id: str = DEFAULT_SEEDED_USER_ID,
) -> dict:
    """
    Step 1: Runs EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) inside a rolled-back
    READ ONLY authenticated transaction for actual baseline timing, buffers, and visibility map.
    """
    explain_sql = build_explain_sql(query_sql, analyze=True)

    def _run(cur: Any) -> dict:
        cur.execute(explain_sql)
        return cur.fetchone()[0][0]

    return execute_as_authenticated_user(conn, user_id, _run)


def run_explain_plan_only(
    conn: Any,
    query_sql: str,
    user_id: str = DEFAULT_SEEDED_USER_ID,
) -> dict:
    """
    Step 2: Runs plain EXPLAIN (FORMAT JSON) WITHOUT ANALYZE inside a rolled-back
    READ ONLY authenticated transaction so HypoPG hypothetical indexes are evaluated safely.
    """
    explain_sql = build_explain_sql(query_sql, analyze=False)

    def _run(cur: Any) -> dict:
        cur.execute(explain_sql)
        return cur.fetchone()[0][0]

    return execute_as_authenticated_user(conn, user_id, _run)


def summarize_explain_analyze(plan_root: dict) -> dict:
    """Extracts timing, buffer hit/read totals, and Heap Fetches for visibility-map validation."""
    top_plan = plan_root.get("Plan", {}) if isinstance(plan_root, dict) else {}

    shared_hit = 0
    shared_read = 0
    heap_fetches = 0

    def _walk(node: dict) -> None:
        nonlocal shared_hit, shared_read, heap_fetches
        if not isinstance(node, dict):
            return
        shared_hit += int(node.get("Shared Hit Blocks", 0) or 0)
        shared_read += int(node.get("Shared Read Blocks", 0) or 0)
        heap_fetches += int(node.get("Heap Fetches", 0) or 0)
        for child in node.get("Plans", []) or []:
            _walk(child)

    _walk(top_plan)

    return {
        "execution_time_ms": plan_root.get("Execution Time"),
        "planning_time_ms": plan_root.get("Planning Time"),
        "node_type": top_plan.get("Node Type"),
        "actual_rows": top_plan.get("Actual Rows"),
        "shared_hit_blocks": shared_hit,
        "shared_read_blocks": shared_read,
        "heap_fetches": heap_fetches,
    }


def collect_grounded_context(
    conn: Any,
    query_sql: str,
    user_id: str = DEFAULT_SEEDED_USER_ID,
    *,
    explain_only: bool = False,
) -> dict:
    """
    Captures deterministic PG17 runtime metadata and authenticated Step 1 EXPLAIN.
    Set `explain_only=True` to force plain EXPLAIN (no ANALYZE execution).
    """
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
        top_queries: list[dict] = []
        pg_stat_statements_error: str | None = None
        try:
            cur.execute(
                "SELECT query, calls, round(mean_exec_time::numeric, 2), rows "
                "FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10"
            )
            top_queries = [
                dict(zip(("query", "calls", "mean_exec_ms", "rows"), row))
                for row in cur.fetchall()
            ]
        except Exception as exc:  # pragma: no cover - defensive when extension not preloaded
            pg_stat_statements_error = str(exc)

    actual_plan = (
        run_explain_plan_only(conn, safe_sql, user_id=user_id)
        if explain_only
        else run_explain_analyze_buffers(conn, safe_sql, user_id=user_id)
    )
    return {
        "pg_version": pg_version,
        "impersonated_user_id": validate_uuid(user_id),
        "non_default_settings": non_default_settings,
        "top_pg_stat_statements": top_queries,
        "pg_stat_statements_error": pg_stat_statements_error,
        "explain_analyze_buffers": actual_plan,
        "explain_analyze_summary": summarize_explain_analyze(actual_plan),
    }


def validate_index_with_hypopg(
    conn: Any,
    query_sql: str,
    candidate_ddl: str,
    user_id: str = DEFAULT_SEEDED_USER_ID,
) -> dict:
    """
    Step 2: Tests a candidate index strictly in session memory via HypoPG using
    plain EXPLAIN (FORMAT JSON) (without ANALYZE) inside authenticated rolled-back
    READ ONLY transactions, and always resets via hypopg_reset() in a finally block.
    """
    safe_sql = _require_safe_select(query_sql)
    normalized_user = validate_uuid(user_id)
    cleaned = candidate_ddl.strip().rstrip(";")
    if not is_safe_index_ddl(cleaned):
        return {
            "candidate": candidate_ddl,
            "status": "REJECTED_UNSAFE_DDL",
        }

    baseline_plan = run_explain_plan_only(conn, safe_sql, user_id=normalized_user)
    base_cost = float(baseline_plan["Plan"]["Total Cost"])

    with conn.cursor() as cur:
        cur.execute(
            "SELECT indexrelid, indexname FROM hypopg_create_index(%s)",
            (cleaned,),
        )
        _, hyp_name = cur.fetchone()

    try:
        hyp_plan_root = run_explain_plan_only(conn, safe_sql, user_id=normalized_user)
        new_plan = hyp_plan_root["Plan"]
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
        with conn.cursor() as cur:
            cur.execute("SELECT hypopg_reset()")


def run_db_audit(
    db_uri: str,
    query_sql: str,
    propose_indexes_fn: Callable[[dict], list[str]],
    user_id: str = DEFAULT_SEEDED_USER_ID,
    *,
    explain_only: bool = True,
) -> dict:
    """Runs the full grounded Capture -> Hypothesize -> HypoPG Validate -> Report loop."""
    safe_sql = _require_safe_select(query_sql)
    normalized_user = validate_uuid(user_id)
    import psycopg  # Lazy import so unit tests can import helpers without psycopg

    with psycopg.connect(db_uri, autocommit=True) as conn:
        conn.read_only = True
        context = collect_grounded_context(
            conn, safe_sql, user_id=normalized_user, explain_only=explain_only
        )
        candidates = propose_indexes_fn(context)
        validations = [
            validate_index_with_hypopg(conn, safe_sql, ddl, user_id=normalized_user)
            for ddl in candidates
        ]
        return {
            "pg_version": context["pg_version"],
            "impersonated_user_id": normalized_user,
            "actual_execution_ms": context["explain_analyze_buffers"].get(
                "Execution Time"
            ),
            "explain_analyze_summary": context["explain_analyze_summary"],
            "explain_analyze_buffers": context["explain_analyze_buffers"],
            "hypopg_validations": validations,
            "caveats": HYPOPG_CAVEATS,
        }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="LedgerSplit Tier 2 Grounded PG17 Authenticated EXPLAIN + HypoPG Audit"
    )
    parser.add_argument(
        "--db-uri",
        default=os.environ.get("SUPABASE_DB_URL")
        or os.environ.get("STAGING_DB_RO_URI")
        or "",
        help="PostgreSQL 17 URI (defaults to SUPABASE_DB_URL or STAGING_DB_RO_URI).",
    )
    parser.add_argument(
        "--user-id",
        default=os.environ.get("EXPLAIN_USER_ID") or DEFAULT_SEEDED_USER_ID,
        help=f"Seeded user UUID to impersonate via JWT claims (default: {DEFAULT_SEEDED_USER_ID}).",
    )
    parser.add_argument(
        "--output",
        default=os.environ.get("OUTPUT_PATH")
        or "reports/tier2-db-explain-hypopg.json",
        help="Output JSON report path (defaults to OUTPUT_PATH env var or reports/tier2-db-explain-hypopg.json).",
    )
    parser.add_argument(
        "--allow-analyze",
        action="store_true",
        help="Allow EXPLAIN (ANALYZE, BUFFERS) on validated hot queries (default: plain EXPLAIN only).",
    )
    args = parser.parse_args()

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    normalized_user = validate_uuid(args.user_id)

    if not args.db_uri:
        report = {
            "status": "UNKNOWN_NEEDS_HUMAN",
            "rationale": "Neither SUPABASE_DB_URL nor STAGING_DB_RO_URI provided; skipped live EXPLAIN/HypoPG capture.",
            "impersonated_user_id": normalized_user,
            "queries": list(LEDGERSPLIT_HOT_QUERIES.keys()),
            "caveats": HYPOPG_CAVEATS,
        }
        out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0

    results = {}
    for name, sql in LEDGERSPLIT_HOT_QUERIES.items():
        candidates = DEFAULT_HYPOTHESIS_CANDIDATES.get(name, [])
        results[name] = run_db_audit(
            args.db_uri,
            sql,
            lambda _ctx, c=candidates: c,
            user_id=normalized_user,
            explain_only=not args.allow_analyze,
        )

    report = {
        "status": "COMPLETED",
        "impersonated_user_id": normalized_user,
        "results": results,
        "caveats": HYPOPG_CAVEATS,
    }
    out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
