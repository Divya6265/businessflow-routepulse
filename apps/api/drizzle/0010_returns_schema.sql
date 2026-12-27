CREATE TABLE "sales_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"return_number" varchar(60) NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"status" varchar(32) DEFAULT 'REQUESTED' NOT NULL,
	"reason" varchar(32) NOT NULL,
	"notes" text,
	"refund_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"refund_method" varchar(32),
	"refund_reference" varchar(120),
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_returns_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "sales_returns_company_return_number_uq" UNIQUE("company_id","return_number"),
	CONSTRAINT "sales_returns_status_chk" CHECK ("sales_returns"."status" IN ('REQUESTED', 'APPROVED', 'RECEIVED', 'REFUNDED', 'REJECTED', 'CANCELLED')),
	CONSTRAINT "sales_returns_reason_chk" CHECK ("sales_returns"."reason" IN ('DAMAGED', 'DEFECTIVE', 'WRONG_ITEM', 'CHANGED_MIND', 'OTHER')),
	CONSTRAINT "sales_returns_refund_nonneg_chk" CHECK ("sales_returns"."refund_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"sales_return_id" uuid NOT NULL,
	"sales_order_item_id" uuid NOT NULL,
	"product_variant_id" uuid NOT NULL,
	"product_name_snapshot" varchar(160) NOT NULL,
	"sku_snapshot" varchar(80) NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_snapshot" numeric(12, 2) NOT NULL,
	"line_total" numeric(12, 2) NOT NULL,
	"restock" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_return_items_company_return_so_item_uq" UNIQUE("company_id","sales_return_id","sales_order_item_id"),
	CONSTRAINT "sales_return_items_qty_pos_chk" CHECK ("sales_return_items"."quantity" > 0),
	CONSTRAINT "sales_return_items_unit_price_nonneg_chk" CHECK ("sales_return_items"."unit_price_snapshot" >= 0),
	CONSTRAINT "sales_return_items_line_total_nonneg_chk" CHECK ("sales_return_items"."line_total" >= 0)
);
--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_so_fk" FOREIGN KEY ("company_id","sales_order_id") REFERENCES "public"."sales_orders"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_customer_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "public"."customers"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_company_warehouse_fk" FOREIGN KEY ("company_id","warehouse_id") REFERENCES "public"."warehouses"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_company_return_fk" FOREIGN KEY ("company_id","sales_return_id") REFERENCES "public"."sales_returns"("company_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_company_so_item_fk" FOREIGN KEY ("company_id","sales_order_item_id") REFERENCES "public"."sales_order_items"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_company_variant_fk" FOREIGN KEY ("company_id","product_variant_id") REFERENCES "public"."product_variants"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "sales_returns_company_status_idx" ON "sales_returns" USING btree ("company_id","status");
--> statement-breakpoint
CREATE INDEX "sales_returns_company_so_idx" ON "sales_returns" USING btree ("company_id","sales_order_id");
--> statement-breakpoint
CREATE INDEX "sales_returns_company_customer_idx" ON "sales_returns" USING btree ("company_id","customer_id");
--> statement-breakpoint
CREATE INDEX "sales_returns_company_created_idx" ON "sales_returns" USING btree ("company_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_return_items_company_return_idx" ON "sales_return_items" USING btree ("company_id","sales_return_id");
--> statement-breakpoint
CREATE INDEX "sales_return_items_company_so_item_idx" ON "sales_return_items" USING btree ("company_id","sales_order_item_id");
