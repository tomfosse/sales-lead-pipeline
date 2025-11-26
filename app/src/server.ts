import express, { type ErrorRequestHandler } from "express";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { companiesRouter } from "./companies/routes.js";
import { config } from "./config.js";
import { pool } from "./db.js";
import { demoRouter } from "./demo/routes.js";
import { AutomationUnavailableError, ConflictError, NotFoundError, UnauthorizedError } from "./errors.js";
import { importsRouter } from "./imports/routes.js";
import { eventsRouter, leadsRouter } from "./leads/routes.js";
import { metricsRouter } from "./metrics/routes.js";
import { scoringRouter } from "./scoring/routes.js";
import { suppressionsRouter } from "./suppressions/routes.js";

const publicDir = fileURLToPath(new URL("../public", import.meta.url));

const app = express();

app.use(express.json({ limit: "1mb" }));

app.get("/health", async (_req, res) => {
  await pool.query("select 1");
  res.json({ status: "ok" });
});

app.use("/api/leads", leadsRouter);
app.use("/api/events", eventsRouter);
app.use("/api/companies", companiesRouter);
app.use("/api/scoring", scoringRouter);
app.use("/api/suppressions", suppressionsRouter);
app.use("/api/imports", importsRouter);
app.use("/api/metrics", metricsRouter);
app.use("/api/demo", demoRouter);

app.use(express.static(publicDir));

const handleErrors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: "invalid_payload",
      issues: error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    });
    return;
  }
  if (error instanceof NotFoundError) {
    res.status(404).json({ error: `${error.resource}_not_found`, message: error.message });
    return;
  }
  if (error instanceof ConflictError) {
    res.status(409).json({ error: error.code, message: error.message });
    return;
  }
  if (error instanceof UnauthorizedError) {
    res.status(401).json({ error: "unauthorized", message: error.message });
    return;
  }
  if (error instanceof AutomationUnavailableError) {
    console.error(error, error.cause);
    res.status(502).json({ error: "automation_unavailable", message: error.message });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "internal_error" });
};

app.use(handleErrors);

app.listen(config.port, () => {
  console.log(`Lead console listening on port ${config.port}`);
});
