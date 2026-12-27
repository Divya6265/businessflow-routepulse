CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"status" varchar(32) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "expense_categories_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "expense_categories_status_chk" CHECK ("expense_categories"."status" IN ('ACTIVE', 'INACTIVE'))
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"sales_order_id" uuid,
	"invoice_number" varchar(60) NOT NULL,
	"status" varchar(32) DEFAULT 'DRAFT' NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"customer_name_snapshot" varchar(160) NOT NULL,
	"customer_email_snapshot" varchar(255),
	"billing_address_snapshot" text,
	"subtotal" numeric(12, 2) NOT NULL,
	"discount_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"tax_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"total_amount" numeric(12, 2) NOT NULL,
	"amount_paid" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"notes" text,
	"issued_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "invoices_company_invoice_number_uq" UNIQUE("company_id","invoice_number"),
	CONSTRAINT "invoices_status_chk" CHECK ("invoices"."status" IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID')),
	CONSTRAINT "invoices_due_date_gte_issue_date_chk" CHECK ("invoices"."due_date" >= "invoices"."issue_date"),
	CONSTRAINT "invoices_subtotal_nonneg_chk" CHECK ("invoices"."subtotal" >= 0),
	CONSTRAINT "invoices_discount_nonneg_chk" CHECK ("invoices"."discount_amount" >= 0),
	CONSTRAINT "invoices_tax_nonneg_chk" CHECK ("invoices"."tax_amount" >= 0),
	CONSTRAINT "invoices_total_nonneg_chk" CHECK ("invoices"."total_amount" >= 0),
	CONSTRAINT "invoices_amount_paid_nonneg_chk" CHECK ("invoices"."amount_paid" >= 0),
	CONSTRAINT "invoices_amount_paid_lte_total_chk" CHECK ("invoices"."amount_paid" <= "invoices"."total_amount"),
	CONSTRAINT "invoices_total_equation_chk" CHECK ("invoices"."total_amount" = "invoices"."subtotal" - "invoices"."discount_amount" + "invoices"."tax_amount")
);
--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"sales_order_item_id" uuid,
	"product_variant_id" uuid,
	"description" varchar(240) NOT NULL,
	"sku_snapshot" varchar(80),
	"quantity" integer NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"discount_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"tax_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"total_amount" numeric(12, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_items_qty_pos_chk" CHECK ("invoice_items"."quantity" > 0),
	CONSTRAINT "invoice_items_unit_price_nonneg_chk" CHECK ("invoice_items"."unit_price" >= 0),
	CONSTRAINT "invoice_items_discount_nonneg_chk" CHECK ("invoice_items"."discount_amount" >= 0),
	CONSTRAINT "invoice_items_tax_nonneg_chk" CHECK ("invoice_items"."tax_amount" >= 0),
	CONSTRAINT "invoice_items_total_nonneg_chk" CHECK ("invoice_items"."total_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"payment_number" varchar(60) NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"payment_date" date NOT NULL,
	"payment_method" varchar(32) NOT NULL,
	"reference" varchar(120),
	"notes" text,
	"status" varchar(32) DEFAULT 'ACTIVE' NOT NULL,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "payments_company_payment_number_uq" UNIQUE("company_id","payment_number"),
	CONSTRAINT "payments_amount_pos_chk" CHECK ("payments"."amount" > 0),
	CONSTRAINT "payments_method_chk" CHECK ("payments"."payment_method" IN ('CASH', 'BANK_TRANSFER', 'CARD', 'CHECK', 'OTHER')),
	CONSTRAINT "payments_status_chk" CHECK ("payments"."status" IN ('ACTIVE', 'VOIDED'))
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"expense_number" varchar(60) NOT NULL,
	"vendor_name" varchar(160) NOT NULL,
	"description" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"expense_date" date NOT NULL,
	"status" varchar(32) DEFAULT 'DRAFT' NOT NULL,
	"reference" varchar(120),
	"receipt_file_id" uuid,
	"notes" text,
	"recorded_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "expenses_company_expense_number_uq" UNIQUE("company_id","expense_number"),
	CONSTRAINT "expenses_amount_pos_chk" CHECK ("expenses"."amount" > 0),
	CONSTRAINT "expenses_status_chk" CHECK ("expenses"."status" IN ('DRAFT', 'RECORDED', 'VOIDED'))
);
--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_customer_fk" FOREIGN KEY ("company_id","customer_id") REFERENCES "public"."customers"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_so_fk" FOREIGN KEY ("company_id","sales_order_id") REFERENCES "public"."sales_orders"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_company_invoice_fk" FOREIGN KEY ("company_id","invoice_id") REFERENCES "public"."invoices"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_company_so_item_fk" FOREIGN KEY ("company_id","sales_order_item_id") REFERENCES "public"."sales_order_items"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_company_variant_fk" FOREIGN KEY ("company_id","product_variant_id") REFERENCES "public"."product_variants"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_company_invoice_fk" FOREIGN KEY ("company_id","invoice_id") REFERENCES "public"."invoices"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_category_fk" FOREIGN KEY ("company_id","category_id") REFERENCES "public"."expense_categories"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_receipt_file_fk" FOREIGN KEY ("company_id","receipt_file_id") REFERENCES "public"."files"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_company_name_uq" ON "expense_categories" USING btree ("company_id",lower("name")) WHERE "expense_categories"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "expense_categories_company_status_idx" ON "expense_categories" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "expense_categories_company_deleted_idx" ON "expense_categories" USING btree ("company_id","deleted_at");--> statement-breakpoint
CREATE INDEX "invoices_company_status_idx" ON "invoices" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "invoices_company_customer_idx" ON "invoices" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "invoices_company_so_idx" ON "invoices" USING btree ("company_id","sales_order_id");--> statement-breakpoint
CREATE INDEX "invoices_company_due_date_idx" ON "invoices" USING btree ("company_id","due_date");--> statement-breakpoint
CREATE INDEX "invoices_company_created_idx" ON "invoices" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "invoice_items_company_invoice_idx" ON "invoice_items" USING btree ("company_id","invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_items_company_so_item_idx" ON "invoice_items" USING btree ("company_id","sales_order_item_id");--> statement-breakpoint
CREATE INDEX "payments_company_invoice_idx" ON "payments" USING btree ("company_id","invoice_id");--> statement-breakpoint
CREATE INDEX "payments_company_status_idx" ON "payments" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "payments_company_payment_date_idx" ON "payments" USING btree ("company_id","payment_date");--> statement-breakpoint
CREATE INDEX "payments_company_created_idx" ON "payments" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "expenses_company_status_idx" ON "expenses" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "expenses_company_category_idx" ON "expenses" USING btree ("company_id","category_id");--> statement-breakpoint
CREATE INDEX "expenses_company_expense_date_idx" ON "expenses" USING btree ("company_id","expense_date");--> statement-breakpoint
CREATE INDEX "expenses_company_created_idx" ON "expenses" USING btree ("company_id","created_at");
