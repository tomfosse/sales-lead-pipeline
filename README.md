<div align="center">

# Sales Lead Pipeline

**Every inbound lead deduplicated, enriched, scored with its reasons and handed to the right rep, without a single email sent on its own.**

The lead qualification pipeline of a B2B software vendor: n8n collects website requests and trade show lists, enriches the company, lets Claude read the need, applies a versioned scoring grid, upserts HubSpot and prepares a first-touch draft for the rep.

[![n8n](https://img.shields.io/badge/n8n-1.110-ea4b71?style=flat-square&logo=n8n&logoColor=white)](https://n8n.io) [![Claude](https://img.shields.io/badge/Claude-Sonnet%204.5-d97757?style=flat-square&logo=anthropic&logoColor=white)](https://www.anthropic.com/claude) [![HubSpot](https://img.shields.io/badge/HubSpot-CRM%20API%20v3-ff7a59?style=flat-square&logo=hubspot&logoColor=white)](https://developers.hubspot.com/docs/api/crm/understanding-the-crm) [![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169e1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org) [![Docker](https://img.shields.io/badge/Docker-Compose-2496ed?style=flat-square&logo=docker&logoColor=white)](https://docs.docker.com/compose/)

[**Try the demo**](https://leads.freelance.tomfosse.com) · [Watch the video (70 s)](docs/demo.mp4) · [Workflows](#the-n8n-workflows) · [Scoring](#an-explainable-score) · [Features](#features) · [Results](#acceptance-results) · [Installation](#installation)

<br />

<img src="docs/screenshots/n8n-intake.png" alt="n8n intake workflow: signed website form and authenticated CSV import, validation, storage and routing by outcome" width="100%" />

</div>

<br />

## At a glance

Kestrel Stock, a fictional vendor of inventory software for small and mid-sized merchants, gets demo requests from its website and lists of contacts from the trade shows it attends. Before this project, a sales assistant copied each one into HubSpot by hand, looked the company up, guessed who should call, and the same buyer met at two shows ended up as two contacts with two deals.

Sales Lead Pipeline takes every request and every authorised list row through the same path: check, merge, enrich, score, sync and prepare the first message. The rep receives a scored lead, the reasons behind the score, a HubSpot task and a draft to review.

- **One contact, however many times it arrives**: the same source id or the same normalized email (case, spaces, `+tag`) is one lead, merged under a lock, so three imports of a list give one contact and one deal.
- **A score anyone can read**: sector fit 30, size 20, expressed need 30, maturity 20. Claude summarises the need and proposes a category; the points come from a versioned grid, each with its reason, and a missing attribute scores 0.
- **Nobody contacted against their will**: opted-out emails and excluded domains are refused at intake, and checked again before a draft is saved and before a task is created.
- **No lead lost when a provider fails**: the enrichment provider is called with a bounded retry; on an outage the lead is kept with what it has and resumed later, and nothing is ever sent automatically.

> **About the integrations.** The demo runs without any third-party account. HubSpot is replaced by a **mock of the HubSpot CRM API v3** (same routes, payloads, 409 conflicts and 429 rate limit) and the company data provider by a **mock enrichment API** with a quota and an outage switch. Claude runs for real when `ANTHROPIC_API_KEY` is set, otherwise a bundled simulator answers in its place. All companies and people are synthetic.

## The n8n workflows

Eight workflows, one per stage, each callable on its own with a `leadId` so any stage can be replayed. **1 · Intake** (above) receives the two entry points: the website form, signed with HMAC-SHA256 and refused if the signature is wrong or older than 5 minutes, and the CSV import, authenticated with a header token.

<img src="docs/screenshots/n8n-enrich.png" alt="Enrichment workflow: provider call, answer classification, bounded retry with a wait, provenance per attribute, pending state on outage" width="100%" />

**2 · Enrich the company** asks the provider for sector, size, website and location, keeps the source and date of each attribute, retries three times on a 429 or 5xx, and keeps the lead as *enrichment pending* if the provider is still down.

<img src="docs/screenshots/n8n-score.png" alt="Qualification workflow: Claude summary with a structured output parser, deterministic scoring code, territory routing" width="100%" />

**3 · Qualify and score** gives the message to Claude, which returns a summary, a need category, a timeline and the tool currently used, then a Code node applies the grid and the territory rules.

<img src="docs/screenshots/n8n-hubspot.png" alt="HubSpot sync workflow: search then create or update the company and the contact, association, deal for hot leads only" width="100%" />

| Workflow | Trigger | What it does |
| -------- | ------- | ------------ |
| **0 · Alert on failure** | Any workflow error | Emails the ops address with the workflow, the node and the execution id, never the contact's data |
| **1 · Intake** | Signed website webhook, authenticated import webhook | Checks the signature or token, validates, stores or merges, routes by outcome |
| **2 · Enrich the company** | Called by intake | Provider call with quota handling, bounded retry, provenance per attribute, 30-day cache |
| **3 · Qualify and score** | Called by enrichment | Claude reads the need, the versioned grid scores it, the territory picks the rep |
| **4 · Sync to HubSpot** | Called for scored leads | Search then create or update company and contact, association, deal for hot leads |
| **5 · Draft, assign and notify** | Called for hot and warm leads | Claude writes the draft, suppression checked again, HubSpot task, email to the rep |
| **6 · Retry pending work** | Every 10 minutes, or on demand | Resumes pending enrichments with a growing delay, syncs leads HubSpot refused |
| **7 · Daily pipeline report** | 8:00 on weekdays | Applies the retention policy, emails yesterday's figures and failures to the sales manager |

## An explainable score

| Criterion | Points | How they are earned |
| --------- | ------ | ------------------- |
| **Sector fit** | 30 | Target sectors (e-commerce, wholesale, logistics, manufacturing, retail) 30, adjacent sectors 15, anything else 0 |
| **Company size** | 20 | 20 to 250 employees 20, 251 to 1,000 12, 10 to 19 8, outside that range 0 |
| **Expressed need** | 30 | Inventory need 20 or neighbouring need 10, plus 10 for a project within 3 months or 5 within a year |
| **Maturity** | 20 | Decision role 10, spreadsheets or legacy software in place 10 |

70 and above is **hot** (deal and next-day task), 45 and above **warm** (task within three business days), below that **cold** (kept in HubSpot, no task). A message that is not a buying request (a job application, a vendor pitch) is **disqualified** and never synced.

Unknown means zero: a company the provider does not know gets no sector or size points, and the reason says *not provided* rather than guessing. Every score is saved with the grid version (`2025-11-v2`) and the four reasons, shown in the console and copied to the HubSpot contact.

Leads are routed by territory: companies over 250 employees to the enterprise rep, the others to the north or south rep by region, and anything without a region to the sales manager.

## Lead lifecycle

```mermaid
stateDiagram-v2
    [*] --> received: valid form or CSV row
    received --> suppressed: on the suppression list
    received --> enriching
    enriching --> enrichment_pending: provider down or throttled
    enrichment_pending --> enriching: retry after 5, 10, 20, 40 min
    enrichment_pending --> needs_review: 5 failed attempts
    enriching --> qualifying
    qualifying --> disqualified: not a buyer
    qualifying --> qualified
    qualified --> synced: HubSpot contact and company
    synced --> drafted: hot or warm, draft and task ready
    drafted --> suppressed: contact opts out later
    suppressed --> [*]
```

## Features

### Lead console

The console lists every lead with its tier, score, rep and status. Opening a lead shows the four score lines with their reasons, the company attributes with the source and date of each one, every source the lead came from, its HubSpot ids, the draft and the full timeline of the run, step by step.

<img src="docs/screenshots/console-lead.png" alt="Lead detail: score breakdown with reasons, enriched company with provenance, HubSpot ids, draft and timeline" width="100%" />

### HubSpot records

The contact carries the score, tier, reasons, grid version, Claude's summary and the source; the company carries the enriched attributes; hot leads get a deal linked to both, and the rep gets a follow-up task due the next business day at 8:30.

<img src="docs/screenshots/crm-contacts.png" alt="HubSpot API mock: contacts created by the pipeline with score, tier and owner" width="100%" />

### The rep's notification

The draft is never sent. The rep receives it by email with the summary, the score and the due date of the HubSpot task, edits it and sends it from their own mailbox.

<img src="docs/screenshots/email-hot-lead.png" alt="Email to the rep: new hot lead, summary, score reasons, HubSpot task and the draft to review" width="100%" />

### Trade show lists

A CSV of contacts who agreed to be contacted by exhibitors is imported from the console. Rows are validated one by one (email, consent column, language); invalid rows are reported with their line number, duplicates are merged and opted-out contacts are refused.

<img src="docs/screenshots/console-imports.png" alt="Imports view: rows accepted, merged, refused and the reason for each rejected row" width="100%" />

### Suppression list and activity

The suppression list holds emails and whole domains (a competitor, for instance) with the reason and who added it. The activity view shows every step of every run, filterable on failures, retries and skipped steps, and every line carries the lead's correlation id.

<img src="docs/screenshots/console-activity.png" alt="Activity: each step of each run with its outcome, workflow and correlation id" width="100%" />

### Morning report

<img src="docs/screenshots/email-report.png" alt="Daily pipeline report email: leads received, by tier, waiting on enrichment, failures" width="100%" />

### Try it

The *Try the pipeline* view sends website requests as eight personas (an operations director with a real need, a job seeker, a law firm, an opted-out contact, the same buyer twice…), imports the sample trade show list and switches the enrichment provider off and on.

<img src="docs/screenshots/console-try.png" alt="Try the pipeline: personas, sample list import and provider outage switch" width="100%" />

## Acceptance results

The six acceptance scenarios of the specification run with `node tests/acceptance/run.mjs` against the Compose stack and write [`docs/acceptance.md`](docs/acceptance.md).

| Test | Scenario | Result |
| ---- | -------- | ------ |
| T01 | A valid form creates one lead and one HubSpot company, with its source | Pass |
| T02 | Three concurrent imports of the same lead give one contact and one deal | Pass |
| T03 | An off-target company gets a cold score with its four reasons, no deal and no draft | Pass |
| T04 | An opted-out contact gets no draft and no task, even when the opt-out arrives mid-run | Pass |
| T05 | A provider outage keeps the lead as pending, then it resumes and reaches HubSpot | Pass |
| Security | A form with a wrong signature is refused (401) and nothing is stored | Pass |
| T06 | 100 synthetic leads compared with reference labels | Pass |

On the 100 synthetic leads (87 distinct, 10 duplicates written differently, 3 opted out): **10 of 10 duplicates recognised**, **no opted-out contact queued**, no duplicate contact or deal in HubSpot, and tier, score and rep matching the reference labels for **87 of 87** leads. The whole list went through in 75 seconds on one laptop, with a median of 23 seconds from intake to HubSpot, while the provider mock throttled 50 calls that were retried.

These figures measure the rules and the pipeline with the bundled Claude simulator, not the judgement of the real model.

## Claude API or demo mode

With `ANTHROPIC_API_KEY` set, n8n calls the Claude API (`CLAUDE_MODEL`, Claude Sonnet 4.5 by default) through the LangChain Anthropic node with a structured output parser.

Without a key, `n8n/bootstrap.sh` points the same n8n credential at [`tools/claude-simulator`](tools/claude-simulator), which implements the Messages API and answers the two prompts (qualification and draft) in English and French. The workflows are identical; only the text is scripted. This is what the public demo uses.

- The n8n editor of the demo is open in read-only mode: every workflow and execution can be inspected.
- The HubSpot mock, the website and the outgoing emails are linked from the console.
- The demo is rebuilt every night by [`scripts/reset-demo.sh`](scripts/reset-demo.sh), which replays the personas and the sample list.

## Architecture

```mermaid
flowchart LR
    site["Website form<br/>HMAC signed"] -->|webhook| n8n["n8n<br/>8 workflows"]
    console["Lead console<br/>CSV import"] -->|token| n8n
    n8n -->|REST| api["Leads API<br/>Express + TypeScript"]
    api --> pg[("PostgreSQL 16<br/>leads, companies, scores,<br/>suppression list, events")]
    n8n -->|CRM API v3| crm["HubSpot<br/>(mock in the demo)"]
    n8n -->|REST| enrich["Enrichment provider<br/>(mock in the demo)"]
    n8n -->|Messages API| claude["Claude API"]
    n8n -.->|same API, no key| sim["Claude simulator"]
    n8n -->|SMTP| mail["Mailpit<br/>rep notifications"]
```

The leads API owns the data and the rules that must hold whatever a workflow does: deduplication under a per-email lock, the suppression check inside the transaction that saves a draft, the scoring grid and the retry schedule. n8n owns the flow and every outside call (provider, HubSpot, Claude, email), so each stage can be read, changed and replayed on its own.

| Layer | Choice |
| ----- | ------ |
| Automation | n8n 1.110 with the LangChain nodes: Anthropic chat model, LLM chain, structured output parser |
| AI | Claude Sonnet 4.5 through the Messages API, or the bundled simulator |
| API | Node.js 22, Express 5, TypeScript, zod validation and a typed error handler |
| Data | PostgreSQL 16 |
| Console | HTML and JavaScript without a framework, refreshed every 8 seconds |
| Integrations | HubSpot CRM API v3 and an enrichment provider, both mocked for the demo in [`sandbox`](sandbox) |
| Email | Mailpit for local and demo use |
| Deployment | Docker Compose behind nginx, with a demo override for sub paths |

### Reliability and security

- **Webhooks**: the form is signed (`X-Kestrel-Signature: t=…,v1=HMAC(t.body)`) and the import webhook needs a token; both secrets live in n8n credentials, created from `.env` at start.
- **Correlation id**: every lead gets one at intake (`form-000123`, `import-000045`), written on every event and passed on every call.
- **Bounded retries**: 3 tries on the enrichment provider, 5 on HubSpot with a pause, then the lead waits in a known state for workflow 6. Permanent errors go to *needs review*.
- **Idempotence**: HubSpot records are searched before being created, the deal and the task are looked up by lead id, so replaying a workflow never duplicates anything.
- **Alerts without personal data**: failure emails name the workflow, the node and the execution, never the contact.
- **Least privilege**: the HubSpot private app token only needs the contacts, companies, deals, tasks and owners scopes.
- **Retention**: personal data is removed after `LEAD_RETENTION_DAYS`; the suppression list is kept.

What to do when something goes wrong is in [`docs/operations.md`](docs/operations.md).

## Installation

Docker with Compose is all you need.

```bash
git clone https://github.com/tomfosse/sales-lead-pipeline.git
cd sales-lead-pipeline
cp .env.example .env
docker compose up -d --build
```

The first start creates the database and imports and activates the workflows in n8n. `scripts/reset-demo.sh` rebuilds everything from scratch, creates the n8n owner from `N8N_OWNER_EMAIL` and `N8N_OWNER_PASSWORD`, and plays the demo scenarios.

| Service | What it is | Local URL |
| ------- | ---------- | --------- |
| Lead console | Leads, scores, activity, imports, suppression list | http://localhost:3000 |
| n8n | The eight workflows and their executions | http://localhost:5678 |
| Sandbox | HubSpot API mock, enrichment mock, demo website | http://localhost:4030 |
| Mailpit | Every email sent to the reps and the manager | http://localhost:8025 |

To use a real HubSpot portal, set `HUBSPOT_API_URL=https://api.hubapi.com` and a private app token in `HUBSPOT_ACCESS_TOKEN`; the custom properties (`kestrel_lead_id`, `kestrel_score`, `kestrel_tier`, `kestrel_reasons`, `kestrel_rules_version`, `kestrel_summary`, `kestrel_source` on contacts, `kestrel_enrichment_source` on companies, `kestrel_lead_id` on deals and tasks) must exist first.

## Configuration

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `ANTHROPIC_API_KEY` | | Real Claude API key, empty means demo mode |
| `CLAUDE_MODEL` | `claude-sonnet-4-5-20250929` | Model used by both Claude nodes |
| `HUBSPOT_API_URL`, `HUBSPOT_ACCESS_TOKEN` | the mock | CRM API and private app token |
| `ENRICHMENT_API_URL`, `ENRICHMENT_API_KEY` | the mock | Company data provider |
| `FORM_SIGNING_SECRET` | | Secret shared with the website to sign form requests |
| `IMPORT_TOKEN`, `IMPORT_WEBHOOK_TOKEN` | | Console import route, n8n import webhook |
| `ENRICHMENT_CACHE_DAYS` | `30` | How long an enriched company is reused without a new call |
| `LEAD_RETENTION_DAYS` | `365` | How long personal data is kept |
| `SALES_SENDER`, `SALES_MANAGER_EMAIL`, `OPS_EMAIL` | | Sender of notifications, daily report, failure alerts |
| `PUBLIC_URL` | `http://localhost:3000` | Address used in links inside emails |
| `APP_PORT`, `N8N_PORT`, `SANDBOX_PORT`, `MAILPIT_PORT` | `3000`, `5678`, `4030`, `8025` | Ports published on the host |

The scoring weights, sectors, thresholds and territories are in [`app/src/scoring/rules.ts`](app/src/scoring/rules.ts), with their version.

## API

The leads API is what n8n calls; the console uses the same routes.

| Route | Purpose |
| ----- | ------- |
| `POST /api/leads/intake` | Validate, check the suppression list, store or merge a lead |
| `GET /api/leads`, `GET /api/leads/:id` | Lead list, lead with scores, sources, drafts and timeline |
| `GET /api/leads/:id/automation` | Everything a workflow needs about one lead |
| `POST /api/companies/:id/enrichment`, `POST /api/leads/:id/enrichment-failed` | Save attributes with their provenance, or schedule a retry |
| `GET /api/leads/enrichment-due`, `GET /api/leads/sync-due` | Work waiting for workflow 6 |
| `POST /api/leads/:id/qualification`, `/score`, `/crm`, `/drafts` | Results of each stage |
| `PUT /api/leads/:id/follow-up-task` | HubSpot task created for the lead |
| `GET /api/scoring/rules` | Current grid and its version |
| `GET` and `POST /api/suppressions`, `GET /api/suppressions/check` | Suppression list |
| `POST /api/imports` | CSV import (Bearer `IMPORT_TOKEN`) |
| `POST /api/leads/retention` | Anonymise leads past the retention period |
| `GET /api/metrics/overview`, `/daily` | Figures for the console and the report |
| `GET /health` | Service health |

## Project structure

```
app/
  src/              Express API: leads, companies, scoring, suppressions, imports, metrics, demo
  db/               PostgreSQL schema and seed (suppression list)
  public/           lead console
  demo-data/        sample trade show list
n8n/
  workflows/        the eight workflows, imported on start
  credentials/      local mail credential
  bootstrap.sh      imports, activates and creates the secret credentials
sandbox/            HubSpot CRM API mock, enrichment API mock, demo website
tools/
  claude-simulator/ Anthropic Messages API stand-in for the keyless demo
tests/acceptance/   T01 to T06, 100 synthetic leads and their reference labels
scripts/            nightly demo reset
docs/               acceptance results, operations, screenshots
```

The screenshots in this README come from the public demo and show synthetic companies and people.
