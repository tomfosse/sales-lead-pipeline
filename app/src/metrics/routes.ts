import { Router } from "express";
import { z } from "zod";
import { pool } from "../db.js";

export const metricsRouter = Router();

async function figuresBetween(from: string, to: string) {
  const [leads, events, timing, owners] = await Promise.all([
    pool.query(
      `select count(*)::int as received,
              count(*) filter (where source = 'website_form')::int as "fromWebsite",
              count(*) filter (where source = 'csv_import')::int as "fromImports",
              count(*) filter (where tier = 'hot')::int as hot,
              count(*) filter (where tier = 'warm')::int as warm,
              count(*) filter (where tier = 'cold')::int as cold,
              count(*) filter (where tier = 'disqualified')::int as disqualified,
              count(*) filter (where crm_deal_id is not null)::int as deals,
              count(*) filter (where status in ('enrichment_pending', 'needs_review'))::int as "waitingOnEnrichment",
              coalesce(round(avg(score)), 0)::int as "averageScore"
         from leads where received_at >= $1 and received_at < $2`,
      [from, to],
    ),
    pool.query(
      `select count(*) filter (where workflow = 'lead-intake' and step = 'Deduplication')::int as duplicates,
              count(*) filter (where workflow = 'lead-intake' and step = 'Suppression list')::int as suppressed,
              count(*) filter (where outcome = 'failed')::int as failures,
              count(*) filter (where outcome = 'retry')::int as retries
         from execution_events where created_at >= $1 and created_at < $2`,
      [from, to],
    ),
    pool.query(
      `select percentile_cont(0.5) within group (order by extract(epoch from (o.created_at - l.received_at)))::float as median,
              max(extract(epoch from (o.created_at - l.received_at)))::float as slowest
         from leads l
         join lateral (
           select created_at from execution_events e
            where e.lead_id = l.id and e.step in ('HubSpot records saved', 'Draft ready for the sales rep', 'Score computed')
            order by created_at desc limit 1
         ) o on true
        where l.received_at >= $1 and l.received_at < $2`,
      [from, to],
    ),
    pool.query(
      `select owner_email as "ownerEmail", count(*)::int as leads, count(*) filter (where tier = 'hot')::int as hot
         from leads where received_at >= $1 and received_at < $2 and owner_email is not null
        group by owner_email order by hot desc, leads desc`,
      [from, to],
    ),
  ]);
  return {
    ...leads.rows[0],
    ...events.rows[0],
    medianProcessingSeconds: timing.rows[0].median === null ? null : Math.round(timing.rows[0].median),
    slowestProcessingSeconds: timing.rows[0].slowest === null ? null : Math.round(timing.rows[0].slowest),
    byOwner: owners.rows,
  };
}

metricsRouter.get("/overview", async (_req, res) => {
  const [totals, statuses, failing] = await Promise.all([
    figuresBetween("1970-01-01", "2100-01-01"),
    pool.query(`select status, count(*)::int as count from leads group by status order by count desc`),
    pool.query(
      `select e.workflow, e.step, e.detail, e.created_at as "createdAt", e.lead_id as "leadId"
         from execution_events e where e.outcome = 'failed' order by e.created_at desc limit 5`,
    ),
  ]);
  res.json({ totals, statuses: statuses.rows, recentFailures: failing.rows });
});

metricsRouter.get("/daily", async (req, res) => {
  const { date } = z.object({ date: z.iso.date().optional() }).parse(req.query);
  const day = date ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const start = `${day}T00:00:00+01:00`;
  const end = new Date(new Date(start).getTime() + 86_400_000).toISOString();
  const [figures, topLeads] = await Promise.all([
    figuresBetween(start, end),
    pool.query(
      `select l.id, l.first_name || ' ' || l.last_name as name, c.name as company, l.score, l.tier, l.owner_email as "ownerEmail"
         from leads l left join companies c on c.id = l.company_id
        where l.received_at >= $1 and l.received_at < $2 and l.tier = 'hot'
        order by l.score desc limit 5`,
      [start, end],
    ),
  ]);
  res.json({ date: day, figures, topLeads: topLeads.rows });
});
