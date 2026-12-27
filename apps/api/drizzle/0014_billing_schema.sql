CREATE TABLE "billing_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(60) NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"monthly_price" numeric(12, 2) NOT NULL,
	"yearly_price" numeric(12, 2) NOT NULL,
	"max_users" integer NOT NULL,
	"max_warehouses" integer NOT NULL,
	"max_drivers" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_plans_slug_uq" UNIQUE("slug"),
	CONSTRAINT "billing_plans_monthly_nonneg_chk" CHECK ("billing_plans"."monthly_price" >= 0),
	CONSTRAINT "billing_plans_yearly_nonneg_chk" CHECK ("billing_plans"."yearly_price" >= 0),
	CONSTRAINT "billing_plans_limits_pos_chk" CHECK ("billing_plans"."max_users" > 0 AND "billing_plans"."max_warehouses" > 0 AND "billing_plans"."max_drivers" > 0)
);
--> statement-breakpoint
CREATE TABLE "company_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"status" varchar(32) DEFAULT 'TRIALING' NOT NULL,
	"billing_cycle" varchar(16) DEFAULT 'MONTHLY' NOT NULL,
	"current_period_start" timestamp with time zone DEFAULT now() NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_subscriptions_company_uq" UNIQUE("company_id"),
	CONSTRAINT "company_subscriptions_status_chk" CHECK ("company_subscriptions"."status" IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED')),
	CONSTRAINT "company_subscriptions_cycle_chk" CHECK ("company_subscriptions"."billing_cycle" IN ('MONTHLY', 'YEARLY'))
);
--> statement-breakpoint
ALTER TABLE "company_subscriptions" ADD CONSTRAINT "company_subscriptions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "company_subscriptions" ADD CONSTRAINT "company_subscriptions_plan_id_billing_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."billing_plans"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "company_subscriptions_plan_idx" ON "company_subscriptions" USING btree ("plan_id");
--> statement-breakpoint
CREATE INDEX "company_subscriptions_status_idx" ON "company_subscriptions" USING btree ("status");
--> statement-breakpoint
INSERT INTO "billing_plans" ("slug", "name", "description", "monthly_price", "yearly_price", "max_users", "max_warehouses", "max_drivers", "is_active")
VALUES
  ('starter', 'Starter', 'Core BusinessFlow & RoutePulse operations for small teams.', 49.00, 490.00, 5, 2, 5, true),
  ('growth', 'Growth', 'Multi-warehouse, route planning, finance, and RMA returns for growing businesses.', 149.00, 1490.00, 25, 10, 25, true),
  ('enterprise', 'Enterprise', 'High-scale operations with expanded team, warehouse, and fleet limits.', 399.00, 3990.00, 200, 50, 200, true)
ON CONFLICT ("slug") DO NOTHING;
