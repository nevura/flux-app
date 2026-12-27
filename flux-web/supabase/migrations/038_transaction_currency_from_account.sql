-- A transaction's amount is always in its account's currency, but several insert paths
-- omit `currency` (and the rate), so the column defaults ('MXN', 1) were stored.
-- Enforce it in one place.
CREATE OR REPLACE FUNCTION public.set_transaction_currency()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  acc_currency text;
  acc_rate numeric;
  base_currency text;
BEGIN
  SELECT currency, display_exchange_rate INTO acc_currency, acc_rate
  FROM accounts WHERE id = NEW.account_id;
  IF acc_currency IS NULL THEN RETURN NEW; END IF;

  NEW.currency := acc_currency;
  SELECT currency INTO base_currency FROM profiles WHERE id = NEW.user_id;
  IF acc_currency <> COALESCE(base_currency, 'MXN') AND NEW.exchange_rate = 1 THEN
    NEW.exchange_rate := COALESCE(acc_rate, 1);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER transactions_set_currency
  BEFORE INSERT OR UPDATE OF account_id, currency ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_transaction_currency();

-- Repair existing rows (the trigger above fills in the rate)
UPDATE public.transactions t SET currency = a.currency
FROM public.accounts a
WHERE a.id = t.account_id AND t.currency IS DISTINCT FROM a.currency;
