-- Read-only role for the AI Copilot. It can read business data and nothing else.
-- Run once per database as a superuser, after migrations:
--   psql "$ADMIN_DATABASE_URL" -v pw="$COPILOT_DB_PASSWORD" -f scripts/create_readonly_role.sql
-- The password comes from psql's -v option, never from this file.
SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'msme_readonly') AS missing \gset
\if :missing
  CREATE ROLE msme_readonly LOGIN;
\endif
ALTER ROLE msme_readonly PASSWORD :'pw';
ALTER ROLE msme_readonly SET default_transaction_read_only = on;

SELECT format('GRANT CONNECT ON DATABASE %I TO msme_readonly', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO msme_readonly;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM msme_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO msme_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO msme_readonly;
