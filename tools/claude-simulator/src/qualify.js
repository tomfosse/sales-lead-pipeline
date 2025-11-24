import { readLead } from "./lead.js";

const notABuyer = /\b(postuler|candidature|mon cv|my cv|resume|job|stage|internship|alternance|recrutez|hiring)\b|\b(seo|backlinks?|référencement|our agency|notre agence|we offer|nous proposons|partenariat)\b/i;
const coreNeed = /\b(stocks?|inventory|inventaire|warehouses?|entrepôts?|picking|préparation de commandes|wms|ruptures?|stock-outs?|replenish\w*|réappro\w*|orders? a day|commandes par jour|raw materials|matières premières|finished goods|cross-docking)\b/i;
const adjacentNeed = /\b(reporting|dashboards?|tableaux de bord|integrations?|intégrations?|erp|api|shopify|prestashop|traçabilité|traceability)\b/i;

const soonTimeline = /\b(this quarter|ce trimestre|this month|ce mois|asap|as soon as possible|dès que possible|urgent|urgence|avant les soldes|before (the )?(january|christmas|peak|sales)|en janvier|in january|within (3|three) months|d'ici (3|trois) mois|immediately|immédiatement)\b/i;
const laterTimeline = /\b(next year|l'année prochaine|l'an prochain|next quarter|prochain trimestre|in 2026|en 2026|within (a|one) year|dans l'année|later this year|plus tard)\b/i;

const spreadsheets = /\b(excel|spreadsheets?|tableurs?|google sheets|fichiers? partagés?)\b/i;
const legacy = /\b(erp|wms|legacy|end of life|old (software|system|module)|ancien (logiciel|outil|module)|logiciel actuel)\b/i;
const noTool = /\b(no tool|aucun outil|on paper|sur papier|à la main|by hand)\b/i;

function categorize(message) {
  if (notABuyer.test(message)) {
    return "not_a_buyer";
  }
  if (coreNeed.test(message)) {
    return "core_need";
  }
  if (adjacentNeed.test(message)) {
    return "adjacent_need";
  }
  return "no_clear_need";
}

function timelineOf(message) {
  if (soonTimeline.test(message)) {
    return "within_3_months";
  }
  if (laterTimeline.test(message)) {
    return "within_12_months";
  }
  return "unknown";
}

function currentToolOf(message) {
  if (spreadsheets.test(message)) {
    return "spreadsheets";
  }
  if (legacy.test(message)) {
    return "legacy_software";
  }
  if (noTool.test(message)) {
    return "none";
  }
  return "unknown";
}

function summarize(lead, category, timeline, currentTool) {
  const who = lead.company || "A contact without a company";
  if (category === "not_a_buyer") {
    return `${lead.name} is not a buyer: the message is a job application or a vendor pitch, not a software need.`;
  }
  const needs = [];
  if (/\b(warehouses|entrepôts|sites|cross-docking)\b/i.test(lead.message)) {
    needs.push("real-time stock across several sites");
  }
  if (/\b(ruptures?|stock-outs?)\b/i.test(lead.message)) {
    needs.push("fewer stock-outs");
  }
  if (/\b(raw materials|matières premières|finished goods)\b/i.test(lead.message)) {
    needs.push("tracking raw materials and finished goods");
  }
  if (/\b(paniers|baskets|online|en ligne)\b/i.test(lead.message) && !needs.length) {
    needs.push("stock control for online sales");
  }
  if (category === "adjacent_need") {
    needs.push("reporting or integrations around their current tools");
  }
  if (category === "no_clear_need" && !needs.length) {
    needs.push("general information, no stock or warehouse problem described");
  }
  const tool = {
    spreadsheets: "today on spreadsheets",
    legacy_software: "replacing an ageing ERP or WMS module",
    none: "no tool in place",
    unknown: "current tool not mentioned",
  }[currentTool];
  const when = {
    within_3_months: "wants a solution within three months",
    within_12_months: "looking at next year",
    unknown: "no timeline given",
  }[timeline];
  return `${who} wants ${needs.join(" and ") || "a stock management tool"}; ${tool}, ${when}.`;
}

export function qualifyLead(prompt) {
  const lead = readLead(prompt);
  const category = categorize(lead.message);
  const timeline = category === "not_a_buyer" ? "unknown" : timelineOf(lead.message);
  const currentTool = category === "not_a_buyer" ? "unknown" : currentToolOf(lead.message);
  return {
    summary: summarize(lead, category, timeline, currentTool),
    category,
    timeline,
    currentTool,
    language: lead.language,
  };
}
