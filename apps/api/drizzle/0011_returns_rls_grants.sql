-- Enable and force strict tenant RLS on Phase 7 BusinessFlow RMA Returns tables
ALTER TABLE "sales_returns" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_returns" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_return_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_return_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Strict tenant-owned RLS policies
CREATE POLICY sales_returns_tenant_policy ON "sales_returns"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY sales_return_items_tenant_policy ON "sales_return_items"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
-- Grant DML on Phase 7 RMA Returns tables to app_runtime
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.sales_returns,
  public.sales_return_items
TO app_runtime;
