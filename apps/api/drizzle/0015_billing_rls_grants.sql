-- Enable and force strict tenant RLS on company_subscriptions
ALTER TABLE "company_subscriptions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "company_subscriptions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY company_subscriptions_tenant_policy ON "company_subscriptions"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
-- Global read-only catalog for billing_plans; DML on company_subscriptions for app_runtime
GRANT SELECT ON public.billing_plans TO app_runtime;
--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON public.billing_plans FROM app_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_subscriptions TO app_runtime;
