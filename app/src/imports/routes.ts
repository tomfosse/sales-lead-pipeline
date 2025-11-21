import { Router, type Request } from "express";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { sendToAutomation } from "../automation.js";
import { config } from "../config.js";
import { pool } from "../db.js";
import { UnauthorizedError } from "../errors.js";
import { parseCsv } from "./csv.js";

export const importsRouter = Router();

const importSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  listSource: z.string().trim().min(3).max(200),
  importedBy: z.email(),
  csv: z.string().min(1).max(500_000),
});

const consentByColumn: Record<string, "trade_show_badge_scan" | "partner_referral" | "inbound_request"> = {
  badge_scan: "trade_show_badge_scan",
  partner: "partner_referral",
  inbound: "inbound_request",
};

const outcomeByStatus: Record<string, "created" | "duplicate" | "suppressed"> = {
  accepted: "created",
  duplicate: "duplicate",
  suppressed: "suppressed",
};

const rowSchema = z.object({
  row_id: z.string().min(1).max(80),
  email: z.email(),
  first_name: z.string().min(1).max(80),
  last_name: z.string().min(1).max(80),
  job_title: z.string().max(200).optional(),
  phone: z.string().max(40).optional(),
  company: z.string().max(200).optional(),
  website: z.string().max(200).optional(),
  country: z.string().max(80).optional(),
  message: z.string().max(2000).optional(),
  consent: z.enum(["badge_scan", "partner", "inbound"]),
  language: z.enum(["en", "fr"]).optional(),
});

export function hasImportToken(req: Request): boolean {
  const header = req.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(config.importToken);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function runImport(input: z.infer<typeof importSchema>) {
  const rows = parseCsv(input.csv);
  const rejections: { row: number; reason: string }[] = [];
  const outcomes: Record<string, number> = { created: 0, duplicate: 0, suppressed: 0, failed: 0 };
  const batch = randomUUID().slice(0, 8);

  for (const [index, raw] of rows.entries()) {
    const parsed = rowSchema.safeParse(Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== "")));
    if (!parsed.success) {
      rejections.push({ row: index + 2, reason: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ") });
      continue;
    }
    const row = parsed.data;
    const response = await sendToAutomation("lead-import", {
      sourceId: `${input.listSource}:${row.row_id}`,
      email: row.email,
      firstName: row.first_name,
      lastName: row.last_name,
      jobTitle: row.job_title,
      phone: row.phone,
      companyName: row.company,
      website: row.website,
      country: row.country,
      message: row.message,
      consentBasis: consentByColumn[row.consent],
      language: row.language ?? "en",
      receivedAt: new Date().toISOString(),
      importBatch: batch,
    });
    const result = (await response.json().catch(() => ({}))) as { status?: string; issues?: unknown[] };
    const outcome = outcomeByStatus[result.status ?? ""];
    if (!outcome) {
      outcomes.failed += 1;
      const issues = (result.issues ?? []).map((issue) => (typeof issue === "string" ? issue : JSON.stringify(issue))).join("; ");
      rejections.push({ row: index + 2, reason: issues || `Automation answered ${response.status}` });
      continue;
    }
    outcomes[outcome] += 1;
  }

  const accepted = rows.length - rejections.length;
  const { rows: saved } = await pool.query(
    `insert into imports (file_name, list_source, imported_by, total_rows, accepted_rows, rejected_rows, rejections)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id, created_at as "createdAt"`,
    [input.fileName, input.listSource, input.importedBy, rows.length, accepted, rejections.length, JSON.stringify(rejections)],
  );
  return { importId: saved[0].id, totalRows: rows.length, accepted, outcomes, rejections };
}

importsRouter.post("/", async (req, res) => {
  if (!hasImportToken(req)) {
    throw new UnauthorizedError();
  }
  res.status(201).json(await runImport(importSchema.parse(req.body)));
});

importsRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(
    `select id, file_name as "fileName", list_source as "listSource", imported_by as "importedBy",
            total_rows as "totalRows", accepted_rows as "acceptedRows", rejected_rows as "rejectedRows",
            rejections, created_at as "createdAt"
       from imports order by created_at desc limit 20`,
  );
  res.json({ imports: rows });
});
