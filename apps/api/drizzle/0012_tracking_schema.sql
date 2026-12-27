CREATE TABLE "location_pings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"driver_id" uuid NOT NULL,
	"delivery_id" uuid,
	"route_id" uuid,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"accuracy_meters" double precision,
	"speed_kph" double precision,
	"heading_degrees" double precision,
	"notes" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_pings_lat_chk" CHECK ("location_pings"."latitude" >= -90 AND "location_pings"."latitude" <= 90),
	CONSTRAINT "location_pings_lng_chk" CHECK ("location_pings"."longitude" >= -180 AND "location_pings"."longitude" <= 180),
	CONSTRAINT "location_pings_acc_chk" CHECK ("location_pings"."accuracy_meters" IS NULL OR "location_pings"."accuracy_meters" >= 0),
	CONSTRAINT "location_pings_speed_chk" CHECK ("location_pings"."speed_kph" IS NULL OR "location_pings"."speed_kph" >= 0),
	CONSTRAINT "location_pings_heading_chk" CHECK ("location_pings"."heading_degrees" IS NULL OR ("location_pings"."heading_degrees" >= 0 AND "location_pings"."heading_degrees" <= 360))
);
--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_company_driver_fk" FOREIGN KEY ("company_id","driver_id") REFERENCES "public"."drivers"("company_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_company_delivery_fk" FOREIGN KEY ("company_id","delivery_id") REFERENCES "public"."deliveries"("company_id","id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_company_route_fk" FOREIGN KEY ("company_id","route_id") REFERENCES "public"."routes"("company_id","id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "location_pings_company_driver_time_idx" ON "location_pings" USING btree ("company_id","driver_id","recorded_at");
--> statement-breakpoint
CREATE INDEX "location_pings_company_delivery_time_idx" ON "location_pings" USING btree ("company_id","delivery_id","recorded_at");
--> statement-breakpoint
CREATE INDEX "location_pings_company_route_time_idx" ON "location_pings" USING btree ("company_id","route_id","recorded_at");
