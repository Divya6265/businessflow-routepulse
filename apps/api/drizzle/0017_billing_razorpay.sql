-- Add Razorpay checkout & webhook tracking columns to company_subscriptions
ALTER TABLE "company_subscriptions"
  ADD COLUMN "razorpay_order_id" varchar(120),
  ADD COLUMN "razorpay_payment_id" varchar(120),
  ADD COLUMN "pending_plan_slug" varchar(60),
  ADD COLUMN "pending_billing_cycle" varchar(16);
--> statement-breakpoint
CREATE UNIQUE INDEX "company_subscriptions_razorpay_order_uq"
  ON "company_subscriptions" USING btree ("razorpay_order_id")
  WHERE "company_subscriptions"."razorpay_order_id" IS NOT NULL;
