-- 03_functions.sql — server-only database functions (§5.5). Never edit after shipping.
-- All are plain (security invoker) functions callable only by service_role (the Netlify Functions).

-- Rebuild a player's public board rows from their runs (always correct, cheap per player).
create or replace function public.rebuild_public_scores(p_user uuid)
returns void language plpgsql set search_path = '' as $$
declare v_player uuid; v_name extensions.citext;
begin
  select player_id, username into v_player, v_name from public.profiles where id = p_user;
  if v_player is null then return; end if;

  delete from public.public_scores where player_id = v_player;

  insert into public.public_scores (board, device, daily_day, player_id, username, score, run_id, achieved_at)
  select distinct on (r.device) 'alltime', r.device, null, v_player, v_name, r.score, r.id, r.submitted_at
  from public.runs r
  where r.user_id = p_user and r.mode = 'standard' and r.status = 'verified'
  order by r.device, r.score desc, r.submitted_at asc;

  insert into public.public_scores (board, device, daily_day, player_id, username, score, run_id, achieved_at)
  select 'daily', r.device, r.daily_day, v_player, v_name, r.score, r.id, r.submitted_at
  from public.runs r
  where r.user_id = p_user and r.mode = 'daily' and r.status = 'verified';
end $$;

-- Streak = consecutive Daily days with a verified OR flagged run. Recomputed, never incremented,
-- so late reviews and out-of-order submits can't corrupt it.
create or replace function public.recompute_streak(p_user uuid)
returns void language plpgsql set search_path = '' as $$
declare v_current int := 0; v_best int := 0; v_last date;
begin
  with days as (
    select distinct daily_day as d from public.runs
    where user_id = p_user and mode = 'daily' and status in ('verified', 'flagged')
  ), grouped as (
    select d, d - (row_number() over (order by d))::int as grp from days
  ), islands as (
    select count(*)::int as len, max(d) as last_d from grouped group by grp
  )
  select coalesce(max(len), 0) into v_best from islands;

  with days as (
    select distinct daily_day as d from public.runs
    where user_id = p_user and mode = 'daily' and status in ('verified', 'flagged')
  ), grouped as (
    select d, d - (row_number() over (order by d))::int as grp from days
  ), islands as (
    select count(*)::int as len, max(d) as last_d from grouped group by grp
  )
  select len, last_d into v_current, v_last from islands order by last_d desc limit 1;

  insert into public.streaks (user_id, current, best, last_day)
  values (p_user, coalesce(v_current, 0), v_best, v_last)
  on conflict (user_id) do update
    set current = excluded.current, best = excluded.best, last_day = excluded.last_day;
end $$;

-- Called once by submit-run. Fails if the run isn't open, so double submits can't write twice.
create or replace function public.finish_run(
  p_run uuid, p_status public.run_status, p_score int, p_device public.input_device,
  p_key_log jsonb, p_summary jsonb, p_flags text[], p_client_version text)
returns void language plpgsql set search_path = '' as $$
declare v_user uuid; v_mode public.run_mode;
begin
  update public.runs
     set status = p_status, score = p_score, device = p_device, key_log = p_key_log,
         summary = p_summary, flag_reasons = p_flags, client_version = p_client_version,
         submitted_at = now()
   where id = p_run and status = 'started'
  returning user_id, mode into v_user, v_mode;
  if v_user is null then raise exception 'run_not_open'; end if;

  perform public.rebuild_public_scores(v_user);
  if v_mode = 'daily' then perform public.recompute_streak(v_user); end if;
end $$;

-- Manual review, run from the Supabase SQL editor:  select public.review_run('<run id>', 'verified');
create or replace function public.review_run(p_run uuid, p_decision public.run_status)
returns void language plpgsql set search_path = '' as $$
declare v_user uuid; v_mode public.run_mode;
begin
  if p_decision not in ('verified', 'rejected') then raise exception 'bad_decision'; end if;
  update public.runs set status = p_decision
   where id = p_run and status = 'flagged'
  returning user_id, mode into v_user, v_mode;
  if v_user is null then raise exception 'run_not_flagged'; end if;
  perform public.rebuild_public_scores(v_user);
  if v_mode = 'daily' then perform public.recompute_streak(v_user); end if;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant  execute on all functions in schema public to service_role;
