# Acceptance results

Run against the Docker Compose stack, with the Claude simulator (no API key), the HubSpot API mock and the enrichment provider mock. Reproduce with `node tests/acceptance/run.mjs`.

| Test | Scenario | Result | Observed |
| ---- | -------- | ------ | -------- |
| T01 | A valid form creates one lead and one CRM company with its source | Pass | Lead #1 100/100 hot, contact 5101 linked to Kidstore, source and enrichment provenance kept |
| T02 | Three imports of the same lead give one contact and no duplicate deal | Pass | 3 concurrent imports: 1 created, 2 merged; 1 lead, 1 CRM contact, 1 deal |
| T03 | An off-target company gets an explained score and stays out of the priority queue | Pass | 20/100 cold: Sector fit 0/30 (consulting is outside our target sectors); Company size 20/20 (40 employees: 20 to 250 employees, our sweet spot); Expressed need 0/30 (no clear need); Maturity 0/20 (not a decision role, current tool unknown) |
| T04 | An opted-out contact gets no draft and no task | Pass | Opted-out contact refused at intake and not stored; lead #4 opted out later: draft discarded, resubmission refused, no new task |
| T05 | A provider outage keeps the lead and resumes it | Pass | 3 bounded attempts during the outage, lead kept as enrichment pending (1 retry event), resumed after the outage: 90/100 hot, drafted |
| SEC | A form with a wrong signature is refused and nothing is stored | Pass | 401, no lead stored, refusal logged in the activity |
| T06 | 100 synthetic leads compared with the reference labels | Pass | 10/10 duplicates recognised, 0 opted-out contact queued, tiers 100.0 %, owners 100.0 % |

## T06 · 100 synthetic leads

`fixtures/leads-100.csv` holds 87 distinct leads, 10 duplicates (upper case, `+tag` and padded variants of earlier emails) and 3 opted-out contacts. `fixtures/expected.json` holds the reference tier, score and owner of each lead, computed from the scoring grid independently of the pipeline, when the fixtures were written.

| Measure | Target | Observed |
| ------- | ------ | -------- |
| Duplicates recognised | 100 % | 10 of 10 |
| Opted-out contacts queued | 0 | 0 (3 refused at intake) |
| Duplicate CRM contacts or deals | 0 | 0 contacts, 0 deals |
| Tier matching the reference | measured | 100.0 % of 87 |
| Owner (routing) matching the reference | measured | 100.0 % |
| Exact score matching the reference | measured | 100.0 % |
| Time from intake to the CRM, median / p95 | measured | 23.4 s / 55.9 s |
| Whole batch | measured | 75 s, 50 provider answers throttled (429) and retried |

No tier mismatch.

Limits: the language model is the bundled simulator, so the tier accuracy measures the rules and the pipeline, not Claude itself. Timings come from a single laptop-class host. A duplicate that arrives later with a longer message replaces the message on the lead but does not trigger a new score: the rep sees it on the lead timeline.
