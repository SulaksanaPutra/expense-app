-- Issue #130: Promote earliest remaining settlement handle when the Default handle is deleted
-- Ensures deleting a user's default settlement handle atomically promotes the earliest
-- remaining handle (by created_at ASC, id ASC) to is_default = TRUE in the same transaction.

CREATE OR REPLACE FUNCTION public.promote_remaining_default_settlement_handle()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_handle_id UUID;
BEGIN
  IF OLD.is_default IS NOT TRUE THEN
    RETURN OLD;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.settlement_handles sh
    WHERE sh.user_id = OLD.user_id
      AND sh.is_default = TRUE
  ) THEN
    RETURN OLD;
  END IF;

  SELECT sh.id
  INTO v_next_handle_id
  FROM public.settlement_handles sh
  WHERE sh.user_id = OLD.user_id
  ORDER BY sh.created_at ASC, sh.id ASC
  LIMIT 1
  FOR UPDATE;

  IF v_next_handle_id IS NOT NULL THEN
    UPDATE public.settlement_handles
    SET is_default = TRUE,
        updated_at = NOW()
    WHERE id = v_next_handle_id;
  END IF;

  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.promote_remaining_default_settlement_handle() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_settlement_handles_promote_default ON public.settlement_handles;

CREATE TRIGGER trg_settlement_handles_promote_default
  AFTER DELETE ON public.settlement_handles
  FOR EACH ROW
  WHEN (OLD.is_default = TRUE)
  EXECUTE FUNCTION public.promote_remaining_default_settlement_handle();
