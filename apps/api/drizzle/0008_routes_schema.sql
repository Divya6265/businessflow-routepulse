CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"route_number" varchar(60) NOT NULL,
	"name" varchar(160) NOT NULL,
	"route_date" date NOT NULL,
	"status" varchar(32) DEFAULT 'DRAFT' NOT NULL,
	"driver_id" uuid,
	"vehicle_id" uuid,
	"notes" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routes_company_id_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "routes_company_route_number_uq" UNIQUE("company_id","route_number"),
	CONSTRAINT "routes_status_chk" CHECK ("routes"."status" IN ('DRAFT', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'))
);
--> statement-breakpoint
CREATE TABLE "route_stops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"stop_sequence" integer NOT NULL,
	"estimated_arrival_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_stops_company_route_delivery_uq" UNIQUE("company_id","route_id","delivery_id"),
	CONSTRAINT "route_stops_sequence_pos_chk" CHECK ("route_stops"."stop_sequence" > 0)
);
--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_company_driver_fk" FOREIGN KEY ("company_id","driver_id") REFERENCES "public"."drivers"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_company_vehicle_fk" FOREIGN KEY ("company_id","vehicle_id") REFERENCES "public"."vehicles"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_company_route_fk" FOREIGN KEY ("company_id","route_id") REFERENCES "public"."routes"("company_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_company_delivery_fk" FOREIGN KEY ("company_id","delivery_id") REFERENCES "public"."deliveries"("company_id","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "routes_active_driver_uq" ON "routes" USING btree ("company_id","driver_id") WHERE "routes"."status" = 'IN_PROGRESS' AND "routes"."driver_id" IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "routes_active_vehicle_uq" ON "routes" USING btree ("company_id","vehicle_id") WHERE "routes"."status" = 'IN_PROGRESS' AND "routes"."vehicle_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "routes_company_status_idx" ON "routes" USING btree ("company_id","status");
--> statement-breakpoint
CREATE INDEX "routes_company_date_idx" ON "routes" USING btree ("company_id","route_date");
--> statement-breakpoint
CREATE INDEX "routes_company_driver_idx" ON "routes" USING btree ("company_id","driver_id");
--> statement-breakpoint
CREATE INDEX "routes_company_vehicle_idx" ON "routes" USING btree ("company_id","vehicle_id");
--> statement-breakpoint
CREATE INDEX "route_stops_company_route_seq_idx" ON "route_stops" USING btree ("company_id","route_id","stop_sequence");
--> statement-breakpoint
CREATE INDEX "route_stops_company_delivery_idx" ON "route_stops" USING btree ("company_id","delivery_id");
