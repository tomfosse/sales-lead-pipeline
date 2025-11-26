const state = {
  view: "leads",
  tier: "",
  outcome: "",
  query: "",
  leads: [],
  selectedId: null,
  demo: null,
};

const escape = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const words = (value) => String(value ?? "").replaceAll("_", " ");

const when = (value) =>
  value ? new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

const knownNames = { "helene.garnier": "Hélène Garnier" };

const ownerName = (email) =>
  email
    ? knownNames[email.split("@")[0]] ?? email
        .split("@")[0]
        .split(".")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ")
    : "";

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers ?? {}) },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(body?.message ?? `Request failed (${response.status})`);
  }
  return body;
}

function toast(message) {
  const element = document.getElementById("toast");
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    element.hidden = true;
  }, 6000);
}

function tierPill(tier) {
  return tier ? `<span class="pill ${tier}">${tier}</span>` : `<span class="pill">pending</span>`;
}

function scoreCell(score) {
  if (score === null || score === undefined) {
    return `<span class="muted">not scored</span>`;
  }
  return `<div class="score">${score}<span class="bar"><i style="width:${score}%"></i></span></div>`;
}

async function loadKpis() {
  const { totals } = await api("api/metrics/overview");
  const minutes = totals.medianProcessingSeconds === null ? "n/a" : `${totals.medianProcessingSeconds} s`;
  const items = [
    [totals.received, "leads received"],
    [totals.hot, "hot leads"],
    [totals.deals, "deals opened in the CRM"],
    [totals.duplicates, "duplicates merged"],
    [totals.suppressed, "opt-outs blocked"],
    [minutes, "median time to the CRM"],
  ];
  document.getElementById("kpis").innerHTML = items
    .map(([value, label]) => `<div class="kpi"><strong>${escape(value)}</strong><span>${label}</span></div>`)
    .join("");
}

async function loadLeads() {
  const params = new URLSearchParams();
  if (state.tier) params.set("tier", state.tier);
  if (state.query) params.set("q", state.query);
  const { leads } = await api(`api/leads?${params}`);
  state.leads = leads;
  const rows = leads
    .map(
      (lead) => `<tr class="clickable ${lead.id === state.selectedId ? "selected" : ""}" data-id="${lead.id}">
        <td><strong>${escape(lead.firstName)} ${escape(lead.lastName)}</strong><small>${escape(lead.jobTitle || "job title unknown")}</small></td>
        <td>${escape(lead.company?.name ?? "No company")}<small>${escape(lead.company?.sector ?? "")}${lead.company?.employees ? ` · ${lead.company.employees} people` : ""}</small></td>
        <td>${scoreCell(lead.score)}</td>
        <td>${tierPill(lead.tier)}<small>${escape(words(lead.status))}</small></td>
        <td>${escape(ownerName(lead.ownerEmail))}<small>${lead.source === "website_form" ? "Website form" : "List import"}</small></td>
        <td><small>${when(lead.receivedAt)}</small></td>
      </tr>`,
    )
    .join("");
  document.getElementById("lead-table").innerHTML = `<thead><tr><th>Lead</th><th>Company</th><th>Score</th><th>Tier</th><th>Owner</th><th>Received</th></tr></thead><tbody>${
    rows || `<tr><td colspan="6" class="empty">No lead yet. Open “Try the pipeline” to send one.</td></tr>`
  }</tbody>`;
}

function renderAttributes(company) {
  if (!company) {
    return `<p class="muted">No company: personal email address and no website.</p>`;
  }
  const attributes = company.attributes ?? {};
  const rows = [
    ["Domain", company.domain, null],
    ["Sector", company.sector, attributes.sector],
    ["Employees", company.employees, attributes.employees],
    ["Location", [company.city, company.region].filter(Boolean).join(", "), attributes.city],
  ];
  return `<dl class="attributes">${rows
    .map(
      ([label, value, provenance]) =>
        `<dt>${label}</dt><dd>${value ? escape(value) : `<span class="muted">unknown</span>`}${
          provenance ? `<small class="muted">${escape(provenance.source)} · retrieved ${when(provenance.retrievedAt)}</small>` : ""
        }</dd>`,
    )
    .join("")}<dt>Enrichment</dt><dd>${escape(words(company.enrichmentStatus))}${
    company.enrichmentError ? `<small class="muted">${escape(company.enrichmentError)}, ${company.enrichmentAttempts} attempts</small>` : ""
  }</dd></dl>`;
}

async function loadLeadDetail() {
  const container = document.getElementById("lead-detail");
  if (!state.selectedId) {
    container.innerHTML = `<p class="empty">Select a lead to see its score, sources and timeline.</p>`;
    return;
  }
  const lead = await api(`api/leads/${state.selectedId}`);
  const crmLink = state.demo?.links?.crm;
  const breakdown = lead.scoreDetails.length
    ? `<div class="breakdown">${lead.scoreDetails
        .map(
          (detail) => `<div class="criterion"><b>${escape(detail.criterion)}</b><span>${detail.points} / ${detail.maxPoints}</span><span class="muted">${escape(detail.reason)}</span></div>`,
        )
        .join("")}</div><small class="muted">Rules ${escape(lead.rulesVersion)}</small>`
    : `<p class="muted">Not scored yet.</p>`;
  const draft = lead.drafts[0];
  container.innerHTML = `
    <h2>${escape(lead.firstName)} ${escape(lead.lastName)} ${tierPill(lead.tier)}</h2>
    <span class="muted">${escape(lead.email)}${lead.phone ? ` · ${escape(lead.phone)}` : ""}</span>
    ${lead.aiSummary ? `<p class="summary">${escape(lead.aiSummary)}</p>` : ""}
    <h3>Score ${lead.score ?? "–"}/100</h3>
    ${breakdown}
    <h3>Company</h3>
    ${renderAttributes(lead.company)}
    <h3>Sources</h3>
    ${lead.sources.map((source) => `<div>${source.source === "website_form" ? "Website form" : "List import"} <span class="muted">${escape(source.sourceId)} · ${when(source.seenAt)}</span></div>`).join("")}
    <h3>CRM</h3>
    <div>${
      lead.crmContactId
        ? `Contact ${escape(lead.crmContactId)}${lead.crmDealId ? ` · deal ${escape(lead.crmDealId)}` : " · no deal"}${lead.crmTaskId ? ` · task ${escape(lead.crmTaskId)}` : ""}${
            crmLink ? ` · <a href="${escape(crmLink)}" target="_blank" rel="noopener">open the CRM sandbox</a>` : ""
          }`
        : `<span class="muted">Not in the CRM</span>`
    }</div>
    ${draft ? `<h3>Draft for ${escape(ownerName(draft.ownerEmail))} (${escape(draft.status)})</h3><div class="draft"><strong>${escape(draft.subject)}</strong>\n\n${escape(draft.body)}</div>` : ""}
    ${
      lead.message || lead.need
        ? `<h3>Original message</h3><div class="draft">${escape(lead.need)}</div>`
        : ""
    }
    <h3>Timeline · ${escape(lead.correlationId)}</h3>
    <ol class="timeline">${lead.events
      .map((event) => `<li class="${event.outcome}"><strong>${escape(event.step)}</strong> <span class="muted">${escape(event.workflow)} · ${when(event.createdAt)}</span>${event.detail ? `<small class="muted">${escape(event.detail)}</small>` : ""}</li>`)
      .join("")}</ol>`;
}

async function loadEvents() {
  const params = state.outcome ? `?outcome=${state.outcome}` : "";
  const { events } = await api(`api/events${params}`);
  document.getElementById("event-table").innerHTML = `<thead><tr><th>When</th><th>Workflow</th><th>Step</th><th>Outcome</th><th>Lead</th><th>Correlation id</th></tr></thead><tbody>${
    events
      .map(
        (event) => `<tr><td><small>${when(event.createdAt)}</small></td><td>${escape(event.workflow)}</td><td>${escape(event.step)}<small>${escape(event.detail)}</small></td><td><span class="pill ${event.outcome}">${event.outcome}</span></td><td>${
          event.leadId ? `<a href="#lead-${event.leadId}">${escape(event.leadName)}</a>` : `<span class="muted">none stored</span>`
        }</td><td><small>${escape(event.correlationId)}</small></td></tr>`,
      )
      .join("") || `<tr><td colspan="6" class="empty">Nothing yet.</td></tr>`
  }</tbody>`;
}

async function loadSuppressions() {
  const { suppressions } = await api("api/suppressions");
  document.getElementById("suppression-table").innerHTML = `<thead><tr><th>Rule</th><th>Value</th><th>Reason</th><th>Added by</th><th>Since</th></tr></thead><tbody>${suppressions
    .map(
      (item) => `<tr><td><span class="pill">${item.kind}</span></td><td>${escape(item.value)}</td><td>${escape(item.reason)}</td><td>${escape(ownerName(item.addedBy))}</td><td><small>${when(item.createdAt)}</small></td></tr>`,
    )
    .join("")}</tbody>`;
}

async function loadImports() {
  const { imports } = await api("api/imports");
  document.getElementById("import-table").innerHTML = `<thead><tr><th>File</th><th>List</th><th>Rows</th><th>Rejected rows</th><th>Imported</th></tr></thead><tbody>${
    imports
      .map(
        (item) => `<tr><td>${escape(item.fileName)}<small>${escape(ownerName(item.importedBy))}</small></td><td>${escape(item.listSource)}</td><td>${item.acceptedRows} accepted of ${item.totalRows}</td><td>${
          item.rejections.map((rejection) => `<small>Row ${rejection.row}: ${escape(rejection.reason)}</small>`).join("") || `<span class="muted">none</span>`
        }</td><td><small>${when(item.createdAt)}</small></td></tr>`,
      )
      .join("") || `<tr><td colspan="5" class="empty">No import yet.</td></tr>`
  }</tbody>`;
}

async function loadDemo() {
  state.demo = await api("api/demo");
  const links = state.demo.links ?? {};
  const entries = [
    ["n8n workflows", links.workflows],
    ["CRM sandbox", links.crm],
    ["Website form", links.website],
    ["Sent emails", links.mailbox],
  ].filter(([, href]) => href);
  const banner = document.getElementById("links");
  banner.innerHTML = `<p class="demo-claim">Everything on this demo except the n8n workflows was vibe-coded, to show them in conditions faithful to professional use.</p><div class="demo-links"><strong>Live demo</strong><span>Synthetic data, mocked integrations. Look behind the scenes:</span>${entries
    .map(([label, href]) => `<a href="${escape(href)}" target="_blank" rel="noopener">${label} ↗</a>`)
    .join("")}</div>`;
  banner.hidden = entries.length === 0;
  if (!state.demo.enabled) {
    document.querySelector('[data-view="try"]').hidden = true;
    return;
  }
  document.getElementById("personas").innerHTML = state.demo.personas
    .map(
      (persona) => `<button class="persona" data-persona="${persona.key}"><strong>${escape(persona.name)}</strong><span class="muted">${escape(persona.label)}</span><em>${escape(persona.expected)}</em></button>`,
    )
    .join("");
  const outage = document.getElementById("toggle-outage");
  outage.textContent = state.demo.enrichmentOutage ? "End the outage" : "Simulate an outage";
  outage.classList.toggle("danger", state.demo.enrichmentOutage);
}

function showView(view) {
  state.view = view;
  for (const section of document.querySelectorAll(".view")) {
    section.hidden = section.id !== `view-${view}`;
  }
  for (const link of document.querySelectorAll("#views a")) {
    link.classList.toggle("active", link.dataset.view === view);
  }
  refresh();
}

async function refresh() {
  try {
    await loadKpis();
    if (state.view === "leads") {
      await loadLeads();
      await loadLeadDetail();
    } else if (state.view === "activity") {
      await loadEvents();
    } else if (state.view === "suppressions") {
      await loadSuppressions();
    } else if (state.view === "imports") {
      await loadImports();
    }
  } catch (error) {
    console.error(error);
  }
}

function followHash() {
  const hash = location.hash.slice(1);
  const lead = hash.match(/^lead-(\d+)$/);
  if (lead) {
    state.selectedId = Number(lead[1]);
    showView("leads");
    return;
  }
  showView(["leads", "activity", "suppressions", "imports", "try"].includes(hash) ? hash : "leads");
}

document.getElementById("lead-table").addEventListener("click", (event) => {
  const row = event.target.closest("tr[data-id]");
  if (row) {
    location.hash = `lead-${row.dataset.id}`;
  }
});

document.getElementById("tier-filters").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  state.tier = button.dataset.tier;
  for (const other of event.currentTarget.querySelectorAll("button")) other.classList.toggle("active", other === button);
  loadLeads();
});

document.getElementById("outcome-filters").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  state.outcome = button.dataset.outcome;
  for (const other of event.currentTarget.querySelectorAll("button")) other.classList.toggle("active", other === button);
  loadEvents();
});

let searchTimer;
document.getElementById("search").addEventListener("input", (event) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = event.target.value.trim();
    loadLeads();
  }, 250);
});

document.getElementById("personas").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-persona]");
  if (!button) return;
  button.disabled = true;
  try {
    const result = await api(`api/demo/personas/${button.dataset.persona}`, { method: "POST" });
    const messages = {
      accepted: `Accepted by n8n as lead #${result.leadId}. Enrichment, scoring and the CRM sync follow in a few seconds.`,
      duplicate: `Recognised as lead #${result.leadId} (matched on ${words(result.matchedOn)}): merged, nothing created.`,
      suppressed: "Refused: this contact is on the suppression list. Nothing was stored.",
    };
    toast(messages[result.status] ?? `n8n answered: ${result.status ?? "unknown"}`);
    if (result.leadId) {
      setTimeout(() => {
        location.hash = `lead-${result.leadId}`;
      }, 2500);
    }
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("import-sample").addEventListener("click", async (event) => {
  event.target.disabled = true;
  toast("Importing the list: each row goes through n8n…");
  try {
    const result = await api("api/demo/import", { method: "POST" });
    toast(`${result.totalRows} rows: ${result.outcomes.created} new leads, ${result.outcomes.duplicate} duplicates, ${result.outcomes.suppressed} opted out, ${result.rejections.length} rejected.`);
    location.hash = "imports";
  } catch (error) {
    toast(error.message);
  } finally {
    event.target.disabled = false;
  }
});

document.getElementById("toggle-outage").addEventListener("click", async () => {
  try {
    const result = await api("api/demo/enrichment-outage", { method: "POST", body: JSON.stringify({ enabled: !state.demo.enrichmentOutage }) });
    toast(result.outage ? "The enrichment provider now answers 503." : "The enrichment provider is back.");
    await loadDemo();
  } catch (error) {
    toast(error.message);
  }
});

window.addEventListener("hashchange", followHash);

loadDemo().catch(console.error);
followHash();
setInterval(refresh, 8000);
