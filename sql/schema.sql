-- PageLens PostgreSQL Schema (Supabase / Vercel Postgres compatible)
-- Run this migration once against your database before enabling SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.

create table if not exists audits (
  id text primary key,
  org_id text not null default 'default',
  audit_type text not null check (audit_type in ('full', 'originality')),
  scoring_version text not null,
  created_at timestamptz not null default now(),
  input_mode text not null check (input_mode in ('url', 'html', 'copy')),
  source text not null default 'web' check (source in ('web', 'extension', 'batch')),
  target_url text,
  normalized_url text,
  title text not null,
  overall_score integer,
  overall_grade text,
  verdict_title text not null,
  executive_summary text not null,
  originality_score integer not null,
  ai_probability integer not null,
  originality_verdict text not null,
  report_json jsonb not null
);

-- Safe migration for existing deployments created before org_id tenancy
alter table if exists public.audits add column if not exists org_id text not null default 'default';

create index if not exists idx_audits_org_created on audits (org_id, created_at desc);
create index if not exists idx_audits_created_at on audits (created_at desc);
create index if not exists idx_audits_normalized_url_version
  on audits (org_id, normalized_url, scoring_version, created_at desc);
create index if not exists idx_audits_type on audits (org_id, audit_type);

create table if not exists pillar_scores (
  id bigserial primary key,
  audit_id text not null references audits(id) on delete cascade,
  org_id text not null default 'default',
  pillar_id text not null check (pillar_id in ('uiux', 'practicality', 'aesthetics', 'performance', 'accessibility')),
  score integer not null,
  grade text not null,
  source text not null check (source in ('measured', 'estimated', 'mixed')),
  calculation_note text not null,
  unique (audit_id, pillar_id)
);

alter table if exists public.pillar_scores add column if not exists org_id text not null default 'default';
create index if not exists idx_pillar_scores_audit_id on pillar_scores (audit_id);
create index if not exists idx_pillar_scores_org_id on pillar_scores (org_id);

create table if not exists checks (
  id bigserial primary key,
  audit_id text not null references audits(id) on delete cascade,
  org_id text not null default 'default',
  pillar_id text not null check (pillar_id in ('uiux', 'practicality', 'aesthetics', 'performance', 'accessibility')),
  check_id text not null,
  label text not null,
  weight numeric(6,2) not null,
  points_earned numeric(6,2) not null,
  passed boolean not null,
  status text not null check (status in ('pass', 'warn', 'fail')),
  evidence text not null
);

alter table if exists public.checks add column if not exists org_id text not null default 'default';
create index if not exists idx_checks_audit_id on checks (audit_id);
create index if not exists idx_checks_org_id on checks (org_id);
create index if not exists idx_checks_failed_lookup on checks (org_id, passed, check_id, pillar_id);

create table if not exists metrics_raw (
  id bigserial primary key,
  audit_id text not null unique references audits(id) on delete cascade,
  org_id text not null default 'default',
  page_metrics jsonb,
  pagespeed jsonb,
  axe_violations jsonb,
  rendered_metrics jsonb,
  web_matches jsonb,
  captured_at timestamptz not null default now()
);

alter table if exists public.metrics_raw add column if not exists org_id text not null default 'default';
create index if not exists idx_metrics_raw_org_id on metrics_raw (org_id);

create table if not exists org_accounts (
  id text primary key,
  org_id text not null,
  email text not null unique,
  password_hash text not null,
  role text not null check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

create index if not exists idx_org_accounts_org_id on org_accounts (org_id);

create table if not exists audit_logs (
  id text primary key,
  org_id text not null,
  actor text not null,
  action text not null,
  target text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_org_created on audit_logs (org_id, created_at desc);

-- Enable Row-Level Security on every table
alter table if exists public.audits enable row level security;
alter table if exists public.pillar_scores enable row level security;
alter table if exists public.checks enable row level security;
alter table if exists public.metrics_raw enable row level security;
alter table if exists public.org_accounts enable row level security;
alter table if exists public.audit_logs enable row level security;

-- Per-organization RLS policies for authenticated Supabase JWT callers
drop policy if exists audits_org_isolation on public.audits;
create policy audits_org_isolation on public.audits
  for all to authenticated
  using (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'))
  with check (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'));

drop policy if exists pillar_scores_org_isolation on public.pillar_scores;
create policy pillar_scores_org_isolation on public.pillar_scores
  for all to authenticated
  using (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'))
  with check (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'));

drop policy if exists checks_org_isolation on public.checks;
create policy checks_org_isolation on public.checks
  for all to authenticated
  using (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'))
  with check (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'));

drop policy if exists metrics_raw_org_isolation on public.metrics_raw;
create policy metrics_raw_org_isolation on public.metrics_raw
  for all to authenticated
  using (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'))
  with check (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'));

drop policy if exists audit_logs_org_read on public.audit_logs;
create policy audit_logs_org_read on public.audit_logs
  for select to authenticated
  using (org_id = (auth.jwt() -> 'app_metadata' ->> 'org_id'));

-- org_accounts has NO authenticated/anon policies; backend service_role only.

-- Explicit grants for backend service_role (never expose service_role key to browsers)
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.audits to service_role;
grant select, insert, update, delete on table public.pillar_scores to service_role;
grant select, insert, update, delete on table public.checks to service_role;
grant select, insert, update, delete on table public.metrics_raw to service_role;
grant select, insert, update, delete on table public.org_accounts to service_role;
grant select, insert, update, delete on table public.audit_logs to service_role;
grant usage, select on sequence public.pillar_scores_id_seq to service_role;
grant usage, select on sequence public.checks_id_seq to service_role;
grant usage, select on sequence public.metrics_raw_id_seq to service_role;
