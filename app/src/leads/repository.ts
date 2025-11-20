import type pg from "pg";
import { inTransaction, pool, type Queryable } from "../db.js";
import { NotFoundError } from "../errors.js";
import { recordEvent } from "../events.js";
import { findSuppression } from "../suppressions/repository.js";
import {
  companyDomainFor,
  companyNameFromDomain,
  normalizeEmail,
  normalizePhone,
  titleCaseName,
} from "./normalize.js";
import type { IntakePayload } from "./schema.js";

export type IntakeOutcome =
  | { outcome: "created"; leadId: number; companyId: number | null; needsEnrichment: boolean }
  | { outcome: "duplicate"; leadId: number; matchedOn: "source_id" | "email" }
  | { outcome: "suppressed"; rule: "email" | "domain" };

interface LeadRow {
  id: number;
  company_id: number | null;
}

async function findExistingLead(client: pg.PoolClient, payload: IntakePayload, email: string) {
  const bySource = await client.query<LeadRow>(
    `select l.id, l.company_id from lead_sources s join leads l on l.id = s.lead_id
      where s.source = $1 and s.source_id = $2`,
    [payload.source, payload.sourceId],
  );
  if (bySource.rows[0]) {
    return { lead: bySource.rows[0], matchedOn: "source_id" as const };
  }
  const byEmail = await client.query<LeadRow>("select id, company_id from leads where email_normalized = $1", [email]);
  if (byEmail.rows[0]) {
    return { lead: byEmail.rows[0], matchedOn: "email" as const };
  }
  return null;
}

async function findOrCreateCompany(client: pg.PoolClient, domain: string, name: string | null) {
  const { rows } = await client.query<{ id: number; enrichment_status: string; enriched_at: Date | null }>(
    `insert into companies (domain, name) values ($1, $2)
     on conflict (domain) do update set name = companies.name
     returning id, enrichment_status, enriched_at`,
    [domain, name ?? companyNameFromDomain(domain)],
  );
  return rows[0];
}

export async function intakeLead(payload: IntakePayload, cacheDays: number): Promise<IntakeOutcome> {
  const email = normalizeEmail(payload.email);

  return inTransaction(async (client) => {
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [email]);

    const suppression = await findSuppression(client, email);
    if (suppression) {
      await recordEvent(client, {
        correlationId: payload.correlationId,
        workflow: "lead-intake",
        step: "Suppression list",
        outcome: "skipped",
        detail: `Blocked by a ${suppression.kind} rule, nothing stored`,
      });
      return { outcome: "suppressed", rule: suppression.kind };
    }

    const existing = await findExistingLead(client, payload, email);
    if (existing) {
      await client.query(
        `insert into lead_sources (lead_id, source, source_id) values ($1, $2, $3) on conflict do nothing`,
        [existing.lead.id, payload.source, payload.sourceId],
      );
      await client.query(
        `update leads set
           job_title = coalesce(job_title, $2),
           phone = coalesce(phone, $3),
           need = case when need is null or length(need) < length(coalesce($4, '')) then coalesce($4, need) else need end,
           duplicate_hits = duplicate_hits + 1,
           updated_at = now()
         where id = $1`,
        [existing.lead.id, payload.jobTitle, normalizePhone(payload.phone), payload.message],
      );
      await recordEvent(client, {
        leadId: existing.lead.id,
        correlationId: payload.correlationId,
        workflow: "lead-intake",
        step: "Deduplication",
        outcome: "skipped",
        detail: `Same lead received again from ${payload.source} (matched on ${existing.matchedOn === "email" ? "normalized email" : "source id"})`,
      });
      return { outcome: "duplicate", leadId: existing.lead.id, matchedOn: existing.matchedOn };
    }

    const domain = companyDomainFor(email, payload.website);
    const company = domain ? await findOrCreateCompany(client, domain, payload.companyName) : null;
    const freshEnrichment =
      company?.enriched_at && Date.now() - company.enriched_at.getTime() < cacheDays * 86_400_000;

    const { rows } = await client.query<{ id: number }>(
      `insert into leads (source, source_id, email, email_normalized, first_name, last_name, job_title, phone,
                          company_id, need, consent_basis, language, correlation_id, received_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       returning id`,
      [
        payload.source,
        payload.sourceId,
        payload.email.trim(),
        email,
        titleCaseName(payload.firstName),
        titleCaseName(payload.lastName),
        payload.jobTitle,
        normalizePhone(payload.phone),
        company?.id ?? null,
        payload.message,
        payload.consentBasis,
        payload.language,
        payload.correlationId,
        payload.receivedAt,
      ],
    );
    const leadId = rows[0].id;
    await client.query("insert into lead_sources (lead_id, source, source_id) values ($1, $2, $3)", [
      leadId,
      payload.source,
      payload.sourceId,
    ]);
    await recordEvent(client, {
      leadId,
      correlationId: payload.correlationId,
      workflow: "lead-intake",
      step: "Lead stored",
      outcome: "ok",
      detail: domain ? `Company domain ${domain}` : "Free email address and no website: no company to enrich",
    });
    return { outcome: "created", leadId, companyId: company?.id ?? null, needsEnrichment: Boolean(company && !freshEnrichment) };
  });
}

export async function setLeadStatus(db: Queryable, leadId: number, status: string): Promise<void> {
  const result = await db.query("update leads set status = $2, updated_at = now() where id = $1", [leadId, status]);
  if (result.rowCount === 0) {
    throw new NotFoundError("lead");
  }
}

const leadColumns = `
  l.id, l.source, l.email, l.first_name as "firstName", l.last_name as "lastName", l.job_title as "jobTitle",
  l.phone, l.need, l.consent_basis as "consentBasis", l.language, l.status, l.tier, l.score,
  l.rules_version as "rulesVersion", l.ai_summary as "aiSummary", l.ai_category as "aiCategory",
  l.ai_timeline as "aiTimeline", l.owner_email as "ownerEmail", l.crm_contact_id as "crmContactId",
  l.crm_deal_id as "crmDealId", l.crm_task_id as "crmTaskId", l.correlation_id as "correlationId",
  l.duplicate_hits as "duplicateHits", l.received_at as "receivedAt", l.qualified_at as "qualifiedAt",
  l.synced_at as "syncedAt", l.updated_at as "updatedAt",
  case when c.id is null then null else json_build_object(
    'id', c.id, 'domain', c.domain, 'name', c.name, 'sector', c.sector, 'employees', c.employees,
    'city', c.city, 'region', c.region, 'country', c.country, 'attributes', c.attributes,
    'enrichmentStatus', c.enrichment_status, 'enrichmentAttempts', c.enrichment_attempts,
    'enrichmentError', c.enrichment_error, 'enrichedAt', c.enriched_at, 'crmId', c.crm_id
  ) end as company`;

export async function listLeads(filters: { tier?: string; status?: string; q?: string }) {
  const where: string[] = [];
  const values: unknown[] = [];
  if (filters.tier) {
    values.push(filters.tier);
    where.push(`l.tier = $${values.length}`);
  }
  if (filters.status) {
    values.push(filters.status);
    where.push(`l.status = $${values.length}`);
  }
  if (filters.q) {
    values.push(`%${filters.q.toLowerCase()}%`);
    where.push(`(lower(l.first_name || ' ' || l.last_name) like $${values.length} or l.email_normalized like $${values.length} or lower(c.name) like $${values.length})`);
  }
  const { rows } = await pool.query(
    `select ${leadColumns}
       from leads l left join companies c on c.id = l.company_id
      ${where.length ? `where ${where.join(" and ")}` : ""}
      order by coalesce(l.score, -1) desc, l.received_at desc
      limit 200`,
    values,
  );
  return rows;
}

export async function getLead(leadId: number) {
  const { rows } = await pool.query(
    `select ${leadColumns} from leads l left join companies c on c.id = l.company_id where l.id = $1`,
    [leadId],
  );
  if (!rows[0]) {
    throw new NotFoundError("lead");
  }
  const [scores, drafts, events, sources] = await Promise.all([
    pool.query(
      `select criterion, points, max_points as "maxPoints", reason, rules_version as "rulesVersion"
         from score_details where lead_id = $1 and rules_version = coalesce($2, rules_version)
        order by id`,
      [leadId, rows[0].rulesVersion],
    ),
    pool.query(
      `select id, subject, body, owner_email as "ownerEmail", model, status, created_at as "createdAt"
         from outreach_drafts where lead_id = $1 order by created_at desc`,
      [leadId],
    ),
    pool.query(
      `select workflow, step, outcome, detail, duration_ms as "durationMs", created_at as "createdAt"
         from execution_events where lead_id = $1 order by created_at, id`,
      [leadId],
    ),
    pool.query(
      `select source, source_id as "sourceId", seen_at as "seenAt" from lead_sources where lead_id = $1 order by seen_at`,
      [leadId],
    ),
  ]);
  return { ...rows[0], scoreDetails: scores.rows, drafts: drafts.rows, events: events.rows, sources: sources.rows };
}

export async function getLeadForAutomation(leadId: number) {
  const lead = await getLead(leadId);
  const suppression = await findSuppression(pool, lead.email);
  return { ...lead, suppressed: Boolean(suppression), events: undefined };
}
