ALTER TABLE "payment_entries" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_entries" ADD COLUMN "reversed_by" uuid;--> statement-breakpoint
ALTER TABLE "payment_entries" ADD COLUMN "reverse_reason" text;--> statement-breakpoint
ALTER TABLE "payment_entries" ADD CONSTRAINT "payment_entries_reversed_by_profiles_id_fk" FOREIGN KEY ("reversed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Reversed entries stop counting as paid.
CREATE OR REPLACE VIEW public.payment_balances WITH (security_invoker = true) AS
SELECT
  p.id AS payment_id,
  p.order_id,
  p.store_id,
  p.method,
  p.amount_rp,
  coalesce(sum(e.amount_rp), 0)::bigint AS paid_rp,
  (p.amount_rp - coalesce(sum(e.amount_rp), 0))::bigint AS remaining_rp,
  p.created_at
FROM public.payments p
LEFT JOIN public.payment_entries e ON e.payment_id = p.id AND e.reversed_at IS NULL
WHERE p.voided_at IS NULL
GROUP BY p.id;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.guard_payment_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  p public.payments%ROWTYPE;
  paid bigint;
BEGIN
  SELECT * INTO p FROM public.payments WHERE id = NEW.payment_id FOR UPDATE;
  IF p.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'payment % is voided', NEW.payment_id USING ERRCODE = 'P0001', HINT = 'payment_voided';
  END IF;
  SELECT coalesce(sum(amount_rp), 0) INTO paid FROM public.payment_entries WHERE payment_id = NEW.payment_id AND reversed_at IS NULL;
  IF paid + NEW.amount_rp > p.amount_rp THEN
    RAISE EXCEPTION 'payment % overpaid', NEW.payment_id USING ERRCODE = 'P0001', HINT = 'payment_overpaid';
  END IF;
  NEW.created_by := coalesce(NEW.created_by, public.app_user_id());
  RETURN NEW;
END;
$$;
