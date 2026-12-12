-- LedgerSplit AI Reports: report_templates schema, owner-only RLS & atomic 50-template quota (Issue #233 / ADR-0012)

CREATE TABLE IF NOT EXISTS public.report_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL
    CONSTRAINT report_templates_name_non_empty_chk CHECK (char_length(trim(name)) > 0),
  description TEXT,
  dataset TEXT NOT NULL
    CONSTRAINT report_templates_dataset_chk CHECK (dataset IN ('EXPENSE_REPORTS')),
  schema_version INTEGER NOT NULL DEFAULT 1
    CONSTRAINT report_templates_schema_version_chk CHECK (schema_version >= 1),
  spec_json JSONB NOT NULL,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  last_run_at TIMESTAMPTZ,
  last_run_row_count INTEGER
    CONSTRAINT report_templates_last_run_row_count_chk CHECK (
      last_run_row_count IS NULL OR last_run_row_count >= 0
    ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT report_templates_spec_object_name_len_chk CHECK (
    jsonb_typeof(spec_json) = 'object' AND char_length(name) <= 120
  )
);

CREATE INDEX IF NOT EXISTS idx_report_templates_user_listing
  ON public.report_templates (user_id, is_pinned DESC, last_run_at DESC NULLS LAST, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_templates_user_recent_listing
  ON public.report_templates (user_id, is_pinned DESC, COALESCE(last_run_at, updated_at) DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_templates_user_name
  ON public.report_templates (user_id, name);

DROP TRIGGER IF EXISTS trg_report_templates_updated_at ON public.report_templates;
CREATE TRIGGER trg_report_templates_updated_at
  BEFORE UPDATE ON public.report_templates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_report_template_quota()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_template_count INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('report_templates:' || NEW.user_id::text, 0));

  SELECT COUNT(*)::INTEGER
  INTO v_template_count
  FROM public.report_templates
  WHERE user_id = NEW.user_id;

  IF v_template_count >= 50 THEN
    RAISE EXCEPTION 'Report template quota exceeded (maximum 50 templates per user)'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_report_templates_enforce_quota ON public.report_templates;
CREATE TRIGGER trg_report_templates_enforce_quota
  BEFORE INSERT ON public.report_templates
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_report_template_quota();

ALTER TABLE public.report_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "report_templates_select_own" ON public.report_templates;
CREATE POLICY "report_templates_select_own"
  ON public.report_templates
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "report_templates_insert_own" ON public.report_templates;
CREATE POLICY "report_templates_insert_own"
  ON public.report_templates
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "report_templates_update_own" ON public.report_templates;
CREATE POLICY "report_templates_update_own"
  ON public.report_templates
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "report_templates_delete_own" ON public.report_templates;
CREATE POLICY "report_templates_delete_own"
  ON public.report_templates
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON TABLE public.report_templates FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.report_templates TO authenticated;
