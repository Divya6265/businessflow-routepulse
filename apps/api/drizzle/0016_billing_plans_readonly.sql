-- Ensure global billing_plans catalog is strictly read-only for app_runtime
REVOKE INSERT, UPDATE, DELETE ON public.billing_plans FROM app_runtime;
