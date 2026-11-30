ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_sign";--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_sign" CHECK (CASE "stock_movements"."type"
        WHEN 'initial' THEN "stock_movements"."qty_dus" > 0
        WHEN 'in' THEN "stock_movements"."qty_dus" > 0
        WHEN 'out' THEN "stock_movements"."qty_dus" < 0
        WHEN 'delivery' THEN "stock_movements"."qty_dus" < 0 OR ("stock_movements"."qty_dus" > 0 AND "stock_movements"."note" IS NOT NULL)
        ELSE "stock_movements"."qty_dus" <> 0 END);