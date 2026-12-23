-- Enable and force strict tenant RLS on all 9 Phase 3 RoutePulse & shared integration tables
ALTER TABLE "files" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "files" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "processed_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "processed_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "drivers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "drivers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "vehicles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliveries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliveries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_assignments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_assignments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "proof_of_delivery" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "proof_of_delivery" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_attachments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "delivery_attachments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Strict tenant-owned RLS policies
CREATE POLICY files_tenant_policy ON "files"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY processed_events_tenant_policy ON "processed_events"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY drivers_tenant_policy ON "drivers"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY vehicles_tenant_policy ON "vehicles"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY deliveries_tenant_policy ON "deliveries"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY delivery_items_tenant_policy ON "delivery_items"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY delivery_assignments_tenant_policy ON "delivery_assignments"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY proof_of_delivery_tenant_policy ON "proof_of_delivery"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY delivery_attachments_tenant_policy ON "delivery_attachments"
  FOR ALL
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
--> statement-breakpoint
-- Grant DML on mutable Phase 3 tables and keep processed_events append-only for app_runtime
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.files,
  public.drivers,
  public.vehicles,
  public.deliveries,
  public.delivery_items,
  public.delivery_assignments,
  public.proof_of_delivery,
  public.delivery_attachments
TO app_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.processed_events TO app_runtime;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.processed_events FROM app_runtime;
