import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { crmSnapshot, handleCrm, resetCrm } from "./crm.js";
import { enrichmentStatus, lookupCompany, setOutage } from "./enrichment.js";
import { personas, submitForm } from "./website.js";

const port = Number(process.env.PORT ?? 4030);
const crmToken = process.env.CRM_ACCESS_TOKEN ?? "";
const enrichmentKey = process.env.ENRICHMENT_API_KEY ?? "";
const publicDir = new URL("../public/", import.meta.url);

let crmWindow = { startedAt: Date.now(), count: 0 };

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(JSON.stringify(body));
}

async function sendPage(res, file) {
  const html = await readFile(new URL(file, publicDir), "utf8");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(undefined);
      }
    });
  });
}

function bearer(req) {
  return (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
}

function crmThrottled() {
  if (Date.now() - crmWindow.startedAt > 10_000) {
    crmWindow = { startedAt: Date.now(), count: 0 };
  }
  crmWindow.count += 1;
  return crmWindow.count > 100;
}

async function route(req, res) {
  const url = new URL(req.url, "http://sandbox");
  const path = url.pathname;
  const body = ["POST", "PATCH", "PUT"].includes(req.method) ? await readBody(req) : null;
  if (body === undefined) {
    send(res, 400, { error: "invalid_json" });
    return;
  }

  if (path === "/health") {
    send(res, 200, { status: "ok" });
    return;
  }

  if (path.startsWith("/crm/v3/") || path.startsWith("/crm/v4/")) {
    if (bearer(req) !== crmToken) {
      send(res, 401, { status: "error", category: "INVALID_AUTHENTICATION", message: "Authentication credentials not found." });
      return;
    }
    if (crmThrottled()) {
      send(res, 429, { status: "error", category: "RATE_LIMITS", message: "You have reached your secondly limit." }, { "Retry-After": "1" });
      return;
    }
    const result = handleCrm(req.method, path, body);
    send(res, result.status, result.body);
    return;
  }
  if (path === "/crm/api/snapshot") {
    send(res, 200, crmSnapshot());
    return;
  }
  if (path === "/crm/admin/reset" && req.method === "POST") {
    resetCrm();
    send(res, 200, { reset: true });
    return;
  }
  if (path === "/crm/" || path === "/crm") {
    await sendPage(res, "crm.html");
    return;
  }

  if (path === "/enrichment/v1/companies" && req.method === "GET") {
    if (bearer(req) !== enrichmentKey) {
      send(res, 401, { error: "invalid_api_key" });
      return;
    }
    const result = lookupCompany(url.searchParams.get("domain"));
    send(res, result.status, result.body, result.headers);
    return;
  }
  if (path === "/enrichment/admin/status") {
    send(res, 200, enrichmentStatus());
    return;
  }
  if (path === "/enrichment/admin/outage" && req.method === "POST") {
    send(res, 200, setOutage(Boolean(body?.enabled)));
    return;
  }

  if (path === "/website/" || path === "/website") {
    await sendPage(res, "website.html");
    return;
  }
  if (path === "/website/api/personas" && req.method === "GET") {
    send(res, 200, { personas: personas.map(({ key, label, expected, form }) => ({ key, label, expected, name: `${form.firstName} ${form.lastName}`, company: form.company })) });
    return;
  }
  const personaMatch = path.match(/^\/website\/api\/personas\/([a-z0-9-]+)\/submit$/);
  if (personaMatch && req.method === "POST") {
    const persona = personas.find((candidate) => candidate.key === personaMatch[1]);
    if (!persona) {
      send(res, 404, { error: "persona_not_found" });
      return;
    }
    const result = await submitForm(persona.form);
    send(res, result.status, result.body);
    return;
  }
  if (path === "/website/api/contact" && req.method === "POST") {
    const required = ["firstName", "lastName", "email", "message"];
    if (!body || required.some((field) => typeof body[field] !== "string" || !body[field].trim()) || body.consent !== true) {
      send(res, 400, { error: "missing_fields", message: "Name, email, message and consent are required" });
      return;
    }
    const form = Object.fromEntries(
      ["firstName", "lastName", "email", "jobTitle", "phone", "company", "website", "message", "language"].map((field) => [field, String(body[field] ?? "").slice(0, 2000)]),
    );
    const result = await submitForm({ ...form, language: form.language === "fr" ? "fr" : "en" });
    send(res, result.status, result.body);
    return;
  }

  send(res, 404, { error: "not_found" });
}

createServer((req, res) => {
  route(req, res).catch((error) => {
    console.error(error);
    send(res, 502, { error: "sandbox_error", message: error.message });
  });
}).listen(port, () => {
  console.log(`Sandbox listening on port ${port}`);
});
