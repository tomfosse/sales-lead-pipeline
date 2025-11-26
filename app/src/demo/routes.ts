import { Router } from "express";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { config } from "../config.js";
import { NotFoundError } from "../errors.js";
import { runImport } from "../imports/routes.js";
import { addSuppression } from "../suppressions/routes.js";

export const demoRouter = Router();

const sampleImport = fileURLToPath(new URL("../../demo-data/salon-supply-chain-2025.csv", import.meta.url));

async function sandbox(path: string, init?: RequestInit) {
  if (!config.demo.sandboxUrl) {
    throw new NotFoundError("demo");
  }
  const response = await fetch(`${config.demo.sandboxUrl}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
  return { status: response.status, body: await response.json() };
}

demoRouter.get("/", async (_req, res) => {
  if (!config.demo.sandboxUrl) {
    res.json({ enabled: false });
    return;
  }
  const [personas, provider] = await Promise.all([sandbox("/website/api/personas"), sandbox("/enrichment/admin/status")]);
  res.json({
    enabled: true,
    personas: personas.body.personas,
    enrichmentOutage: provider.body.outage,
    links: {
      crm: config.demo.crmUrl,
      mailbox: config.demo.mailboxUrl,
      workflows: config.demo.workflowsUrl,
      website: config.demo.websiteUrl,
    },
  });
});

demoRouter.post("/personas/:key", async (req, res) => {
  const { key } = z.object({ key: z.string().regex(/^[a-z0-9-]{2,40}$/) }).parse(req.params);
  const result = await sandbox(`/website/api/personas/${key}/submit`, { method: "POST" });
  res.status(result.status).json(result.body);
});

demoRouter.post("/import", async (_req, res) => {
  const csv = await readFile(sampleImport, "utf8");
  res.status(201).json(
    await runImport({
      fileName: "salon-supply-chain-2025.csv",
      listSource: "salon-supply-chain-2025",
      importedBy: "helene.garnier@kestrel-stock.example",
      csv,
    }),
  );
});

demoRouter.post("/enrichment-outage", async (req, res) => {
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  const result = await sandbox("/enrichment/admin/outage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  res.status(result.status).json(result.body);
});

demoRouter.post("/opt-out", async (req, res) => {
  const { email } = z.object({ email: z.email() }).parse(req.body);
  res.status(201).json(
    await addSuppression({ kind: "email", value: email, reason: "Asked not to be contacted (demo)", addedBy: "helene.garnier@kestrel-stock.example" }),
  );
});
