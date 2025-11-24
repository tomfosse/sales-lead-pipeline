export const scoringRules = {
  version: "2025-11-v2",
  weights: { sectorFit: 30, companySize: 20, expressedNeed: 30, maturity: 20 },
  sectors: {
    target: ["e-commerce", "wholesale", "logistics", "manufacturing", "retail"],
    adjacent: ["food and beverage", "pharmaceutical distribution", "automotive parts", "construction supplies"],
    adjacentPoints: 15,
  },
  companySize: [
    { min: 20, max: 250, points: 20, label: "20 to 250 employees, our sweet spot" },
    { min: 251, max: 1000, points: 12, label: "251 to 1,000 employees, longer sales cycle" },
    { min: 10, max: 19, points: 8, label: "10 to 19 employees, often too early" },
    { min: 0, max: 9, points: 0, label: "under 10 employees, outside our market" },
    { min: 1001, max: null, points: 0, label: "over 1,000 employees, enterprise WMS territory" },
  ],
  expressedNeed: {
    core_need: 20,
    adjacent_need: 10,
    no_clear_need: 0,
    not_a_buyer: 0,
    timelineBonus: { within_3_months: 10, within_12_months: 5, unknown: 0 },
  },
  maturity: {
    decisionRolePoints: 10,
    decisionRoleKeywords: ["ceo", "coo", "cfo", "founder", "co-founder", "fondateur", "fondatrice", "owner", "director", "head of", "vp", "directeur", "directrice", "gérant", "gérante", "responsable", "président", "présidente"],
    currentTool: { spreadsheets: 10, legacy_software: 10, none: 4, unknown: 0 },
  },
  tiers: { hot: 70, warm: 45 },
  territories: [
    { name: "Enterprise", ownerEmail: "sarah.benali@kestrel-stock.example", ownerName: "Sarah Benali", minEmployees: 251, regions: [] },
    {
      name: "North",
      ownerEmail: "camille.laurent@kestrel-stock.example",
      ownerName: "Camille Laurent",
      minEmployees: 0,
      regions: ["Île-de-France", "Hauts-de-France", "Normandie", "Grand Est", "Bretagne", "Pays de la Loire", "Centre-Val de Loire", "Bourgogne-Franche-Comté"],
    },
    {
      name: "South",
      ownerEmail: "julien.moreau@kestrel-stock.example",
      ownerName: "Julien Moreau",
      minEmployees: 0,
      regions: ["Auvergne-Rhône-Alpes", "Provence-Alpes-Côte d'Azur", "Occitanie", "Nouvelle-Aquitaine", "Corse"],
    },
  ],
  fallbackOwner: { ownerEmail: "helene.garnier@kestrel-stock.example", ownerName: "Hélène Garnier" },
};

export type ScoringRules = typeof scoringRules;
