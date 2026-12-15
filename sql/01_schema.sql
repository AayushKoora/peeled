-- 01_schema.sql — tables and indexes (§5.2). Never edit after shipping.
create type public.run_mode     as enum ('standard', 'daily', 'guest_import');
create type public.run_status   as enum ('started', 'verified', 'flagged', 'rejected', 'abandoned');
create type public.input_device as enum ('keyboard', 'touch');

-- Public identity. Email stays in auth.users and is never copied here.
create table public.profiles (
  id                  uuid primary key references auth.users(id) on delete cascade,
  player_id           uuid unique not null default gen_random_uuid(),  -- opaque id used on public boards
  username            extensions.citext unique not null
                        check (username::text ~ '^[A-Za-z0-9_]{3,16}$'),
  username_changed_at timestamptz,                                      -- null until the first rename
  share_code          text unique not null default encode(extensions.gen_random_bytes(6), 'hex'),
  guest_imported_at   timestamptz,
  is_admin            boolean not null default false,
  created_at          timestamptz not null default now()
);

-- One row per run: created at start-run, filled at submit-run.
create table public.runs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles(id) on delete cascade,
  mode           public.run_mode not null,
  gen_version    smallint not null default 1,
  seed           bigint not null check (seed between 0 and 4294967295),
  daily_day      date,
  device         public.input_device,
  started_at     timestamptz not null default now(),
  submitted_at   timestamptz,
  status         public.run_status not null default 'started',
  score          int,
  key_log        jsonb,
  summary        jsonb,
  flag_reasons   text[] not null default '{}',
  client_version text,
  constraint daily_has_day check ((mode = 'daily') = (daily_day is not null))
);
create unique index one_daily_per_day on public.runs (user_id, daily_day) where mode = 'daily';
create index runs_by_user  on public.runs (user_id, mode, status);
create index runs_daily    on public.runs (daily_day, score) where mode = 'daily' and status = 'verified';
create index runs_started  on public.runs (started_at)       where status = 'started';

create table public.streaks (
  user_id  uuid primary key references public.profiles(id) on delete cascade,
  current  int not null default 0,
  best     int not null default 0,
  last_day date
);

-- Public board rows. Rebuilt by the server; anyone can read.
create table public.public_scores (
  id          bigint generated always as identity primary key,
  board       text not null check (board in ('alltime', 'daily')),
  device      public.input_device not null,  -- all-time: which board; daily: icon only
  daily_day   date,
  player_id   uuid not null references public.profiles(player_id) on delete cascade,
  username    extensions.citext not null,
  score       int not null,
  run_id      uuid not null references public.runs(id) on delete cascade,
  achieved_at timestamptz not null,
  constraint daily_has_day check ((board = 'daily') = (daily_day is not null))
);
create unique index one_alltime_per_device on public.public_scores (device, player_id) where board = 'alltime';
create unique index one_daily_per_player   on public.public_scores (daily_day, player_id) where board = 'daily';
create index board_alltime on public.public_scores (device, score desc, achieved_at) where board = 'alltime';
create index board_daily   on public.public_scores (daily_day, score desc, achieved_at) where board = 'daily';

create table public.share_opens (
  id         uuid primary key default gen_random_uuid(),
  share_code text not null,
  opened_at  timestamptz not null default now(),
  played     boolean not null default false
);
