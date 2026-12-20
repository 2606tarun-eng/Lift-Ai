-- LiftGuard AI - operational logs for the free-tier Supabase project.
-- Run this in the Supabase SQL editor after 001_init.sql (or with psql).
-- No FK to auth.users: hackathon/demo users are identified by a simple text id,
-- so analysis results can be stored without forcing a sign-in flow. Service
-- role writes bypass RLS; the browser never receives the service-role key.

create table if not exists public.analysis_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'demo-user',
  job_id text not null,
  exercise text not null,
  form_score_pct numeric(5, 2) not null,
  peak_weight_kg numeric(6, 2) not null default 0,
  rep_count integer not null default 0,
  target_reps integer not null default 1,
  frame_count integer not null default 0,
  error_count integer not null default 0,
  fault_codes text[] not null default '{}',
  video_url text,
  insights jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists analysis_logs_user_created_idx
  on public.analysis_logs (user_id, created_at desc);

alter table public.analysis_logs enable row level security;

-- Service role reads/writes every row. For a public demo you may optionally add
-- a permissive anon SELECT policy, but keep writes server-side only:
-- create policy "public read analysis logs" on public.analysis_logs for select using (true);
