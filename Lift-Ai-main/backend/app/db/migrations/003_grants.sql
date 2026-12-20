-- Supabase SQL Editor me ye bhi chalao (002 ke baad).
-- Nayi Supabase projects me SQL Editor se banayi tables par service_role ko
-- default privileges nahi milte; isliye explicit GRANT zaroori hai.
-- RLS on hai par service_role usse bypass karta hai.

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select on public.analysis_logs to anon;

-- Verify (optional):
-- select table_name, grantee, privilege_type
-- from information_schema.role_table_grants
-- where table_name = 'analysis_logs' and grantee = 'service_role';
