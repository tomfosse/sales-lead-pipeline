import { existsSync, readFileSync, writeFileSync } from "node:fs";

const storeFile = process.env.CRM_STORE_FILE ?? "/data/crm.json";

const owners = [
  { id: "71001", email: "camille.laurent@kestrel-stock.example", firstName: "Camille", lastName: "Laurent" },
  { id: "71002", email: "julien.moreau@kestrel-stock.example", firstName: "Julien", lastName: "Moreau" },
  { id: "71003", email: "sarah.benali@kestrel-stock.example", firstName: "Sarah", lastName: "Benali" },
  { id: "71004", email: "helene.garnier@kestrel-stock.example", firstName: "Hélène", lastName: "Garnier" },
];

const uniqueProperty = { contacts: "email", companies: "domain" };

function emptyStore() {
  return { nextId: 5100, objects: { contacts: [], companies: [], deals: [], tasks: [] }, associations: [], requests: [] };
}

let store = existsSync(storeFile) ? JSON.parse(readFileSync(storeFile, "utf8")) : emptyStore();

function save() {
  try {
    writeFileSync(storeFile, JSON.stringify(store));
  } catch {
    return;
  }
}

export function resetCrm() {
  store = emptyStore();
  save();
}

function now() {
  return new Date().toISOString();
}

function view(record) {
  return { id: record.id, properties: record.properties, createdAt: record.createdAt, updatedAt: record.updatedAt, archived: false };
}

function error(status, category, message) {
  return { status, body: { status: "error", category, message, correlationId: crypto.randomUUID() } };
}

function matches(record, filter) {
  const value = String(record.properties[filter.propertyName] ?? "").toLowerCase();
  const expected = String(filter.value ?? "").toLowerCase();
  if (filter.operator === "EQ") {
    return value === expected;
  }
  if (filter.operator === "CONTAINS_TOKEN") {
    return value.includes(expected);
  }
  if (filter.operator === "HAS_PROPERTY") {
    return value !== "";
  }
  return false;
}

function search(type, body) {
  const groups = body?.filterGroups ?? [];
  const results = store.objects[type].filter((record) =>
    groups.length === 0 ? true : groups.some((group) => (group.filters ?? []).every((filter) => matches(record, filter))),
  );
  return { status: 200, body: { total: results.length, results: results.slice(0, body?.limit ?? 10).map(view) } };
}

function create(type, body) {
  const properties = body?.properties ?? {};
  const unique = uniqueProperty[type];
  if (unique && properties[unique]) {
    const existing = store.objects[type].find(
      (record) => String(record.properties[unique]).toLowerCase() === String(properties[unique]).toLowerCase(),
    );
    if (existing) {
      return error(409, "CONFLICT", `Contact already exists. Existing ID: ${existing.id}`);
    }
  }
  const record = { id: String(store.nextId++), properties, createdAt: now(), updatedAt: now() };
  store.objects[type].push(record);
  for (const association of body?.associations ?? []) {
    store.associations.push({ from: `${type}:${record.id}`, to: `${association.to.objectType ?? "companies"}:${association.to.id}` });
  }
  save();
  return { status: 201, body: view(record) };
}

function update(type, id, body) {
  const record = store.objects[type].find((candidate) => candidate.id === id);
  if (!record) {
    return error(404, "OBJECT_NOT_FOUND", `resource not found`);
  }
  record.properties = { ...record.properties, ...(body?.properties ?? {}) };
  record.updatedAt = now();
  save();
  return { status: 200, body: view(record) };
}

export function handleCrm(method, path, body) {
  const types = "(contacts|companies|deals|tasks)";
  let match;
  if (method === "GET" && path === "/crm/v3/owners") {
    return { status: 200, body: { results: owners.map((owner) => ({ ...owner, archived: false })) } };
  }
  if (method === "POST" && (match = path.match(new RegExp(`^/crm/v3/objects/${types}/search$`)))) {
    return search(match[1], body);
  }
  if (method === "POST" && (match = path.match(new RegExp(`^/crm/v3/objects/${types}$`)))) {
    return create(match[1], body);
  }
  if (method === "PATCH" && (match = path.match(new RegExp(`^/crm/v3/objects/${types}/(\\d+)$`)))) {
    return update(match[1], match[2], body);
  }
  if (method === "GET" && (match = path.match(new RegExp(`^/crm/v3/objects/${types}/(\\d+)$`)))) {
    const record = store.objects[match[1]].find((candidate) => candidate.id === match[2]);
    return record ? { status: 200, body: view(record) } : error(404, "OBJECT_NOT_FOUND", "resource not found");
  }
  if (method === "PUT" && (match = path.match(/^\/crm\/v4\/objects\/contacts\/(\d+)\/associations\/default\/companies\/(\d+)$/))) {
    const link = { from: `contacts:${match[1]}`, to: `companies:${match[2]}` };
    if (!store.associations.some((existing) => existing.from === link.from && existing.to === link.to)) {
      store.associations.push(link);
      save();
    }
    return { status: 200, body: { status: "COMPLETE", results: [{ from: { id: match[1] }, to: { id: match[2] } }] } };
  }
  return error(404, "NOT_FOUND", `No route for ${method} ${path}`);
}

export function crmSnapshot() {
  const ownerName = (id) => {
    const owner = owners.find((candidate) => candidate.id === id);
    return owner ? `${owner.firstName} ${owner.lastName}` : "";
  };
  const companyOf = (contactId) => {
    const link = store.associations.find((association) => association.from === `contacts:${contactId}` && association.to.startsWith("companies:"));
    const company = link && store.objects.companies.find((record) => `companies:${record.id}` === link.to);
    return company?.properties.name ?? "";
  };
  return {
    contacts: store.objects.contacts.map((record) => ({ ...view(record), company: companyOf(record.id), owner: ownerName(record.properties.hubspot_owner_id) })),
    companies: store.objects.companies.map(view),
    deals: store.objects.deals.map((record) => ({ ...view(record), owner: ownerName(record.properties.hubspot_owner_id) })),
    tasks: store.objects.tasks.map((record) => ({ ...view(record), owner: ownerName(record.properties.hubspot_owner_id) })),
  };
}
