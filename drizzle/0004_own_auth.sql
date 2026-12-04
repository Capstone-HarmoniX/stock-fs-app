-- Own auth (no Supabase Auth): profiles are standalone, passwords live here.
-- Idempotent so it works on DBs that still carry the Supabase auth.users wiring.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;--> statement-breakpoint
DROP FUNCTION IF EXISTS public.handle_new_user();--> statement-breakpoint
ALTER TABLE "profiles" DROP CONSTRAINT IF EXISTS "profiles_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "profiles" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "password_hash" text;
