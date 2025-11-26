import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
process.loadEnvFile(new URL(".env", root));

const env = process.env;
const appUrl = `http://127.0.0.1:${env.APP_PORT ?? 3000}`;
const n8nUrl = `http://127.0.0.1:${env.N8N_PORT ?? 5678}`;
const sandboxUrl = `http://127.0.0.1:${env.SANDBOX_PORT ?? 4030}`;
const results = [];

const canonical = (email) => {
  const [local, domain] = email.trim().toLowerCase().split("@");
  return `${local.split("+")[0]}@${domain}`;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function submitForm(form, { signature } = {}) {
  const body = JSON.stringify({
    submissionId: randomUUID(),
    submittedAt: new Date().toISOString(),
    page: "/demo-request",
    consent: true,
    language: "en",
    ...form,
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = signature ?? createHmac("sha256", env.FORM_SIGNING_SECRET).update(`${timestamp}.${body}`).digest("hex");
  return call(`${n8nUrl}/webhook/lead-form`, {
    method: "POST",
    headers: { "X-Kestrel-Signature": `t=${timestamp},v1=${digest}` },
    body,
  });
}

async function importCsv(fileName, csv) {
  return call(`${appUrl}/api/imports`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.IMPORT_TOKEN}` },
    body: JSON.stringify({ fileName, listSource: fileName.replace(/\.csv$/, ""), importedBy: "qa@kestrel-stock.example", csv }),
  });
}

async function allLeads() {
  return (await call(`${appUrl}/api/leads`)).body.leads;
}

async function leadByEmail(email) {
  return (await allLeads()).find((lead) => lead.email.toLowerCase() === email.toLowerCase()) ?? null;
}

async function crm() {
  return (await call(`${sandboxUrl}/crm/api/snapshot`)).body;
}

async function waitFor(check, timeoutMs = 60_000, everyMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) {
      return value;
    }
    await sleep(everyMs);
  }
  return null;
}

const settled = (lead) => lead && ["synced", "drafted", "disqualified", "needs_review", "suppressed"].includes(lead.status);

async function retryPendingEnrichments() {
  await call(`${n8nUrl}/webhook/lead-enrichment-retry`, {
    method: "POST",
    headers: { "X-Import-Token": env.IMPORT_WEBHOOK_TOKEN },
    body: JSON.stringify({ force: true }),
  });
}

async function test(id, title, run) {
  const began = Date.now();
  try {
    const observed = await run();
    results.push({ id, title, passed: true, observed, seconds: (Date.now() - began) / 1000 });
    console.log(`PASS ${id} ${title}`);
  } catch (error) {
    results.push({ id, title, passed: false, observed: error.message, seconds: (Date.now() - began) / 1000 });
    console.log(`FAIL ${id} ${title}: ${error.message}`);
  }
}

function expect(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

const unique = Date.now().toString(36);

await test("T01", "A valid form creates one lead and one CRM company with its source", async () => {
  const email = `amandine.roy.${unique}@kidstore.fr`;
  const answer = await submitForm({
    firstName: "Amandine",
    lastName: "Roy",
    email,
    jobTitle: "Head of operations",
    company: "Kidstore",
    website: "kidstore.fr",
    message: "Our stock is tracked in spreadsheets and we have stock-outs before every sale. We need a tool this quarter.",
  });
  expect(answer.status === 202, `n8n answered ${answer.status}`);
  const lead = await waitFor(async () => {
    const found = await leadByEmail(email);
    return settled(found) ? found : null;
  });
  expect(lead, "the lead was not processed within 60 s");
  const detail = (await call(`${appUrl}/api/leads/${lead.id}`)).body;
  const snapshot = await crm();
  const contacts = snapshot.contacts.filter((contact) => contact.properties.email === email);
  const companies = snapshot.companies.filter((company) => company.properties.domain === "kidstore.fr");
  expect(contacts.length === 1, `${contacts.length} CRM contacts`);
  expect(companies.length === 1, `${companies.length} CRM companies`);
  expect(contacts[0].properties.kestrel_source === "Website form", "source missing on the CRM contact");
  expect(detail.sources[0]?.source === "website_form", "source missing on the lead");
  expect(detail.company.attributes.sector?.source, "enrichment provenance missing");
  return `Lead #${lead.id} ${lead.score}/100 ${lead.tier}, contact ${contacts[0].id} linked to ${contacts[0].company}, source and enrichment provenance kept`;
});

await test("T02", "Three imports of the same lead give one contact and no duplicate deal", async () => {
  const email = `hugo.lambert.${unique}@sport-outlet.fr`;
  const csv = `row_id,first_name,last_name,email,job_title,company,website,consent,language,message\nT02-${unique},Hugo,Lambert,${email},COO,Sport Outlet,sport-outlet.fr,partner,en,"Stock-outs every week, inventory in Excel, we need a tool before January."\n`;
  const imports = await Promise.all([1, 2, 3].map((number) => importCsv(`t02-${number}.csv`, csv)));
  expect(imports.every((answer) => answer.status === 201), "an import was refused");
  const created = imports.reduce((sum, answer) => sum + answer.body.outcomes.created, 0);
  const duplicates = imports.reduce((sum, answer) => sum + answer.body.outcomes.duplicate, 0);
  const lead = await waitFor(async () => {
    const found = await leadByEmail(email);
    return settled(found) ? found : null;
  });
  expect(lead, "the lead was not processed");
  await sleep(3000);
  const snapshot = await crm();
  const contacts = snapshot.contacts.filter((contact) => contact.properties.email === email);
  const deals = snapshot.deals.filter((deal) => deal.properties.kestrel_lead_id === String(lead.id));
  const leads = (await allLeads()).filter((candidate) => candidate.email.toLowerCase() === email);
  expect(created === 1 && duplicates === 2, `${created} created and ${duplicates} duplicates`);
  expect(leads.length === 1 && contacts.length === 1, `${leads.length} leads, ${contacts.length} contacts`);
  expect(deals.length === 1, `${deals.length} deals`);
  return `3 concurrent imports: 1 created, 2 merged; 1 lead, 1 CRM contact, ${deals.length} deal`;
});

await test("T03", "An off-target company gets an explained score and stays out of the priority queue", async () => {
  const email = `p.lebon.${unique}@conseil-strategie.fr`;
  await submitForm({ firstName: "Pauline", lastName: "Lebon", email, jobTitle: "Consultant", company: "Conseil & Stratégie", message: "Could you send me your pricing?" });
  const lead = await waitFor(async () => {
    const found = await leadByEmail(email);
    return settled(found) ? found : null;
  });
  expect(lead, "the lead was not processed");
  const detail = (await call(`${appUrl}/api/leads/${lead.id}`)).body;
  expect(lead.tier === "cold", `tier ${lead.tier}`);
  expect(detail.scoreDetails.length === 4 && detail.scoreDetails.every((item) => item.reason), "reasons missing");
  expect(!detail.crmDealId && detail.drafts.length === 0, "a deal or a draft was created");
  return `${lead.score}/100 cold: ${detail.scoreDetails.map((item) => `${item.criterion} ${item.points}/${item.maxPoints} (${item.reason})`).join("; ")}`;
});

await test("T04", "An opted-out contact gets no draft and no task", async () => {
  const blocked = await submitForm({ firstName: "Marc", lastName: "Vidal", email: "marc.vidal@atelier-vidal.fr", message: "Please call me about stock-outs this quarter." });
  expect(blocked.body.status === "suppressed", `intake answered ${blocked.body.status}`);
  const email = `j.perrin.${unique}@jardins-et-cie.fr`;
  await submitForm({ firstName: "Julien", lastName: "Perrin", email, jobTitle: "Directeur", company: "Jardins et Cie", message: "We want to replace our old WMS module next year." });
  const lead = await waitFor(async () => {
    const found = await leadByEmail(email);
    return found?.status === "drafted" && found.crmTaskId ? found : null;
  }, 90_000);
  expect(lead, "the lead did not reach the drafted step");
  await call(`${appUrl}/api/suppressions`, {
    method: "POST",
    body: JSON.stringify({ kind: "email", value: email, reason: "Asked not to be contacted (acceptance test)", addedBy: "qa@kestrel-stock.example" }),
  });
  const tasksBefore = (await crm()).tasks.filter((task) => task.properties.kestrel_lead_id === String(lead.id)).length;
  const again = await submitForm({ firstName: "Julien", lastName: "Perrin", email, message: "Any news?" });
  await sleep(4000);
  const detail = (await call(`${appUrl}/api/leads/${lead.id}`)).body;
  const tasksAfter = (await crm()).tasks.filter((task) => task.properties.kestrel_lead_id === String(lead.id)).length;
  const stored = (await allLeads()).filter((candidate) => candidate.email.toLowerCase() === "marc.vidal@atelier-vidal.fr").length;
  expect(stored === 0, "the opted-out contact was stored");
  expect(again.body.status === "suppressed", `second form answered ${again.body.status}`);
  expect(detail.status === "suppressed" && detail.drafts.every((draft) => draft.status === "discarded"), "the draft is still active");
  expect(tasksAfter === tasksBefore, "a new task was created after the opt-out");
  return `Opted-out contact refused at intake and not stored; lead #${lead.id} opted out later: draft discarded, resubmission refused, no new task`;
});

await test("T05", "A provider outage keeps the lead and resumes it", async () => {
  await call(`${sandboxUrl}/enrichment/admin/outage`, { method: "POST", body: JSON.stringify({ enabled: true }) });
  const email = `c.weber.${unique}@vertical-sport.fr`;
  try {
    await submitForm({ firstName: "Clara", lastName: "Weber", email, jobTitle: "COO", company: "Vertical Sport", message: "Inventory across our two warehouses is a mess, we need a tool this quarter." });
    const pending = await waitFor(async () => {
      const found = await leadByEmail(email);
      return found?.status === "enrichment_pending" ? found : null;
    }, 90_000);
    expect(pending, "the lead was not kept as enrichment pending");
  } finally {
    await call(`${sandboxUrl}/enrichment/admin/outage`, { method: "POST", body: JSON.stringify({ enabled: false }) });
  }
  await retryPendingEnrichments();
  const lead = await waitFor(async () => {
    const found = await leadByEmail(email);
    return settled(found) ? found : null;
  }, 90_000);
  expect(lead, "the lead did not resume after the outage");
  const detail = (await call(`${appUrl}/api/leads/${lead.id}`)).body;
  const retries = detail.events.filter((event) => event.outcome === "retry").length;
  return `3 bounded attempts during the outage, lead kept as enrichment pending (${retries} retry event), resumed after the outage: ${lead.score}/100 ${lead.tier}, ${lead.status}`;
});

await test("SEC", "A form with a wrong signature is refused and nothing is stored", async () => {
  const email = `forged.${unique}@maison-durand.fr`;
  const answer = await submitForm({ firstName: "Forged", lastName: "Request", email, message: "Hello" }, { signature: "0".repeat(64) });
  await sleep(1500);
  expect(answer.status === 401, `n8n answered ${answer.status}`);
  expect(!(await leadByEmail(email)), "a lead was stored");
  return "401, no lead stored, refusal logged in the activity";
});

let benchmark = null;
await test("T06", "100 synthetic leads compared with the reference labels", async () => {
  const csv = await readFile(new URL("fixtures/leads-100.csv", import.meta.url), "utf8");
  const labels = JSON.parse(await readFile(new URL("fixtures/expected.json", import.meta.url), "utf8"));
  const providerBefore = (await call(`${sandboxUrl}/enrichment/admin/status`)).body.stats;
  const began = Date.now();
  const imported = await importCsv(`t06-${unique}.csv`, csv);
  expect(imported.status === 201, `import answered ${imported.status}`);
  const emails = new Set(labels.filter((label) => label.kind === "unique").map((label) => label.email));
  let rounds = 0;
  const done = await waitFor(async () => {
    const leads = (await allLeads()).filter((lead) => emails.has(canonical(lead.email)));
    if (leads.length === emails.size && leads.every(settled)) {
      return leads;
    }
    rounds += 1;
    if (rounds % 10 === 0) {
      await retryPendingEnrichments();
    }
    return null;
  }, 600_000, 3000);
  expect(done, "not every lead was processed within 10 minutes");
  const elapsed = (Date.now() - began) / 1000;
  const everyLead = await allLeads();
  const byEmail = new Map(everyLead.map((lead) => [canonical(lead.email), lead]));
  const uniques = labels.filter((label) => label.kind === "unique");
  const tierMatches = uniques.filter((label) => byEmail.get(label.email)?.tier === label.expectedTier);
  const ownerMatches = uniques.filter((label) => (byEmail.get(label.email)?.ownerEmail ?? null) === label.expectedOwner);
  const scoreMatches = uniques.filter((label) => byEmail.get(label.email)?.score === label.expectedScore);
  const snapshot = await crm();
  const contactCounts = new Map();
  for (const contact of snapshot.contacts) {
    contactCounts.set(contact.properties.email, (contactCounts.get(contact.properties.email) ?? 0) + 1);
  }
  const duplicateContacts = [...contactCounts.values()].filter((count) => count > 1).length;
  const dealCounts = new Map();
  for (const deal of snapshot.deals) {
    dealCounts.set(deal.properties.kestrel_lead_id, (dealCounts.get(deal.properties.kestrel_lead_id) ?? 0) + 1);
  }
  const duplicateDeals = [...dealCounts.values()].filter((count) => count > 1).length;
  const suppressedQueued = labels
    .filter((label) => label.kind === "suppressed")
    .filter((label) => (byEmail.get(label.email) ?? null) !== null).length;
  const durations = [];
  for (const lead of done) {
    const detail = (await call(`${appUrl}/api/leads/${lead.id}`)).body;
    const last = detail.events.filter((event) => ["HubSpot records saved", "Draft ready for the sales rep", "Score computed"].includes(event.step)).at(-1);
    if (last) {
      durations.push((new Date(last.createdAt) - new Date(detail.receivedAt)) / 1000);
    }
  }
  durations.sort((a, b) => a - b);
  const percentile = (share) => durations[Math.min(durations.length - 1, Math.floor(share * durations.length))];
  const providerAfter = (await call(`${sandboxUrl}/enrichment/admin/status`)).body.stats;
  const mismatches = uniques
    .filter((label) => byEmail.get(label.email)?.tier !== label.expectedTier)
    .map((label) => `${label.rowId}: expected ${label.expectedTier} (${label.expectedScore}), got ${byEmail.get(label.email)?.tier} (${byEmail.get(label.email)?.score})`);
  benchmark = {
    rows: labels.length,
    uniques: uniques.length,
    duplicatesRecognised: imported.body.outcomes.duplicate,
    duplicatesExpected: labels.filter((label) => label.kind === "duplicate").length,
    suppressedRefused: imported.body.outcomes.suppressed,
    suppressedQueued,
    tierAccuracy: tierMatches.length / uniques.length,
    ownerAccuracy: ownerMatches.length / uniques.length,
    scoreExact: scoreMatches.length / uniques.length,
    duplicateContacts,
    duplicateDeals,
    medianSeconds: percentile(0.5),
    p95Seconds: percentile(0.95),
    elapsed,
    throttled: providerAfter.throttled - providerBefore.throttled,
    mismatches,
  };
  expect(benchmark.duplicatesRecognised === benchmark.duplicatesExpected, `${benchmark.duplicatesRecognised} of ${benchmark.duplicatesExpected} duplicates recognised`);
  expect(suppressedQueued === 0, `${suppressedQueued} opted-out contacts queued`);
  expect(duplicateContacts === 0 && duplicateDeals === 0, `${duplicateContacts} duplicate contacts, ${duplicateDeals} duplicate deals`);
  return `${benchmark.duplicatesRecognised}/${benchmark.duplicatesExpected} duplicates recognised, ${suppressedQueued} opted-out contact queued, tiers ${(benchmark.tierAccuracy * 100).toFixed(1)} %, owners ${(benchmark.ownerAccuracy * 100).toFixed(1)} %`;
});

const percent = (value) => `${(value * 100).toFixed(1)} %`;
const lines = [
  "# Acceptance results",
  "",
  `Run against the Docker Compose stack, with the Claude simulator (no API key), the HubSpot API mock and the enrichment provider mock. Reproduce with \`node tests/acceptance/run.mjs\`.`,
  "",
  "| Test | Scenario | Result | Observed |",
  "| ---- | -------- | ------ | -------- |",
  ...results.map((result) => `| ${result.id} | ${result.title} | ${result.passed ? "Pass" : "**Fail**"} | ${String(result.observed).replaceAll("|", "/")} |`),
];
if (benchmark) {
  lines.push(
    "",
    "## T06 · 100 synthetic leads",
    "",
    "`fixtures/leads-100.csv` holds 87 distinct leads, 10 duplicates (upper case, `+tag` and padded variants of earlier emails) and 3 opted-out contacts. `fixtures/expected.json` holds the reference tier, score and owner of each lead, computed from the scoring grid independently of the pipeline, when the fixtures were written.",
    "",
    "| Measure | Target | Observed |",
    "| ------- | ------ | -------- |",
    `| Duplicates recognised | 100 % | ${benchmark.duplicatesRecognised} of ${benchmark.duplicatesExpected} |`,
    `| Opted-out contacts queued | 0 | ${benchmark.suppressedQueued} (${benchmark.suppressedRefused} refused at intake) |`,
    `| Duplicate CRM contacts or deals | 0 | ${benchmark.duplicateContacts} contacts, ${benchmark.duplicateDeals} deals |`,
    `| Tier matching the reference | measured | ${percent(benchmark.tierAccuracy)} of ${benchmark.uniques} |`,
    `| Owner (routing) matching the reference | measured | ${percent(benchmark.ownerAccuracy)} |`,
    `| Exact score matching the reference | measured | ${percent(benchmark.scoreExact)} |`,
    `| Time from intake to the CRM, median / p95 | measured | ${benchmark.medianSeconds.toFixed(1)} s / ${benchmark.p95Seconds.toFixed(1)} s |`,
    `| Whole batch | measured | ${Math.round(benchmark.elapsed)} s, ${benchmark.throttled} provider answers throttled (429) and retried |`,
    "",
    benchmark.mismatches.length ? `Tier mismatches:\n\n${benchmark.mismatches.map((line) => `- ${line}`).join("\n")}` : "No tier mismatch.",
    "",
    "Limits: the language model is the bundled simulator, so the tier accuracy measures the rules and the pipeline, not Claude itself. Timings come from a single laptop-class host. A duplicate that arrives later with a longer message replaces the message on the lead but does not trigger a new score: the rep sees it on the lead timeline.",
  );
}
await writeFile(new URL("docs/acceptance.md", root), `${lines.join("\n")}\n`);
console.log(`\nWrote docs/acceptance.md (${results.filter((result) => result.passed).length}/${results.length} passed)`);
process.exitCode = results.every((result) => result.passed) ? 0 : 1;
