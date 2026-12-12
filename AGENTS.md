# Agent Instructions

Read `CODING_STYLE.md` and `docs/glossary.md` before making code or schema changes in this repository.

## Supabase CLI v3 Guardrails (Mandatory)

- **Never pass `--yes` or set `SUPABASE_YES` (for example `SUPABASE_YES=1` or `SUPABASE_YES=true`) against any hosted/remote Supabase target** (`--remote`, `--linked`, `--db-url` pointing to a hosted/staging/production database, or any non-local project ref) **without explicit user confirmation** in the current session.
- Never run `npm run db:push` or `npm run db:seed` against hosted Supabase targets without explicit user confirmation, because those scripts invoke `supabase ... --remote --yes`.
- For fast offline configuration validation (zero Docker dependency), run `npx supabase config validate` or `npm run verify:tier1 -- --gate=supabase-config-validate`.

## Database Migration Security Rules

- Every new or changed `SECURITY DEFINER` SQL function in `supabase/migrations/*.sql` must:
  1. Explicitly set `SET search_path = ''` (empty search path) and schema-qualify all table/function references inside the body.
  2. Explicitly execute `REVOKE EXECUTE ON FUNCTION <schema>.<fn>(...) FROM PUBLIC, anon, authenticated;` before granting `EXECUTE` only to the minimal intended role (such as `service_role`).
- Never add `squawk-ignore` or `atlas:nolint` inline suppression directives to migrations.

## Verification

- Run targeted Tier 1 gates locally with `npm run verify:tier1 -- --aspect=<aspect>` or `npm run verify:tier1 -- --gate=<gate>`.
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before committing changes.
