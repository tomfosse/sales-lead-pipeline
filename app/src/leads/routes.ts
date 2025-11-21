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

leadsRouter.get("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json(await getLead(id));
});

leadsRouter.get("/:id/automation", async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json(await getLeadForAutomation(id));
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
