create table companies (
  id bigint generated always as identity primary key,
  domain text not null unique,
  name text not null,
  sector text,
  employees integer,
  city text,
  region text,
  country text,
  attributes jsonb not null default '{}'::jsonb,
  enrichment_status text not null default 'pending' check (enrichment_status in ('pending', 'enriched', 'not_found', 'partial', 'failed')),
  enrichment_attempts integer not null default 0,
  enrichment_error text,
  enriched_at timestamptz,
  next_enrichment_at timestamptz,
  crm_id text,
  created_at timestamptz not null default now()
);

create table leads (
  id bigint generated always as identity primary key,
  source text not null check (source in ('website_form', 'csv_import')),
  source_id text not null,
  email text not null,
  email_normalized text not null unique,
  first_name text not null,
  last_name text not null,
  job_title text,
  phone text,
  company_id bigint references companies (id),
  need text,
  consent_basis text not null,
  language text not null default 'en',
  status text not null default 'received' check (status in ('received', 'enriching', 'enrichment_pending', 'qualifying', 'qualified', 'synced', 'drafted', 'disqualified', 'suppressed', 'needs_review')),
  tier text check (tier in ('hot', 'warm', 'cold', 'disqualified')),
  score integer check (score between 0 and 100),
  rules_version text,
  ai_summary text,
  ai_category text,
  ai_timeline text,
  owner_email text,
  crm_contact_id text,
  crm_deal_id text,
  crm_task_id text,
  correlation_id text not null,
  duplicate_hits integer not null default 0,
  received_at timestamptz not null,
  qualified_at timestamptz,
  synced_at timestamptz,
  anonymised_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_id)
);

create table lead_sources (
  lead_id bigint not null references leads (id) on delete cascade,
  source text not null,
  source_id text not null,
  seen_at timestamptz not null default now(),
  primary key (source, source_id)
);

create table score_details (
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads (id) on delete cascade,
  rules_version text not null,
  criterion text not null,
  points integer not null,
  max_points integer not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create table suppression_list (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('email', 'domain')),
  value text not null,
  reason text not null,
  added_by text not null,
  created_at timestamptz not null default now(),
  unique (kind, value)
);

create table outreach_drafts (
  id bigint generated always as identity primary key,
  lead_id bigint not null references leads (id) on delete cascade,
  subject text not null,
  body text not null,
  owner_email text not null,
  model text not null,
  status text not null default 'draft' check (status in ('draft', 'discarded')),
  created_at timestamptz not null default now()
);

create table imports (
  id bigint generated always as identity primary key,
  file_name text not null,
  list_source text not null,
  imported_by text not null,
  total_rows integer not null,
  accepted_rows integer not null,
  rejected_rows integer not null,
  rejections jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table execution_events (
  id bigint generated always as identity primary key,
  lead_id bigint references leads (id) on delete cascade,
  correlation_id text,
  workflow text not null,
  step text not null,
  outcome text not null check (outcome in ('ok', 'skipped', 'retry', 'failed')),
  detail text,
  duration_ms integer,
  created_at timestamptz not null default now()
);

create index leads_status_idx on leads (status);
create index leads_tier_idx on leads (tier);
create index score_details_lead_idx on score_details (lead_id, rules_version);
create index execution_events_lead_idx on execution_events (lead_id, created_at);
create index execution_events_created_idx on execution_events (created_at);
