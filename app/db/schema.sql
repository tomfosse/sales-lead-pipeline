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

create index leads_status_idx on leads (status);
create index leads_tier_idx on leads (tier);
