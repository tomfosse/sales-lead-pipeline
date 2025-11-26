# Operations

What to check, and what to do, when the pipeline runs for a sales team.

## Daily routine

| When | Where | What to look at |
| ---- | ----- | --------------- |
| 8:00 on weekdays | Pipeline report email | Leads received, hot and warm leads, leads waiting for enrichment, failures of the last 24 hours |
| During the day | Console, *Activity* | Every step of every lead, filtered on `failed` or `retry` |
| During the day | Console, leads in *needs review* | Leads whose enrichment failed 5 times or was refused for good |
| On each alert | Ops mailbox | Workflow and node that failed, with the execution id. Alerts never contain the contact's name, email or message. |

## Following one lead

Every lead gets a correlation id when it enters the pipeline (`form-000123` for the website form, `import-000045` for a CSV row). The same id is written on every event of the timeline and sent with every call between n8n and the API, so one search in the console activity, or in the n8n executions, gives the whole story of a lead.

## Common incidents

### The enrichment provider is down or throttled

Nothing to do in a hurry. Each lead tries three times with a short pause, then stays *enrichment pending* with its form data. Workflow **6 · Retry pending enrichments** picks it up again after 5, 10, 20 and 40 minutes; after 5 failed attempts the lead moves to *needs review*, with the provider's last answer on its timeline, and waits for a person.

When the provider is back, the retries can be started at once:

```bash
curl -X POST "$N8N_URL/webhook/lead-enrichment-retry" \
  -H "X-Import-Token: $IMPORT_WEBHOOK_TOKEN" -H "Content-Type: application/json" -d '{"force":true}'
```

### HubSpot answers 429 or 5xx

Each HubSpot call is retried 5 times, 5 seconds apart. If it still fails, the lead stays *qualified* (scored but not in the CRM) and workflow 6 syncs it again 5 minutes later. The search-then-update logic means a replay never creates a second contact, company, deal or task.

### A contact asks not to be contacted

Add the email, or the whole domain, to the suppression list from the console or the API:

```bash
curl -X POST "$APP_URL/api/suppressions" -H "Content-Type: application/json" \
  -d '{"kind":"email","value":"name@example.com","reason":"Asked by phone on 2025-11-24","addedBy":"sales@kestrel-stock.example"}'
```

From then on the contact is refused at intake, an existing draft is discarded, and no draft or task is created even if a workflow was already running for them: the draft is saved only after a fresh check of the list, and the HubSpot task is created only after the draft.

### A form request is refused with 401

The website and n8n no longer share the same `FORM_SIGNING_SECRET`, or the website's clock is more than 5 minutes off. The refusal is logged in the activity with the reason, never with the request body.

### A workflow keeps failing on the same lead

Open the execution from the alert, fix the cause, then replay the lead from its first missing step: workflows 2 to 5 take a `leadId` and are safe to run again.

## Changing the scoring

The weights, thresholds, target sectors and territories live in `app/src/scoring/rules.ts` with a version number. Change them there, bump its `version` (currently `2025-11-v2`), and redeploy: every score keeps the version it was computed with, so old and new scores can be told apart. The language model only summarises the need and proposes a category; it never sets the score.

## Data retention

`LEAD_RETENTION_DAYS` (365 by default) is how long personal data is kept. Every weekday at 8:00, workflow 7 calls `POST /api/leads/retention`, which replaces the name, email, phone, job title and message of older leads and keeps the company, score and timeline for the statistics. The suppression list is kept without limit, since its purpose is to remember who must not be contacted.

## Backups and restore

```bash
docker compose exec -T postgres pg_dump -U leads leads | gzip > leads-$(date +%F).sql.gz
gunzip -c leads-2025-11-26.sql.gz | docker compose exec -T postgres psql -U leads leads
```

The n8n workflows are versioned in `n8n/workflows/` and imported on start; credentials are rebuilt from `.env` by `n8n/bootstrap.sh`.
