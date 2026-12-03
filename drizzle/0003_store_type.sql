CREATE TYPE "public"."store_type" AS ENUM('toko', 'agen');--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "type" "store_type" DEFAULT 'toko' NOT NULL;