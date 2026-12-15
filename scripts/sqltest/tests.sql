-- Runs after supabase_stub.sql and sql/00–03. Every block raises on failure.
\set ON_ERROR_STOP on
create schema if not exists t;
create or replace function t.expect_error(sql text, fragment text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'expected an error containing "%" from: %', fragment, sql;
exception when others then
  if sqlerrm not like '%' || fragment || '%' then
    raise exception 'wrong error for %: % (wanted %)', sql, sqlerrm, fragment;
  end if;
end $$;
grant usage on schema t to anon, authenticated, service_role;
grant execute on function t.expect_error(text, text) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.com');

set role service_role;
insert into public.profiles (id, username) values
  ('00000000-0000-0000-0000-00000000000a', 'Alice_1'),
  ('00000000-0000-0000-0000-00000000000b', 'bob');

-- usernames: shape check and case-insensitive uniqueness
select t.expect_error($$insert into public.profiles (id, username) values ('00000000-0000-0000-0000-00000000000b', 'ab')$$, 'check');
select t.expect_error($$update public.profiles set username = 'BOB' where username = 'Alice_1'$$, 'duplicate key');

-- standard runs and the all-time board
create temp table r (k text primary key, id uuid);
grant all on r to service_role;
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a'; rid uuid;
begin
  insert into public.runs (user_id, mode, seed) values (a, 'standard', 1) returning runs.id into rid;
  perform public.finish_run(rid, 'verified', 40, 'keyboard', '[]', '{}', '{}', 't');
  insert into public.runs (user_id, mode, seed) values (a, 'standard', 2) returning runs.id into rid;
  perform public.finish_run(rid, 'verified', 50, 'keyboard', '[]', '{}', '{}', 't');
  insert into r values ('best', rid);
  insert into public.runs (user_id, mode, seed) values (a, 'standard', 3) returning runs.id into rid;
  perform public.finish_run(rid, 'verified', 30, 'touch', '[]', '{}', '{}', 't');
  insert into public.runs (user_id, mode, seed) values (a, 'standard', 4) returning runs.id into rid;
  perform public.finish_run(rid, 'flagged', 99, 'keyboard', '[]', '{}', '{jump}', 't');
  insert into r values ('flagged_std', rid);
  insert into public.runs (user_id, mode, seed) values (a, 'guest_import', 5) returning runs.id into rid;
  update public.runs set status = 'verified', score = 120, device = 'keyboard', submitted_at = now() where runs.id = rid;
  perform public.rebuild_public_scores(a);
end $$;

do $$
begin
  assert (select count(*) from public.public_scores where board = 'alltime') = 2, 'two all-time rows (keyboard, touch)';
  assert (select score from public.public_scores where board = 'alltime' and device = 'keyboard') = 50, 'keyboard best is 50 (flagged 99 and guest_import 120 hidden)';
  assert (select score from public.public_scores where board = 'alltime' and device = 'touch') = 30, 'touch best is 30';
  assert (select username::text from public.public_scores limit 1) = 'Alice_1', 'board carries the username';
end $$;

-- double submit is refused
select t.expect_error(format($$select public.finish_run(%L, 'verified', 1, 'keyboard', '[]', '{}', '{}', 't')$$, (select id from r where k = 'best')), 'run_not_open');

-- review: flagged standard 99 becomes the best once verified
select public.review_run((select id from r where k = 'flagged_std'), 'verified');
do $$ begin
  assert (select score from public.public_scores where board = 'alltime' and device = 'keyboard') = 99, 'reviewed run reaches the board';
end $$;
select t.expect_error(format($$select public.review_run(%L, 'verified')$$, (select id from r where k = 'flagged_std')), 'run_not_flagged');
select t.expect_error(format($$select public.review_run(%L, 'abandoned')$$, (select id from r where k = 'best')), 'bad_decision');

-- Daily runs and streaks: days 1,2,3 verified, 4 rejected, 5 flagged, 6 verified
do $$
declare a uuid := '00000000-0000-0000-0000-00000000000a'; rid uuid; d int;
  st public.run_status[] := array['verified','verified','verified','rejected','flagged','verified']::public.run_status[];
begin
  for d in 1..6 loop
    insert into public.runs (user_id, mode, seed, daily_day) values (a, 'daily', d, date '2027-01-01' + d) returning runs.id into rid;
    perform public.finish_run(rid, st[d], 40 + d, case when d % 2 = 0 then 'touch' else 'keyboard' end::public.input_device, '[]', '{}', '{}', 't');
    if d = 5 then insert into r values ('flagged_daily', rid); end if;
  end loop;
end $$;
do $$ declare s record;
begin
  select * into s from public.streaks where user_id = '00000000-0000-0000-0000-00000000000a';
  assert s.current = 2 and s.best = 3 and s.last_day = date '2027-01-07', format('streak current 2, best 3, last 2027-01-07; got %s/%s/%s', s.current, s.best, s.last_day);
  assert (select count(*) from public.public_scores where board = 'daily') = 4, 'only the 4 verified Dailies are on the Daily board';
end $$;
select t.expect_error($$insert into public.runs (user_id, mode, seed, daily_day) values ('00000000-0000-0000-0000-00000000000a', 'daily', 9, date '2027-01-02')$$, 'one_daily_per_day');
select t.expect_error($$insert into public.runs (user_id, mode, seed) values ('00000000-0000-0000-0000-00000000000a', 'daily', 9)$$, 'daily_has_day');
select t.expect_error($$insert into public.runs (user_id, mode, seed) values ('00000000-0000-0000-0000-00000000000a', 'standard', 4294967296)$$, 'check');
select public.review_run((select id from r where k = 'flagged_daily'), 'verified');
do $$ begin
  assert (select count(*) from public.public_scores where board = 'daily') = 5, 'reviewed Daily reaches the board';
  assert (select current from public.streaks where user_id = '00000000-0000-0000-0000-00000000000a') = 2, 'streak unchanged by review';
end $$;

-- one run for B so cross-user reads can be checked
insert into public.runs (user_id, mode, seed) values ('00000000-0000-0000-0000-00000000000b', 'standard', 7);
insert into public.share_opens (share_code) values ('abc');
reset role;

-- anon: reads only public_scores, writes nothing, calls nothing
set role anon;
do $$ begin
  assert (select count(*) from public.runs) = 0, 'anon sees no runs';
  assert (select count(*) from public.profiles) = 0, 'anon sees no profiles';
  assert (select count(*) from public.streaks) = 0, 'anon sees no streaks';
  assert (select count(*) from public.share_opens) = 0, 'anon sees no share opens';
  assert (select count(*) from public.public_scores) > 0, 'anon reads the boards';
end $$;
select t.expect_error($$insert into public.runs (user_id, mode, seed) values ('00000000-0000-0000-0000-00000000000a', 'standard', 1)$$, 'permission denied');
select t.expect_error($$insert into public.public_scores (board, device, player_id, username, score, run_id, achieved_at) select 'alltime', 'keyboard', player_id, 'x', 999, gen_random_uuid(), now() from public.public_scores limit 1$$, 'permission denied');
select t.expect_error($$update public.public_scores set score = 999$$, 'permission denied');
select t.expect_error($$delete from public.public_scores$$, 'permission denied');
select t.expect_error(format($$select public.finish_run(%L, 'verified', 999, 'keyboard', '[]', '{}', '{}', 'x')$$, gen_random_uuid()), 'permission denied');
select t.expect_error($$select public.rebuild_public_scores('00000000-0000-0000-0000-00000000000a')$$, 'permission denied');
select t.expect_error($$select public.recompute_streak('00000000-0000-0000-0000-00000000000a')$$, 'permission denied');
select t.expect_error($$select public.review_run(gen_random_uuid(), 'verified')$$, 'permission denied');
reset role;

-- authenticated as A: own rows only, still no writes or function calls
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.runs) = 11, format('A sees own 11 runs, got %s', (select count(*) from public.runs));
  assert (select count(*) from public.runs where user_id = '00000000-0000-0000-0000-00000000000b') = 0, 'A cannot see B''s runs';
  assert (select count(*) from public.profiles) = 1, 'A sees only own profile';
  assert (select count(*) from public.streaks) = 1, 'A sees own streak';
end $$;
select t.expect_error($$update public.runs set score = 999$$, 'permission denied');
select t.expect_error($$insert into public.streaks (user_id, current) values ('00000000-0000-0000-0000-00000000000a', 99)$$, 'permission denied');
select t.expect_error($$update public.profiles set is_admin = true$$, 'permission denied');
select t.expect_error(format($$select public.finish_run(%L, 'verified', 999, 'keyboard', '[]', '{}', '{}', 'x')$$, gen_random_uuid()), 'permission denied');
reset request.jwt.claim.sub;
reset role;

-- no security definer functions, and every function pins its search_path (Security Advisor)
do $$ begin
  assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef), 'no security definer functions';
  assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and p.proconfig is null), 'every function sets search_path';
  assert not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity), 'RLS on for every public table';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and cmd <> 'SELECT'), 'no write policies';
end $$;

-- deleting the auth user removes everything of theirs
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert (select count(*) from public.runs where user_id = '00000000-0000-0000-0000-00000000000a') = 0, 'runs cascade';
  assert (select count(*) from public.public_scores) = 0, 'board rows cascade';
  assert (select count(*) from public.streaks) = 0, 'streak cascades';
  assert (select count(*) from public.profiles) = 1, 'B''s profile remains';
end $$;
\echo ALL SQL TESTS PASSED
