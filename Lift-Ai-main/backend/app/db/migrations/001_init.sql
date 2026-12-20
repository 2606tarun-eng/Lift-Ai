-- LiftGuard AI - initial PostgreSQL / Supabase schema
-- Run in the Supabase SQL editor or with: psql "$SUPABASE_DB_URL" -f backend/app/db/migrations/001_init.sql
-- Safe to re-run: every object is created with IF NOT EXISTS / OR REPLACE.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at fresh
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  units text not null default 'kg' check (units in ('kg', 'lb')),
  weekly_session_target smallint not null default 5 check (weekly_session_target between 1 and 14),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- lift_sessions: one analysed set / video
-- ---------------------------------------------------------------------------
create table if not exists public.lift_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise text not null check (exercise in ('deadlift', 'back_squat', 'bench_press')),
  demo_case text check (demo_case in ('good_lift', 'lumbar_rounding', 'early_hip_rise')),
  performed_at timestamptz not null default now(),
  form_score_pct numeric(5, 2) not null check (form_score_pct between 0 and 100),
  peak_weight_kg numeric(6, 2) not null check (peak_weight_kg >= 0),
  rep_count smallint not null default 0 check (rep_count >= 0),
  target_reps smallint not null default 5 check (target_reps > 0),
  video_url text,
  insights jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists lift_sessions_user_exercise_date_idx
  on public.lift_sessions (user_id, exercise, performed_at desc);

drop trigger if exists lift_sessions_set_updated_at on public.lift_sessions;
create trigger lift_sessions_set_updated_at
  before update on public.lift_sessions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- rep_metrics: sampled pose frames (mirrors PoseFrame in the shared contract)
-- ---------------------------------------------------------------------------
create table if not exists public.rep_metrics (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.lift_sessions (id) on delete cascade,
  rep_index smallint not null check (rep_index >= 0),
  sample_index smallint not null check (sample_index >= 0),
  timestamp_sec numeric(8, 3) not null check (timestamp_sec >= 0),
  phase text not null check (phase in ('setup', 'slack_pull', 'drive', 'lockout')),
  spine_angle_deg numeric(5, 2) not null,
  hip_angle_deg numeric(5, 2) not null,
  bar_path_offset_m numeric(6, 4) not null,
  status text not null check (status in ('good', 'warning', 'error')),
  landmarks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, sample_index)
);

create index if not exists rep_metrics_session_rep_idx
  on public.rep_metrics (session_id, rep_index);

-- ---------------------------------------------------------------------------
-- error_snapshots: auto-paused fault frames + ideal baselines
-- ---------------------------------------------------------------------------
create table if not exists public.error_snapshots (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.lift_sessions (id) on delete cascade,
  timestamp_sec numeric(8, 3) not null check (timestamp_sec >= 0),
  fault_code text not null check (fault_code in ('lumbar_rounding', 'weak_slack_pull', 'early_hip_rise', 'lockout_stall')),
  label text not null,
  spine_angle_deg numeric(5, 2) not null,
  frame_url text not null,
  ideal_frame_url text not null,
  created_at timestamptz not null default now(),
  unique (session_id, timestamp_sec, fault_code)
);

create index if not exists error_snapshots_session_idx
  on public.error_snapshots (session_id);

-- ---------------------------------------------------------------------------
-- accessory_plans: weakness-based drill prescriptions (AccessoryDrill[])
-- ---------------------------------------------------------------------------
create table if not exists public.accessory_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid references public.lift_sessions (id) on delete set null,
  exercise text not null check (exercise in ('deadlift', 'back_squat', 'bench_press')),
  drills jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists accessory_plans_user_active_idx
  on public.accessory_plans (user_id, is_active);

drop trigger if exists accessory_plans_set_updated_at on public.accessory_plans;
create trigger accessory_plans_set_updated_at
  before update on public.accessory_plans
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: users only touch their own rows.
-- The FastAPI service-role key bypasses RLS for server-side writes.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.lift_sessions enable row level security;
alter table public.rep_metrics enable row level security;
alter table public.error_snapshots enable row level security;
alter table public.accessory_plans enable row level security;

drop policy if exists "profiles_owner_all" on public.profiles;
create policy "profiles_owner_all" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "lift_sessions_owner_all" on public.lift_sessions;
create policy "lift_sessions_owner_all" on public.lift_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "rep_metrics_owner_all" on public.rep_metrics;
create policy "rep_metrics_owner_all" on public.rep_metrics
  for all
  using (exists (select 1 from public.lift_sessions s where s.id = session_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.lift_sessions s where s.id = session_id and s.user_id = auth.uid()));

drop policy if exists "error_snapshots_owner_all" on public.error_snapshots;
create policy "error_snapshots_owner_all" on public.error_snapshots
  for all
  using (exists (select 1 from public.lift_sessions s where s.id = session_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.lift_sessions s where s.id = session_id and s.user_id = auth.uid()));

drop policy if exists "accessory_plans_owner_all" on public.accessory_plans;
create policy "accessory_plans_owner_all" on public.accessory_plans
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Auto-create a profile row when a new auth user signs up
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
