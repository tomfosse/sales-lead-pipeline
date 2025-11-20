import { companiesByDomain } from "./companies.js";

const perMinute = Number(process.env.ENRICHMENT_QUOTA_PER_MINUTE ?? 40);

let outage = false;
let window = { startedAt: Date.now(), count: 0 };
const stats = { served: 0, notFound: 0, throttled: 0, unavailable: 0 };

export function setOutage(enabled) {
  outage = enabled;
  return { outage };
}

export function enrichmentStatus() {
  return { outage, quotaPerMinute: perMinute, stats };
}

export function lookupCompany(domain) {
  if (outage) {
    stats.unavailable += 1;
    return { status: 503, body: { error: "service_unavailable", message: "Enrichment provider is under maintenance" } };
  }
  if (Date.now() - window.startedAt > 60_000) {
    window = { startedAt: Date.now(), count: 0 };
  }
  window.count += 1;
  if (window.count > perMinute) {
    stats.throttled += 1;
    return {
      status: 429,
      headers: { "Retry-After": String(Math.ceil((60_000 - (Date.now() - window.startedAt)) / 1000)) },
      body: { error: "rate_limited", message: `Quota of ${perMinute} lookups per minute reached` },
    };
  }
  const company = companiesByDomain.get(String(domain ?? "").toLowerCase());
  if (!company) {
    stats.notFound += 1;
    return { status: 404, body: { error: "not_found", message: "No company registered for this domain" } };
  }
  stats.served += 1;
  return {
    status: 200,
    body: {
      domain: company.domain,
      legal_name: company.name,
      industry: company.sector,
      employee_count: company.employees,
      headquarters: { city: company.city, region: company.region, country: company.country },
      as_of: "2025-10-31",
      provider: "Firmo (synthetic dataset)",
    },
  };
}
