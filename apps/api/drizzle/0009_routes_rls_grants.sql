-- Enable and force strict tenant RLS on Phase 6 RoutePulse Route Planning tables
ALTER TABLE "routes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "routes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "route_stops" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "route_stops" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Strict tenant-owned RLS policies
CREATE POLICY routes_tenant_policy ON "routes"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY route_stops_tenant_policy ON "route_stops"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
-- Grant DML on Phase 6 Route Planning tables to app_runtime
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.routes,
  public.route_stops
TO app_runtime;
