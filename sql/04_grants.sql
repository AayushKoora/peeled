-- 04_grants.sql: explicit table grants for the Data API roles.
-- Supabase is moving new projects from "new public tables are granted to anon/authenticated
-- automatically" to "nothing is granted until you grant it" (the "Automatically expose new
-- tables" option). 00-03 were written for the old default. This file gives the same result
-- under either default: RLS (02) still decides which rows each role sees.
-- Paste once on the dev project and once on the prod project, after 00-03.

-- Browser roles: read only. RLS limits reads to your own profile/runs/streak and the boards.
grant select on public.profiles, public.runs, public.streaks, public.public_scores, public.share_opens
  to anon, authenticated;
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;

-- Server role (Netlify functions use the secret key): full table access, bypasses RLS.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
