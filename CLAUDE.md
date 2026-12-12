# Claude Code Instructions

Follow `AGENTS.md`, `CODING_STYLE.md`, and `docs/glossary.md` for all changes in this repository.

## Supabase CLI v3 Guardrails (Mandatory)

- **Never pass `--yes` or set `SUPABASE_YES` (for example `SUPABASE_YES=1` or `SUPABASE_YES=true`) against any hosted/remote Supabase target** (`--remote`, `--linked`, `--db-url` pointing to a hosted/staging/production database, or any non-local project ref) **without explicit user confirmation** in the current session.
- Never run `npm run db:push` or `npm run db:seed` against hosted Supabase targets without explicit user confirmation, because those scripts invoke `supabase ... --remote --yes`.
- For fast offline configuration validation (zero Docker dependency), run `npx supabase config validate` or `npm run verify:tier1 -- --gate=supabase-config-validate`.
