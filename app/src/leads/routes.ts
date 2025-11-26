import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { inTransaction, pool } from "../db.js";
import { ConflictError, NotFoundError } from "../errors.js";
import { recordEvent } from "../events.js";
import { findSuppression } from "../suppressions/repository.js";
import { getLead, getLeadForAutomation, intakeLead, listLeads, setLeadStatus } from "./repository.js";
import {
  crmSchema,
  draftSchema,
  followUpTaskSchema,
  enrichmentFailureSchema,
  eventSchema,
  intakeSchema,
  qualificationSchema,
  scoreSchema,
} from "./schema.js";

export const leadsRouter = Router();

const idParam = z.object({ id: z.coerce.number().int().positive() });

const listQuery = z.object({
  tier: z.enum(["hot", "warm", "cold", "disqualified"]).optional(),
  status: z.string().max(40).optional(),
  q: z.string().max(100).optional(),
});

leadsRouter.post("/intake", async (req, res) => {
  const payload = intakeSchema.parse(req.body);
  const result = await intakeLead(payload, config.enrichmentCacheDays);
  res.status(result.outcome === "created" ? 201 : 200).json(result);
});

leadsRouter.get("/", async (req, res) => {
  const filters = listQuery.parse(req.query);
  res.json({ leads: await listLeads(filters) });
});

leadsRouter.get("/enrichment-due", async (req, res) => {
  const { force } = z.object({ force: z.enum(["true", "false"]).optional() }).parse(req.query);
  const { rows } = await pool.query(
    `select l.id as "leadId", l.correlation_id as "correlationId", c.id as "companyId", c.domain,
            c.enrichment_attempts as attempts
       from leads l join companies c on c.id = l.company_id
      where l.status = 'enrichment_pending' and ($1 or c.next_enrichment_at <= now())
      order by c.next_enrichment_at
      limit 20`,
    [force === "true"],
  );
  res.json({ due: rows });
});

leadsRouter.get("/sync-due", async (req, res) => {
  const { force } = z.object({ force: z.enum(["true", "false"]).optional() }).parse(req.query);
  const { rows } = await pool.query(
    `select id as "leadId", correlation_id as "correlationId"
       from leads
      where status = 'qualified' and tier in ('hot', 'warm', 'cold')
        and ($1 or updated_at <= now() - interval '5 minutes')
      order by updated_at
      limit 20`,
    [force === "true"],
  );
  res.json({ due: rows });
});

leadsRouter.post("/retention", async (_req, res) => {
  const { rows } = await pool.query<{ id: string; correlation_id: string }>(
    `update leads set
       email = 'anonymised-' || id || '@invalid.example',
       email_normalized = 'anonymised-' || id || '@invalid.example',
       first_name = 'Anonymised',
       last_name = 'lead',
       job_title = null,
       phone = null,
       need = null,
       ai_summary = null,
       anonymised_at = now(),
       updated_at = now()
     where anonymised_at is null and received_at < now() - make_interval(days => $1)
     returning id, correlation_id`,
    [config.leadRetentionDays],
  );
  for (const lead of rows) {
    await recordEvent(pool, {
      leadId: Number(lead.id),
      correlationId: lead.correlation_id,
      workflow: "daily-metrics",
      step: "Retention policy",
      outcome: "ok",
      detail: `Personal data removed after ${config.leadRetentionDays} days`,
    });
  }
  res.json({ anonymised: rows.length, retentionDays: config.leadRetentionDays });
});

leadsRouter.get("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json(await getLead(id));
});

leadsRouter.get("/:id/automation", async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json(await getLeadForAutomation(id));
});

leadsRouter.post("/:id/enrichment-failed", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = enrichmentFailureSchema.parse(req.body);
  const result = await inTransaction(async (client) => {
    const { rows } = await client.query<{ company_id: number | null }>("select company_id from leads where id = $1", [id]);
    if (!rows[0]) {
      throw new NotFoundError("lead");
    }
    const { rows: companies } = await client.query<{ enrichment_attempts: number }>(
      `update companies set
         enrichment_attempts = enrichment_attempts + 1,
         enrichment_error = $2,
         enrichment_status = case when $3 then 'partial' else 'failed' end,
         next_enrichment_at = case when $3 then now() + make_interval(mins => 5 * power(2, enrichment_attempts)::int) else null end
       where id = $1
       returning enrichment_attempts`,
      [rows[0].company_id, body.reason, body.retryable],
    );
    const attempts = companies[0]?.enrichment_attempts ?? 0;
    const giveUp = !body.retryable || attempts >= 5;
    await setLeadStatus(client, id, giveUp ? "needs_review" : "enrichment_pending");
    await recordEvent(client, {
      leadId: id,
      correlationId: body.correlationId,
      workflow: "lead-enrichment",
      step: "Enrichment provider",
      outcome: giveUp ? "failed" : "retry",
      detail: giveUp ? `${body.reason}. Moved to review after ${attempts} attempts` : `${body.reason}. Lead kept, retry #${attempts} scheduled`,
    });
    return { attempts, status: giveUp ? "needs_review" : "enrichment_pending" };
  });
  res.json(result);
});

leadsRouter.post("/:id/status", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { status, correlationId, workflow, detail } = z
    .object({
      status: z.enum(["enriching", "qualifying", "disqualified", "needs_review"]),
      correlationId: z.string().min(8).max(64),
      workflow: z.string().min(1).max(80),
      detail: z.string().max(300).optional(),
    })
    .parse(req.body);
  await inTransaction(async (client) => {
    await setLeadStatus(client, id, status);
    await recordEvent(client, { leadId: id, correlationId, workflow, step: `Status ${status}`, outcome: "ok", detail });
  });
  res.status(204).end();
});

leadsRouter.post("/:id/qualification", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = qualificationSchema.parse(req.body);
  await inTransaction(async (client) => {
    await client.query(
      `update leads set ai_summary = $2, ai_category = $3, ai_timeline = $4, updated_at = now() where id = $1`,
      [id, body.summary, body.category, body.timeline],
    );
    await recordEvent(client, {
      leadId: id,
      correlationId: body.correlationId,
      workflow: "lead-scoring",
      step: "Need summarized by Claude",
      outcome: "ok",
      detail: `${body.category.replaceAll("_", " ")}, timeline ${body.timeline.replaceAll("_", " ")}, current tool ${body.currentTool.replaceAll("_", " ")}`,
    });
  });
  res.status(204).end();
});

leadsRouter.post("/:id/score", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = scoreSchema.parse(req.body);
  const lead = await inTransaction(async (client) => {
    await client.query("delete from score_details where lead_id = $1 and rules_version = $2", [id, body.rulesVersion]);
    for (const detail of body.details) {
      await client.query(
        `insert into score_details (lead_id, rules_version, criterion, points, max_points, reason)
         values ($1, $2, $3, $4, $5, $6)`,
        [id, body.rulesVersion, detail.criterion, detail.points, detail.maxPoints, detail.reason],
      );
    }
    const { rows } = await client.query(
      `update leads set score = $2, tier = $3, rules_version = $4, owner_email = $5,
              status = case when $3 = 'disqualified' then 'disqualified' else 'qualified' end,
              qualified_at = now(), updated_at = now()
        where id = $1
        returning id, status, tier, score`,
      [id, body.score, body.tier, body.rulesVersion, body.ownerEmail],
    );
    if (!rows[0]) {
      throw new NotFoundError("lead");
    }
    await recordEvent(client, {
      leadId: id,
      correlationId: body.correlationId,
      workflow: "lead-scoring",
      step: "Score computed",
      outcome: "ok",
      detail: `${body.score}/100, ${body.tier} (rules ${body.rulesVersion})`,
    });
    return rows[0];
  });
  res.json(lead);
});

leadsRouter.post("/:id/crm", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = crmSchema.parse(req.body);
  await inTransaction(async (client) => {
    const { rows } = await client.query<{ company_id: number | null }>(
      `update leads set crm_contact_id = $2, crm_deal_id = coalesce(crm_deal_id, $3), status = 'synced',
              synced_at = now(), updated_at = now()
        where id = $1
        returning company_id`,
      [id, body.contactId, body.dealId],
    );
    if (!rows[0]) {
      throw new NotFoundError("lead");
    }
    if (rows[0].company_id && body.companyId) {
      await client.query("update companies set crm_id = $2 where id = $1", [rows[0].company_id, body.companyId]);
    }
    await recordEvent(client, {
      leadId: id,
      correlationId: body.correlationId,
      workflow: "crm-sync",
      step: "HubSpot records saved",
      outcome: "ok",
      detail: `Contact ${body.contactId}${body.companyId ? `, company ${body.companyId}` : ""}${body.dealId ? `, deal ${body.dealId}` : ", no deal"}`,
    });
  });
  res.status(204).end();
});

leadsRouter.post("/:id/drafts", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = draftSchema.parse(req.body);
  const draft = await inTransaction(async (client) => {
    const { rows: leads } = await client.query<{ email: string }>("select email from leads where id = $1 for update", [id]);
    if (!leads[0]) {
      throw new NotFoundError("lead");
    }
    if (await findSuppression(client, leads[0].email)) {
      throw new ConflictError("lead_suppressed", "This contact is on the suppression list");
    }
    const { rows } = await client.query(
      `insert into outreach_drafts (lead_id, subject, body, owner_email, model)
       values ($1, $2, $3, $4, $5)
       returning id, subject, owner_email as "ownerEmail", created_at as "createdAt"`,
      [id, body.subject, body.body, body.ownerEmail, body.model],
    );
    await client.query(`update leads set status = 'drafted', updated_at = now() where id = $1`, [id]);
    await recordEvent(client, {
      leadId: id,
      correlationId: body.correlationId,
      workflow: "lead-draft-review",
      step: "Draft ready for the sales rep",
      outcome: "ok",
      detail: `Assigned to ${body.ownerEmail}`,
    });
    return rows[0];
  });
  res.status(201).json(draft);
});

leadsRouter.put("/:id/follow-up-task", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = followUpTaskSchema.parse(req.body);
  await inTransaction(async (client) => {
    const { rowCount } = await client.query("update leads set crm_task_id = $2, updated_at = now() where id = $1", [id, body.taskId]);
    if (!rowCount) {
      throw new NotFoundError("lead");
    }
    await recordEvent(client, {
      leadId: id,
      correlationId: body.correlationId,
      workflow: "lead-draft-review",
      step: "Follow-up task in HubSpot",
      outcome: "ok",
      detail: `Task ${body.taskId} due ${new Date(body.dueAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" })}`,
    });
  });
  res.status(204).end();
});

export const eventsRouter = Router();

eventsRouter.post("/", async (req, res) => {
  const event = eventSchema.parse(req.body);
  await recordEvent(pool, event);
  res.status(204).end();
});

eventsRouter.get("/", async (req, res) => {
  const { outcome } = z.object({ outcome: z.enum(["ok", "skipped", "retry", "failed"]).optional() }).parse(req.query);
  const { rows } = await pool.query(
    `select e.id, e.lead_id as "leadId", e.correlation_id as "correlationId", e.workflow, e.step, e.outcome, e.detail,
            e.created_at as "createdAt", l.first_name || ' ' || l.last_name as "leadName"
       from execution_events e left join leads l on l.id = e.lead_id
      where $1::text is null or e.outcome = $1
      order by e.created_at desc, e.id desc
      limit 100`,
    [outcome ?? null],
  );
  res.json({ events: rows });
});
