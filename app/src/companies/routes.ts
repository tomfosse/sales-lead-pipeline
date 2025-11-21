import { Router } from "express";
import { z } from "zod";
import { inTransaction, pool } from "../db.js";
import { NotFoundError } from "../errors.js";
import { recordEvent } from "../events.js";
import { enrichmentSchema } from "../leads/schema.js";

export const companiesRouter = Router();

const idParam = z.object({ id: z.coerce.number().int().positive() });

companiesRouter.get("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { rows } = await pool.query(
    `select id, domain, name, sector, employees, city, region, country, attributes,
            enrichment_status as "enrichmentStatus", enriched_at as "enrichedAt", crm_id as "crmId"
       from companies where id = $1`,
    [id],
  );
  if (!rows[0]) {
    throw new NotFoundError("company");
  }
  res.json(rows[0]);
});

companiesRouter.post("/:id/enrichment", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { leadId } = z.object({ leadId: z.coerce.number().int().positive() }).parse(req.query);
  const body = enrichmentSchema.parse(req.body);
  const known = Object.entries(body.attributes).filter(([, attribute]) => attribute?.value !== null && attribute?.value !== undefined);

  await inTransaction(async (client) => {
    const { rowCount } = await client.query(
      `update companies set
         name = coalesce($2, name),
         sector = coalesce($3, sector),
         employees = coalesce($4, employees),
         city = coalesce($5, city),
         region = coalesce($6, region),
         country = coalesce($7, country),
         attributes = attributes || $8::jsonb,
         enrichment_status = $9,
         enrichment_error = null,
         enriched_at = now(),
         next_enrichment_at = null
       where id = $1`,
      [
        id,
        body.name ?? null,
        body.attributes.sector?.value ?? null,
        body.attributes.employees?.value === undefined || body.attributes.employees?.value === null ? null : Number(body.attributes.employees.value),
        body.attributes.city?.value ?? null,
        body.attributes.region?.value ?? null,
        body.attributes.country?.value ?? null,
        JSON.stringify(Object.fromEntries(known)),
        body.status,
      ],
    );
    if (rowCount === 0) {
      throw new NotFoundError("company");
    }
    await client.query("update leads set status = 'qualifying', updated_at = now() where id = $1", [leadId]);
    await recordEvent(client, {
      leadId,
      correlationId: body.correlationId,
      workflow: "lead-enrichment",
      step: "Company enriched",
      outcome: body.status === "enriched" ? "ok" : "skipped",
      detail:
        body.status === "not_found"
          ? "Domain unknown to the provider, attributes left empty"
          : `${known.length} attributes kept with their source and date`,
    });
  });
  res.status(204).end();
});
