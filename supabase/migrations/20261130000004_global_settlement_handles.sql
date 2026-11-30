-- Expand settlement_handles.provider to support global and custom payout methods
-- (PayPal, Wise, Revolut, Bank Transfer, and Custom local rails such as QRIS/GoPay/BCA).

ALTER TABLE public.settlement_handles
  DROP CONSTRAINT IF EXISTS settlement_handles_provider_chk;

ALTER TABLE public.settlement_handles
  ADD CONSTRAINT settlement_handles_provider_chk
  CHECK (
    provider IN (
      'VENMO',
      'ZELLE',
      'CASH_APP',
      'PAYPAL',
      'WISE',
      'REVOLUT',
      'BANK_TRANSFER',
      'CUSTOM'
    )
  );
