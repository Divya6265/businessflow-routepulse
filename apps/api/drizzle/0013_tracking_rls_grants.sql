-- Enable and force strict tenant RLS on Phase 8 RoutePulse GPS tracking table
ALTER TABLE "location_pings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "location_pings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY location_pings_tenant_policy ON "location_pings"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
-- Keep location_pings append-only for app_runtime
GRANT SELECT, INSERT ON public.location_pings TO app_runtime;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.location_pings FROM app_runtime;
