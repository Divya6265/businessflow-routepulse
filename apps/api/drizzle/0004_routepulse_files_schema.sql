ALTER TABLE "public"."sales_order_items" ADD CONSTRAINT "sales_order_items_company_id_id_uq" UNIQUE("company_id","id");
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"storage_provider" varchar(32) DEFAULT 's3' NOT NULL,
	"bucket" varchar(120) NOT NULL,
	"storage_key" varchar(512) NOT NULL,
	"original_name" varchar(255) NOT NULL,
	"mime_type" varchar(120) NOT NULL,
	"file_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "files_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "files_storage_key_uq" UNIQUE("storage_key"),
	CONSTRAINT "files_file_size_pos_chk" CHECK ("files"."file_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "processed_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"consumer_name" varchar(120) NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processed_events_company_event_consumer_uq" UNIQUE("company_id","event_id","consumer_name")
);
--> statement-breakpoint
CREATE TABLE "drivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid,
	"name" varchar(160) NOT NULL,
	"email" varchar(255),
	"phone" varchar(40),
	"license_number" varchar(80),
	"status" varchar(32) DEFAULT 'ACTIVE' NOT NULL,
	"availability_status" varchar(32) DEFAULT 'AVAILABLE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "drivers_company_id_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"registration_number" varchar(60) NOT NULL,
	"vehicle_type" varchar(60) NOT NULL,
	"capacity" varchar(80),
	"status" varchar(32) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "vehicles_company_id_id_uq" UNIQUE("company_id","id")
);
--> statement-breakpoint
CREATE TABLE "deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"delivery_number" varchar(60) NOT NULL,
	"delivery_date" date NOT NULL,
	"status" varchar(32) DEFAULT 'PENDING' NOT NULL,
	"delivery_address_snapshot" text NOT NULL,
	"recipient_name" varchar(160),
	"recipient_phone" varchar(40),
	"notes" text,
	"failure_reason" text,
	"dispatched_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliveries_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "deliveries_company_delivery_number_uq" UNIQUE("company_id","delivery_number")
);
--> statement-breakpoint
CREATE TABLE "delivery_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"sales_order_item_id" uuid NOT NULL,
	"product_variant_id" uuid NOT NULL,
	"product_name_snapshot" varchar(160) NOT NULL,
	"sku_snapshot" varchar(80) NOT NULL,
	"quantity" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_items_qty_pos_chk" CHECK ("delivery_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "delivery_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"driver_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"status" varchar(32) DEFAULT 'ASSIGNED' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proof_of_delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"received_by" varchar(160) NOT NULL,
	"recipient_signature_file_id" uuid,
	"notes" text,
	"delivered_at" timestamp with time zone NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proof_of_delivery_company_delivery_uq" UNIQUE("company_id","delivery_id")
);
--> statement-breakpoint
CREATE TABLE "delivery_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"attachment_type" varchar(40) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_attachments_company_delivery_file_uq" UNIQUE("company_id","delivery_id","file_id")
);
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processed_events" ADD CONSTRAINT "processed_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_company_so_fk" FOREIGN KEY ("company_id","sales_order_id") REFERENCES "public"."sales_orders"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_company_delivery_fk" FOREIGN KEY ("company_id","delivery_id") REFERENCES "public"."deliveries"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_company_so_item_fk" FOREIGN KEY ("company_id","sales_order_item_id") REFERENCES "public"."sales_order_items"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_items" ADD CONSTRAINT "delivery_items_company_variant_fk" FOREIGN KEY ("company_id","product_variant_id") REFERENCES "public"."product_variants"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_assignments" ADD CONSTRAINT "delivery_assignments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_assignments" ADD CONSTRAINT "delivery_assignments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_assignments" ADD CONSTRAINT "delivery_assignments_company_delivery_fk" FOREIGN KEY ("company_id","delivery_id") REFERENCES "public"."deliveries"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_assignments" ADD CONSTRAINT "delivery_assignments_company_driver_fk" FOREIGN KEY ("company_id","driver_id") REFERENCES "public"."drivers"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_assignments" ADD CONSTRAINT "delivery_assignments_company_vehicle_fk" FOREIGN KEY ("company_id","vehicle_id") REFERENCES "public"."vehicles"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_company_delivery_fk" FOREIGN KEY ("company_id","delivery_id") REFERENCES "public"."deliveries"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_company_signature_file_fk" FOREIGN KEY ("company_id","recipient_signature_file_id") REFERENCES "public"."files"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attachments" ADD CONSTRAINT "delivery_attachments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attachments" ADD CONSTRAINT "delivery_attachments_company_delivery_fk" FOREIGN KEY ("company_id","delivery_id") REFERENCES "public"."deliveries"("company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attachments" ADD CONSTRAINT "delivery_attachments_company_file_fk" FOREIGN KEY ("company_id","file_id") REFERENCES "public"."files"("company_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "files_company_created_idx" ON "files" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "processed_events_company_processed_idx" ON "processed_events" USING btree ("company_id","processed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "drivers_company_license_uq" ON "drivers" USING btree ("company_id","license_number") WHERE "drivers"."deleted_at" IS NULL AND "drivers"."license_number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "drivers_company_status_idx" ON "drivers" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "drivers_company_availability_idx" ON "drivers" USING btree ("company_id","availability_status");--> statement-breakpoint
CREATE INDEX "drivers_company_deleted_idx" ON "drivers" USING btree ("company_id","deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_company_registration_uq" ON "vehicles" USING btree ("company_id","registration_number") WHERE "vehicles"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "vehicles_company_status_idx" ON "vehicles" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "vehicles_company_deleted_idx" ON "vehicles" USING btree ("company_id","deleted_at");--> statement-breakpoint
CREATE INDEX "deliveries_company_status_idx" ON "deliveries" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "deliveries_company_so_idx" ON "deliveries" USING btree ("company_id","sales_order_id");--> statement-breakpoint
CREATE INDEX "deliveries_company_created_idx" ON "deliveries" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "delivery_items_company_delivery_idx" ON "delivery_items" USING btree ("company_id","delivery_id");--> statement-breakpoint
CREATE INDEX "delivery_items_company_so_item_idx" ON "delivery_items" USING btree ("company_id","sales_order_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_assignments_active_driver_uq" ON "delivery_assignments" USING btree ("company_id","driver_id") WHERE "delivery_assignments"."status" = 'IN_TRANSIT';--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_assignments_active_vehicle_uq" ON "delivery_assignments" USING btree ("company_id","vehicle_id") WHERE "delivery_assignments"."status" = 'IN_TRANSIT';--> statement-breakpoint
CREATE INDEX "delivery_assignments_company_delivery_idx" ON "delivery_assignments" USING btree ("company_id","delivery_id");--> statement-breakpoint
CREATE INDEX "delivery_assignments_company_driver_idx" ON "delivery_assignments" USING btree ("company_id","driver_id");--> statement-breakpoint
CREATE INDEX "delivery_assignments_company_vehicle_idx" ON "delivery_assignments" USING btree ("company_id","vehicle_id");--> statement-breakpoint
CREATE INDEX "delivery_attachments_company_delivery_idx" ON "delivery_attachments" USING btree ("company_id","delivery_id");
