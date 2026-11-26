-- Custom migration: things drizzle-kit does not generate.
-- See docs/DB_SCHEMA.md §4.10 (audit), §5 (views), §7 (security).

-- ------------------------------------------------------------------ helpers

-- The API runs `select set_config('app.user_id', <uuid>, true)` at the start of
-- every write transaction; triggers read it from here.
CREATE OR REPLACE FUNCTION public.app_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint

-- created_by / updated_by / updated_at on master data.
CREATE OR REPLACE FUNCTION public.set_attribution() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(NEW.created_by, public.app_user_id());
    NEW.updated_by := coalesce(NEW.updated_by, NEW.created_by);
  ELSE
    IF NEW IS NOT DISTINCT FROM OLD THEN
      RETURN NEW;
    END IF;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.updated_by := coalesce(public.app_user_id(), NEW.updated_by);
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Before/after diff into audit_log. TG_ARGV[0] = audit_entity value.
CREATE OR REPLACE FUNCTION public.write_audit_log() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  old_row jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  new_row jsonb := to_jsonb(NEW);
  diff jsonb := '{}'::jsonb;
  k text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(new_row) LOOP
    CONTINUE WHEN k IN ('id', 'created_at', 'updated_at', 'created_by', 'updated_by');
    IF TG_OP = 'INSERT' OR (old_row -> k) IS DISTINCT FROM (new_row -> k) THEN
      diff := diff || jsonb_build_object(k, jsonb_build_object('from', old_row -> k, 'to', new_row -> k));
    END IF;
  END LOOP;

  IF diff = '{}'::jsonb THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.audit_log (entity, entity_id, action, changes, changed_by)
  VALUES (
    TG_ARGV[0]::public.audit_entity,
    NEW.id,
    CASE WHEN TG_OP = 'INSERT' THEN 'create' ELSE 'update' END::public.audit_action,
    diff,
    public.app_user_id()
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint

-- Safety net behind the API checks: no paying a voided bill, no overpaying.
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
  SELECT coalesce(sum(amount_rp), 0) INTO paid FROM public.payment_entries WHERE payment_id = NEW.payment_id;
  IF paid + NEW.amount_rp > p.amount_rp THEN
    RAISE EXCEPTION 'payment % overpaid', NEW.payment_id USING ERRCODE = 'P0001', HINT = 'payment_overpaid';
  END IF;
  NEW.created_by := coalesce(NEW.created_by, public.app_user_id());
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- One profile per Supabase Auth user. Username from user metadata, else the
-- email's local part.
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, username, name)
  VALUES (
    NEW.id,
    lower(coalesce(
      NEW.raw_user_meta_data ->> 'username',
      regexp_replace(split_part(NEW.email, '@', 1), '[^a-zA-Z0-9._]', '', 'g')
    )),
    coalesce(NEW.raw_user_meta_data ->> 'name', '')
  );
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ----------------------------------------------------------------- triggers

CREATE TRIGGER categories_attribution BEFORE INSERT OR UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_attribution();
--> statement-breakpoint
CREATE TRIGGER products_attribution BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_attribution();
--> statement-breakpoint
CREATE TRIGGER stores_attribution BEFORE INSERT OR UPDATE ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.set_attribution();
--> statement-breakpoint
CREATE TRIGGER categories_audit AFTER INSERT OR UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.write_audit_log('category');
--> statement-breakpoint
CREATE TRIGGER products_audit AFTER INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.write_audit_log('product');
--> statement-breakpoint
CREATE TRIGGER stores_audit AFTER INSERT OR UPDATE ON public.stores
  FOR EACH ROW EXECUTE FUNCTION public.write_audit_log('store');
--> statement-breakpoint
CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER orders_touch BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER payment_entries_guard BEFORE INSERT ON public.payment_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_payment_entry();
--> statement-breakpoint
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
--> statement-breakpoint

-- -------------------------------------------------------------------- views
-- security_invoker so the views never bypass RLS for API roles.

CREATE VIEW public.product_stock WITH (security_invoker = true) AS
SELECT
  p.id AS product_id,
  coalesce(m.stock, 0)::integer AS stock_dus,
  coalesce(r.reserved, 0)::integer AS reserved_dus
FROM public.products p
LEFT JOIN (
  SELECT product_id, sum(qty_dus) AS stock FROM public.stock_movements GROUP BY product_id
) m ON m.product_id = p.id
LEFT JOIN (
  SELECT oi.product_id, sum(oi.qty_dus) AS reserved
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE o.status = 'dipesan'
  GROUP BY oi.product_id
) r ON r.product_id = p.id;
--> statement-breakpoint

CREATE VIEW public.payment_balances WITH (security_invoker = true) AS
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
LEFT JOIN public.payment_entries e ON e.payment_id = p.id
WHERE p.voided_at IS NULL
GROUP BY p.id;
--> statement-breakpoint

CREATE VIEW public.daily_sales WITH (security_invoker = true) AS
SELECT
  oi.product_id,
  o.delivered_date AS date,
  sum(oi.qty_dus)::integer AS sold_dus,
  sum(oi.qty_dus::bigint * oi.price_per_dus_rp)::bigint AS sales_rp
FROM public.order_items oi
JOIN public.orders o ON o.id = oi.order_id
WHERE o.status = 'dikirim'
GROUP BY oi.product_id, o.delivered_date;
--> statement-breakpoint

-- --------------------------------------------------------------------- RLS
-- Enabled with no policies: Supabase's auto REST API (anon / authenticated
-- keys) can read or write nothing. The server connects as the table owner.

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.payment_entries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.product_stock, public.payment_balances, public.daily_sales FROM anon, authenticated;
