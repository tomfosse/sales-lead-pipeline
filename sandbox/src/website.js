import { createHmac, randomUUID } from "node:crypto";

const formWebhookUrl = process.env.FORM_WEBHOOK_URL ?? "http://n8n:5678/webhook/lead-form";
const signingSecret = process.env.FORM_SIGNING_SECRET ?? "";

export const personas = [
  {
    key: "ops-director-ecommerce",
    label: "Head of operations, online homeware store",
    expected: "Hot lead: target sector, right size, urgent need. Deal, draft and task for Camille (North).",
    form: {
      firstName: "claire",
      lastName: "FONTAINE",
      email: "claire.fontaine@maison-durand.fr",
      jobTitle: "Directrice des opérations",
      phone: "06 12 48 30 77",
      company: "Maison Durand",
      website: "https://www.maison-durand.fr",
      message:
        "Bonjour, nous expédions environ 600 commandes par jour depuis deux entrepôts et le stock est suivi sur Excel. Nous avons des ruptures chaque semaine. Nous voulons un nouvel outil en place avant les soldes de janvier.",
      language: "fr",
    },
  },
  {
    key: "coo-logistics",
    label: "COO of a 310-person carrier in Normandy",
    expected: "Hot lead routed to the Enterprise territory (Sarah) because of its size.",
    form: {
      firstName: "Nadia",
      lastName: "Haddad",
      email: "nadia.haddad@transports-giraud.fr",
      jobTitle: "COO",
      phone: "+33 2 35 71 40 12",
      company: "Transports Giraud",
      website: "transports-giraud.fr",
      message:
        "We run three cross-docking warehouses and our current WMS is end of life. We need to pick a replacement this quarter and would like a demo with real-time stock across sites.",
      language: "en",
    },
  },
  {
    key: "supply-chain-manager",
    label: "Supply chain manager, furniture maker",
    expected: "Warm lead: good fit, need planned for next year. Contact and draft, no deal yet.",
    form: {
      firstName: "Thomas",
      lastName: "Lefèvre",
      email: "t.lefevre@atelier-lumen.fr",
      jobTitle: "Supply chain manager",
      phone: "",
      company: "Atelier Lumen",
      website: "",
      message: "Could you send me your pricing? We are reviewing our software budget for next year.",
      language: "en",
    },
  },
  {
    key: "law-firm",
    label: "Associate at a law firm",
    expected: "Cold lead: off-target sector, no stock to manage. Score explained, kept out of the priority queue.",
    form: {
      firstName: "Julie",
      lastName: "Marchand",
      email: "julie.marchand@cabinet-roux-avocats.fr",
      jobTitle: "Associate",
      phone: "",
      company: "Cabinet Roux Avocats",
      website: "",
      message: "Do you also handle document archiving for law firms? Just curious about pricing.",
      language: "en",
    },
  },
  {
    key: "job-seeker",
    label: "Job seeker with a personal email",
    expected: "Disqualified: not a buyer. Nothing is pushed to the CRM.",
    form: {
      firstName: "Kevin",
      lastName: "Dubois",
      email: "kevin.dubois84@gmail.com",
      jobTitle: "",
      phone: "",
      company: "",
      website: "",
      message: "Bonjour, je souhaiterais postuler pour un poste de commercial chez Kestrel. Je vous joins mon CV.",
      language: "fr",
    },
  },
  {
    key: "unknown-company",
    label: "Founder of a company the provider does not know",
    expected: "Enrichment finds nothing: sector and size stay unknown and score 0, never guessed.",
    form: {
      firstName: "Inès",
      lastName: "Roche",
      email: "ines@fermes-bio-vercors.fr",
      jobTitle: "Fondatrice",
      phone: "",
      company: "Fermes Bio du Vercors",
      website: "fermes-bio-vercors.fr",
      message: "Nous vendons des paniers de légumes en ligne et le stock devient ingérable. Pouvez-vous me rappeler ?",
      language: "fr",
    },
  },
  {
    key: "opted-out",
    label: "Contact who asked not to be contacted",
    expected: "Blocked at intake by the suppression list: nothing stored, no draft, no task.",
    form: {
      firstName: "Marc",
      lastName: "Vidal",
      email: "marc.vidal@atelier-vidal.fr",
      jobTitle: "Gérant",
      phone: "",
      company: "Atelier Vidal",
      website: "",
      message: "Please send me your brochure.",
      language: "en",
    },
  },
  {
    key: "same-lead-again",
    label: "The homeware lead writes again with a +tag email",
    expected: "Recognised as the same contact: merged, no second lead, no second deal.",
    form: {
      firstName: "Claire",
      lastName: "Fontaine",
      email: "Claire.Fontaine+demo@maison-durand.fr",
      jobTitle: "Directrice des opérations",
      phone: "",
      company: "Maison Durand",
      website: "maison-durand.fr",
      message: "Je me permets de relancer ma demande de démonstration.",
      language: "fr",
    },
  },
];

export function sign(body, timestamp) {
  return createHmac("sha256", signingSecret).update(`${timestamp}.${body}`).digest("hex");
}

export async function submitForm(form, options = {}) {
  const payload = {
    submissionId: options.submissionId ?? randomUUID(),
    submittedAt: new Date().toISOString(),
    page: options.page ?? "/demo-request",
    consent: true,
    ...form,
  };
  const body = JSON.stringify(payload);
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const signature = options.signature ?? sign(body, timestamp);
  const response = await fetch(formWebhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Kestrel-Signature": `t=${timestamp},v1=${signature}` },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    result = { message: text };
  }
  return { status: response.status, body: { submissionId: payload.submissionId, ...result } };
}
