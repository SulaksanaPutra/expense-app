#!/usr/bin/env python3
"""
verifications/tier1/db/check-migration-policy.py

Thin, AST-backed PostgreSQL migration policy gate (C-20..C-24).
Uses `pglast` (libpg_query PostgreSQL C parser) when installed, with a strict
SQL-comment/literal-stripped fallback parser so it works reliably in any environment.

Enforced policies on supabase/migrations/**/*.sql:
  1. Ban `DROP SCHEMA ... CASCADE`.
  2. Ban unbounded `UPDATE` or `DELETE` without a `WHERE` clause.
  3. Ban `ALTER TABLE ... DISABLE ROW LEVEL SECURITY`.
  4. Ban `GRANT ... TO anon` (any privilege on tables/schemas/functions).

CLI usage:
  python3 verifications/tier1/db/check-migration-policy.py [--dir supabase/migrations] [--json]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

try:
    import pglast
    from pglast import ast as pg_ast

    HAS_PGLAST = True
except ImportError:
    pglast = None
    pg_ast = None
    HAS_PGLAST = False


def _is_escape_string_prefix(sql: str, quote_idx: int) -> bool:
    if quote_idx <= 0:
        return False
    prev = sql[quote_idx - 1]
    if prev not in ("E", "e"):
        return False
    if quote_idx == 1:
        return True
    return not re.match(r"[A-Za-z0-9_$]", sql[quote_idx - 2])


def _is_dynamic_execute_context(out: list[str]) -> bool:
    tail = "".join(out[-32:])
    return bool(
        re.search(
            r"(?:\bEXECUTE\s+|\bEXECUTE\s+format\s*\(\s*)$",
            tail,
            re.IGNORECASE,
        )
    )


def strip_sql_comments_and_strings(sql: str, *, preserve_dollar_blocks: bool = False) -> str:
    """
    Removes SQL line comments (-- ...), nested block comments (/* ... */),
    single-quoted string literals (handling '' and E'...\''), and optionally
    dollar-quoted bodies ($$...$$ / $tag$...$tag$). When `preserve_dollar_blocks`
    is True, dollar-quoted bodies and PL/pgSQL `EXECUTE '...'` dynamic SQL are
    retained for DO-block inspection while comments and normal string literals
    remain stripped.
    """
    out: list[str] = []
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        nxt = sql[i + 1] if i + 1 < n else ""

        # Line comment
        if ch == "-" and nxt == "-":
            while i < n and sql[i] != "\n":
                i += 1
            out.append(" ")
            continue

        # Nested block comment
        if ch == "/" and nxt == "*":
            depth = 1
            i += 2
            while i < n and depth > 0:
                if sql[i] == "/" and i + 1 < n and sql[i + 1] == "*":
                    depth += 1
                    i += 2
                elif sql[i] == "*" and i + 1 < n and sql[i + 1] == "/":
                    depth -= 1
                    i += 2
                else:
                    i += 1
            out.append(" ")
            continue

        # Single-quoted string literal
        if ch == "'":
            is_escape = _is_escape_string_prefix(sql, i)
            keep_dynamic = preserve_dollar_blocks and _is_dynamic_execute_context(out)
            i += 1
            buf: list[str] = []
            while i < n:
                if is_escape and sql[i] == "\\" and i + 1 < n:
                    if keep_dynamic:
                        buf.append(sql[i + 1])
                    i += 2
                    continue
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        if keep_dynamic:
                            buf.append("''")
                        i += 2
                        continue
                    i += 1
                    break
                if keep_dynamic:
                    buf.append(sql[i])
                i += 1
            out.append(" " + "".join(buf) + " " if keep_dynamic else " '' ")
            continue

        # Dollar-quoted string ($tag$...$tag$)
        if ch == "$" and not preserve_dollar_blocks:
            m = re.match(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$", sql[i:])
            if m:
                tag = m.group(0)
                end_idx = sql.find(tag, i + len(tag))
                if end_idx != -1:
                    i = end_idx + len(tag)
                    out.append(" '' ")
                    continue

        out.append(ch)
        i += 1
    return "".join(out)


def _extract_do_block_bodies(sql: str) -> list[str]:
    """Extracts the executable body of top-level DO $$ ... $$ anonymous code blocks."""
    preserved = strip_sql_comments_and_strings(sql, preserve_dollar_blocks=True)
    bodies: list[str] = []
    do_re = re.compile(
        r"\bDO\s+(?:LANGUAGE\s+[A-Za-z_][A-Za-z0-9_]*\s+)?(\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$)",
        re.IGNORECASE,
    )
    pos = 0
    while True:
        m = do_re.search(preserved, pos)
        if not m:
            break
        tag = m.group(1)
        body_start = m.end()
        body_end = preserved.find(tag, body_start)
        if body_end == -1:
            break
        bodies.append(preserved[body_start:body_end])
        pos = body_end + len(tag)
    return bodies


def _check_statement_text(stmt: str, file_label: str) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []

    # 1. DROP SCHEMA ... CASCADE
    if re.search(r"\bDROP\s+SCHEMA\b.*\bCASCADE\b", stmt, re.IGNORECASE):
        violations.append(
            {
                "file": file_label,
                "rule": "no-drop-schema-cascade",
                "message": "DROP SCHEMA ... CASCADE is forbidden in migrations.",
            }
        )

    # 2. Unbounded UPDATE / DELETE without WHERE
    if re.match(r"^(?:WITH\b.+\)\s*)?UPDATE\b", stmt, re.IGNORECASE):
        if not re.search(r"\bWHERE\b", stmt, re.IGNORECASE):
            violations.append(
                {
                    "file": file_label,
                    "rule": "no-unbounded-update",
                    "message": "UPDATE statement without a WHERE clause is forbidden in migrations.",
                }
            )
    if re.match(r"^(?:WITH\b.+\)\s*)?DELETE\s+FROM\b", stmt, re.IGNORECASE):
        if not re.search(r"\bWHERE\b", stmt, re.IGNORECASE):
            violations.append(
                {
                    "file": file_label,
                    "rule": "no-unbounded-delete",
                    "message": "DELETE statement without a WHERE clause is forbidden in migrations.",
                }
            )

    # 3. DISABLE ROW LEVEL SECURITY
    if re.search(r"\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b", stmt, re.IGNORECASE):
        violations.append(
            {
                "file": file_label,
                "rule": "no-disable-rls",
                "message": "ALTER TABLE ... DISABLE ROW LEVEL SECURITY is forbidden.",
            }
        )

    # 4. GRANT ... TO anon / ALTER DEFAULT PRIVILEGES ... GRANT ... TO anon
    if re.match(r"^(?:GRANT|ALTER\s+DEFAULT\s+PRIVILEGES)\b", stmt, re.IGNORECASE) and re.search(
        r"\bTO\s+(?:[\w\"']+\s*,\s*)*\"?(?:anon|public)\"?(?:\s|,|$)", stmt, re.IGNORECASE
    ):
        violations.append(
            {
                "file": file_label,
                "rule": "no-grant-to-anon",
                "message": "GRANT ... TO anon is forbidden in migrations.",
            }
        )

    return violations


def _check_do_body(body: str, file_label: str) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    for raw_inner in body.split(";"):
        stmt = re.sub(r"\s+", " ", raw_inner).strip()
        stmt = re.sub(
            r"^(?:(?:DECLARE\b.*?\bBEGIN\b|BEGIN\b|LOOP\b|THEN\b|ELSE\b|EXECUTE\b)\s*)+",
            "",
            stmt,
            flags=re.IGNORECASE,
        ).strip()
        if not stmt:
            continue
        # Dynamic EXECUTE of a non-literal variable (e.g. DECLARE q text := '...'; EXECUTE q;)
        if re.search(r"\bEXECUTE\s+[a-zA-Z_][a-zA-Z0-9_]*\s*$", raw_inner.strip(), re.IGNORECASE):
            violations.append(
                {
                    "file": file_label,
                    "rule": "no-dynamic-execute-variable",
                    "message": "Dynamic EXECUTE of a PL/pgSQL variable is forbidden in migrations; use static DDL.",
                }
            )
        violations.extend(_check_statement_text(stmt, file_label))
    return violations


def _check_with_pglast(sql: str, file_label: str) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    try:
        parsed = pglast.parse_sql(sql)
    except Exception as exc:  # pragma: no cover - surfaced as parse error
        return [
            {
                "file": file_label,
                "rule": "sql-parse-error",
                "message": f"PostgreSQL parser rejected migration SQL: {exc}",
            }
        ]

    for raw_stmt in parsed:
        stmt = raw_stmt.stmt

        # 1. DROP SCHEMA ... CASCADE
        if isinstance(stmt, pg_ast.DropStmt):
            if (
                stmt.removeType == pglast.enums.ObjectType.OBJECT_SCHEMA
                and stmt.behavior == pglast.enums.DropBehavior.DROP_CASCADE
            ):
                violations.append(
                    {
                        "file": file_label,
                        "rule": "no-drop-schema-cascade",
                        "message": "DROP SCHEMA ... CASCADE is forbidden in migrations.",
                    }
                )

        # 2. Unbounded UPDATE / DELETE without WHERE
        elif isinstance(stmt, pg_ast.UpdateStmt):
            if stmt.whereClause is None:
                violations.append(
                    {
                        "file": file_label,
                        "rule": "no-unbounded-update",
                        "message": "UPDATE statement without a WHERE clause is forbidden in migrations.",
                    }
                )
        elif isinstance(stmt, pg_ast.DeleteStmt):
            if stmt.whereClause is None:
                violations.append(
                    {
                        "file": file_label,
                        "rule": "no-unbounded-delete",
                        "message": "DELETE statement without a WHERE clause is forbidden in migrations.",
                    }
                )

        # 3. ALTER TABLE ... DISABLE ROW LEVEL SECURITY
        elif isinstance(stmt, pg_ast.AlterTableStmt):
            for cmd in stmt.cmds or ():
                if (
                    isinstance(cmd, pg_ast.AlterTableCmd)
                    and cmd.subtype == pglast.enums.AlterTableType.AT_DisableRowSecurity
                ):
                    violations.append(
                        {
                            "file": file_label,
                            "rule": "no-disable-rls",
                            "message": "ALTER TABLE ... DISABLE ROW LEVEL SECURITY is forbidden.",
                        }
                    )

        # 4. GRANT ... TO anon/PUBLIC & ALTER DEFAULT PRIVILEGES ... GRANT ... TO anon/PUBLIC
        elif isinstance(stmt, pg_ast.GrantStmt):
            if stmt.is_grant:
                for grantee in stmt.grantees or ():
                    rolename = (getattr(grantee, "rolename", "") or "").lower()
                    roletype = getattr(grantee, "roletype", None)
                    is_public = (
                        roletype == pglast.enums.RoleSpecType.ROLESPEC_PUBLIC
                        or rolename == "public"
                    )
                    if rolename == "anon" or is_public:
                        target_role = "PUBLIC" if is_public else "anon"
                        violations.append(
                            {
                                "file": file_label,
                                "rule": "no-grant-to-anon",
                                "message": f"GRANT ... TO {target_role} is forbidden in migrations.",
                            }
                        )
        elif hasattr(pg_ast, "AlterDefaultPrivilegesStmt") and isinstance(
            stmt, pg_ast.AlterDefaultPrivilegesStmt
        ):
            action = getattr(stmt, "action", None)
            if action and getattr(action, "is_grant", False):
                for grantee in getattr(action, "grantees", None) or ():
                    rolename = (getattr(grantee, "rolename", "") or "").lower()
                    roletype = getattr(grantee, "roletype", None)
                    is_public = (
                        roletype == pglast.enums.RoleSpecType.ROLESPEC_PUBLIC
                        or rolename == "public"
                    )
                    if rolename == "anon" or is_public:
                        target_role = "PUBLIC" if is_public else "anon"
                        violations.append(
                            {
                                "file": file_label,
                                "rule": "no-grant-to-anon",
                                "message": f"ALTER DEFAULT PRIVILEGES ... GRANT ... TO {target_role} is forbidden in migrations.",
                            }
                        )
        elif hasattr(pg_ast, "GrantRoleStmt") and isinstance(stmt, pg_ast.GrantRoleStmt):
            if getattr(stmt, "is_grant", True):
                for grantee in getattr(stmt, "grantee_roles", None) or ():
                    rolename = (getattr(grantee, "rolename", "") or "").lower()
                    roletype = getattr(grantee, "roletype", None)
                    is_public = (
                        roletype == pglast.enums.RoleSpecType.ROLESPEC_PUBLIC
                        or rolename == "public"
                    )
                    if rolename == "anon" or is_public:
                        target_role = "PUBLIC" if is_public else "anon"
                        violations.append(
                            {
                                "file": file_label,
                                "rule": "no-grant-to-anon",
                                "message": f"GRANT <role> TO {target_role} (role membership escalation) is forbidden in migrations.",
                            }
                        )
        elif hasattr(pg_ast, "CreateFunctionStmt") and isinstance(stmt, pg_ast.CreateFunctionStmt):
            for opt in getattr(stmt, "options", None) or ():
                if getattr(opt, "defname", "") == "as":
                    arg_val = getattr(opt, "arg", None)
                    bodies = arg_val if isinstance(arg_val, (list, tuple)) else [arg_val]
                    for b in bodies:
                        body_val = getattr(b, "sval", None)
                        if isinstance(body_val, str):
                            cleaned_body = strip_sql_comments_and_strings(
                                body_val, preserve_dollar_blocks=True
                            )
                            violations.extend(_check_do_body(cleaned_body, file_label))
        elif hasattr(pg_ast, "DoStmt") and isinstance(stmt, pg_ast.DoStmt):
            for arg in getattr(stmt, "args", None) or ():
                if getattr(arg, "defname", "") == "as":
                    body_val = getattr(getattr(arg, "arg", None), "sval", None)
                    if isinstance(body_val, str):
                        cleaned_body = strip_sql_comments_and_strings(
                            body_val, preserve_dollar_blocks=True
                        )
                        violations.extend(_check_do_body(cleaned_body, file_label))

    return violations


def _check_with_fallback(sql: str, file_label: str) -> list[dict[str, str]]:
    cleaned = strip_sql_comments_and_strings(sql)
    violations: list[dict[str, str]] = []

    for raw_stmt in cleaned.split(";"):
        stmt = re.sub(r"\s+", " ", raw_stmt).strip()
        if not stmt:
            continue
        violations.extend(_check_statement_text(stmt, file_label))

    for body in _extract_do_block_bodies(sql):
        violations.extend(_check_do_body(body, file_label))

    return violations


def check_migration_sql(
    sql: str, file_label: str = "<memory>", force_fallback: bool = False
) -> list[dict[str, str]]:
    """Checks a single migration SQL string against all LedgerSplit migration policies."""
    if HAS_PGLAST and not force_fallback:
        return _check_with_pglast(sql, file_label)
    return _check_with_fallback(sql, file_label)


def check_migrations_dir(migrations_dir: Path) -> dict[str, Any]:
    if not migrations_dir.exists():
        return {
            "ok": True,
            "parser": "pglast" if HAS_PGLAST else "fallback",
            "filesChecked": 0,
            "violations": [],
        }

    sql_files = sorted(migrations_dir.rglob("*.sql"))
    violations: list[dict[str, str]] = []
    for sql_file in sql_files:
        text = sql_file.read_text(encoding="utf-8")
        violations.extend(check_migration_sql(text, str(sql_file)))

    return {
        "ok": len(violations) == 0,
        "parser": "pglast" if HAS_PGLAST else "fallback",
        "filesChecked": len(sql_files),
        "violations": violations,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="AST-backed migration policy gate for LedgerSplit."
    )
    parser.add_argument(
        "positional_dir",
        nargs="?",
        default=None,
        help="Optional positional path to SQL migrations directory.",
    )
    parser.add_argument(
        "--dir",
        default=None,
        help="Path to SQL migrations directory (default: supabase/migrations).",
    )
    parser.add_argument("--json", action="store_true", help="Emit JSON output.")
    args = parser.parse_args(argv)

    target_dir = args.dir or args.positional_dir or "supabase/migrations"
    result = check_migrations_dir(Path(target_dir))
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(
            f"[migration-policy] Checked {result['filesChecked']} file(s) "
            f"(parser={result['parser']}): {len(result['violations'])} violation(s)."
        )
        for v in result["violations"]:
            print(f"  - [{v['rule']}] {v['file']}: {v['message']}", file=sys.stderr)

    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
