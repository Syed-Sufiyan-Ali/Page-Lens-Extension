-- PageLens PostgreSQL Schema (Supabase / Vercel Postgres compatible)
-- Run this migration once against your database before enabling SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.

create table if not exists audits (
  id text primary key,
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

create index if not exists idx_audits_created_at on audits (created_at desc);
create index if not exists idx_audits_normalized_url_version
  on audits (normalized_url, scoring_version, created_at desc);
create index if not exists idx_audits_type on audits (audit_type);

create table if not exists pillar_scores (
  id bigserial primary key,
  audit_id text not null references audits(id) on delete cascade,
  pillar_id text not null check (pillar_id in ('uiux', 'practicality', 'aesthetics', 'performance', 'accessibility')),
  score integer not null,
  grade text not null,
  source text not null check (source in ('measured', 'estimated', 'mixed')),
  calculation_note text not null,
  unique (audit_id, pillar_id)
);

create index if not exists idx_pillar_scores_audit_id on pillar_scores (audit_id);

create table if not exists checks (
  id bigserial primary key,
  audit_id text not null references audits(id) on delete cascade,
  pillar_id text not null check (pillar_id in ('uiux', 'practicality', 'aesthetics', 'performance', 'accessibility')),
  check_id text not null,
  label text not null,
  weight numeric(6,2) not null,
  points_earned numeric(6,2) not null,
  passed boolean not null,
  status text not null check (status in ('pass', 'warn', 'fail')),
  evidence text not null
);

create index if not exists idx_checks_audit_id on checks (audit_id);
create index if not exists idx_checks_failed_lookup on checks (passed, check_id, pillar_id);

create table if not exists metrics_raw (
  id bigserial primary key,
  audit_id text not null unique references audits(id) on delete cascade,
  page_metrics jsonb,
  pagespeed jsonb,
  axe_violations jsonb,
  rendered_metrics jsonb,
  web_matches jsonb,
  captured_at timestamptz not null default now()
);

-- Keep tables locked to backend service_role only (prevents public anon read/write)
alter table if exists public.audits enable row level security;
alter table if exists public.pillar_scores enable row level security;
alter table if exists public.checks enable row level security;
alter table if exists public.metrics_raw enable row level security;

-- Explicit privileges required by newer Supabase projects where service_role lacks default table grants
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.audits to service_role;
grant select, insert, update, delete on table public.pillar_scores to service_role;
grant select, insert, update, delete on table public.checks to service_role;
grant select, insert, update, delete on table public.metrics_raw to service_role;
grant usage, select on sequence public.pillar_scores_id_seq to service_role;
grant usage, select on sequence public.checks_id_seq to service_role;
grant usage, select on sequence public.metrics_raw_id_seq to service_role;

