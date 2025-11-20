import { Router } from "express";
import { z } from "zod";
import { inTransaction, pool } from "../db.js";
import { recordEvent } from "../events.js";
import { normalizeDomain, normalizeEmail } from "../leads/normalize.js";
import { findSuppression } from "./repository.js";

export const suppressionsRouter = Router();

const addSchema = z.object({
  kind: z.enum(["email", "domain"]),
  value: z.string().trim().min(3).max(254),
  reason: z.string().trim().min(3).max(300),
  addedBy: z.email(),
});

export async function addSuppression(input: z.infer<typeof addSchema>) {
  const value = input.kind === "email" ? normalizeEmail(input.value) : normalizeDomain(input.value);
  if (!value || (input.kind === "email" && !z.email().safeParse(value).success)) {
    return { added: false, value: input.value, affectedLeads: 0 };
  }
  return inTransaction(async (client) => {
    await client.query(
      `insert into suppression_list (kind, value, reason, added_by) values ($1, $2, $3, $4)
       on conflict (kind, value) do nothing`,
      [input.kind, value, input.reason, input.addedBy],
    );
    const { rows } = await client.query<{ id: number; correlation_id: string }>(
      `update leads set status = 'suppressed', updated_at = now()
        where status <> 'suppressed'
          and (($1 = 'email' and email_normalized = $2) or ($1 = 'domain' and split_part(email_normalized, '@', 2) = $2))
        returning id, correlation_id`,
      [input.kind, value],
    );
    for (const lead of rows) {
      await client.query("update outreach_drafts set status = 'discarded' where lead_id = $1 and status = 'draft'", [lead.id]);
      await recordEvent(client, {
        leadId: lead.id,
        correlationId: lead.correlation_id,
        workflow: "suppression-list",
        step: "Contact opted out",
        outcome: "ok",
        detail: "Drafts discarded, the lead can no longer be queued",
      });
    }
    return { added: true, value, affectedLeads: rows.length };
  });
}

suppressionsRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(
    `select id, kind, value, reason, added_by as "addedBy", created_at as "createdAt"
       from suppression_list order by created_at desc`,
  );
  res.json({ suppressions: rows });
});

suppressionsRouter.get("/check", async (req, res) => {
  const { email } = z.object({ email: z.email() }).parse(req.query);
  const match = await findSuppression(pool, email);
  res.json({ suppressed: Boolean(match), rule: match?.kind ?? null });
});

suppressionsRouter.post("/", async (req, res) => {
  const result = await addSuppression(addSchema.parse(req.body));
  res.status(result.added ? 201 : 400).json(result);
});
