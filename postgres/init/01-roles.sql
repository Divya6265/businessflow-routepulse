-- Provision dedicated non-superuser NOBYPASSRLS runtime role and dev/test databases
-- Executed automatically on initial PostgreSQL container boot via /docker-entrypoint-initdb.d

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime WITH
      LOGIN
      PASSWORD 'app_runtime_dev'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOBYPASSRLS
      NOREPLICATION;
  END IF;
END
$$;

SELECT 'CREATE DATABASE businessflow_routepulse_test OWNER postgres'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_database WHERE datname = 'businessflow_routepulse_test'
)\gexec

GRANT CONNECT ON DATABASE businessflow_routepulse TO app_runtime;
GRANT CONNECT ON DATABASE businessflow_routepulse_test TO app_runtime;

\connect businessflow_routepulse

GRANT USAGE ON SCHEMA public TO app_runtime;
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA pgboss TO app_runtime;

\connect businessflow_routepulse_test

GRANT USAGE ON SCHEMA public TO app_runtime;
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA pgboss TO app_runtime;
