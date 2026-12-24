-- Drop legacy settlements_insert_creditor_or_admin policy superseded by settlements_insert_actor.
SET lock_timeout = '1s';
SET statement_timeout = '5s';

DROP POLICY IF EXISTS "settlements_insert_creditor_or_admin" ON public.settlements;
