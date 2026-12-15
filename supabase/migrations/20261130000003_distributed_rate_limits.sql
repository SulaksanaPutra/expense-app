-- Distributed Supabase-backed rate limiting table and atomic counter RPC.

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hit_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS TABLE (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_limit integer := GREATEST(1, p_limit);
  v_window interval := make_interval(secs => GREATEST(1, p_window_seconds));
  v_hit_count integer;
  v_window_start timestamptz;
BEGIN
  INSERT INTO public.api_rate_limits AS rl (
    bucket_key,
    window_start,
    hit_count,
    updated_at
  )
  VALUES (
    p_bucket_key,
    v_now,
    1,
    v_now
  )
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    window_start = CASE
      WHEN v_now - rl.window_start >= v_window THEN v_now
      ELSE rl.window_start
    END,
    hit_count = CASE
      WHEN v_now - rl.window_start >= v_window THEN 1
      ELSE rl.hit_count + 1
    END,
    updated_at = v_now
  RETURNING rl.hit_count, rl.window_start
  INTO v_hit_count, v_window_start;

  allowed := v_hit_count <= v_limit;
  remaining := GREATEST(0, v_limit - v_hit_count);
  retry_after_seconds := CASE
    WHEN v_hit_count > v_limit THEN
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_window_start + v_window - v_now)))::integer)
    ELSE 0
  END;

  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer) TO service_role;
