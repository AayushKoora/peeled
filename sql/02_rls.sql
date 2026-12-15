-- 02_rls.sql — row level security (§5.4). Never edit after shipping.
alter table public.profiles      enable row level security;
alter table public.runs          enable row level security;
alter table public.streaks       enable row level security;
alter table public.public_scores enable row level security;
alter table public.share_opens   enable row level security;

create policy own_profile on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy own_runs    on public.runs     for select to authenticated using ((select auth.uid()) = user_id);
create policy own_streak  on public.streaks  for select to authenticated using ((select auth.uid()) = user_id);
create policy read_boards on public.public_scores for select to anon, authenticated using (true);
-- share_opens: no policies (server only).

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
