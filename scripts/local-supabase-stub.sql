-- LOCAL DEV / TEST ONLY. Never run against a hosted database.
-- Migration 0001 revokes view access from the anon / authenticated roles that
-- Supabase-hosted Postgres ships with; a plain local Postgres needs them created.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
