CREATE TYPE "public"."import_entity" AS ENUM('products', 'stores', 'orders');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('uploaded', 'previewed', 'committed');--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity" "import_entity" NOT NULL,
	"file_name" text NOT NULL,
	"file_hash" text,
	"status" "import_status" DEFAULT 'uploaded' NOT NULL,
	"result" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"committed_at" timestamp with time zone,
	CONSTRAINT "imports_file_name_length" CHECK (length("imports"."file_name") BETWEEN 1 AND 255),
	CONSTRAINT "imports_committed_consistent" CHECK (("imports"."status" = 'committed') = ("imports"."committed_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "stores" ALTER COLUMN "code" SET DEFAULT 'TOKO-' || to_char(nextval('store_code_seq'), 'FM999999999000');--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "imports_hash_idx" ON "imports" USING btree ("entity","file_hash") WHERE "imports"."status" = 'committed';--> statement-breakpoint
ALTER TABLE public.imports ENABLE ROW LEVEL SECURITY;
