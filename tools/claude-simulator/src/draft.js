import { readLead } from "./lead.js";

function topicOf(message, language) {
  const french = language === "fr";
  if (/\b(warehouses|entrepôts|sites|cross-docking)\b/i.test(message)) {
    return french
      ? { about: "du suivi du stock en temps réel sur vos différents sites", title: "Stock en temps réel sur vos sites" }
      : { about: "real-time stock across your sites", title: "Real-time stock across your sites" };
  }
  if (/\b(ruptures?|stock-outs?)\b/i.test(message)) {
    return french
      ? { about: "des ruptures de stock que vous rencontrez", title: "Vos ruptures de stock" }
      : { about: "the stock-outs you are dealing with", title: "Your stock-outs" };
  }
  if (/\b(raw materials|matières premières|finished goods)\b/i.test(message)) {
    return french
      ? { about: "du suivi des matières premières et des produits finis", title: "Matières premières et produits finis" }
      : { about: "tracking raw materials and finished goods", title: "Raw materials and finished goods" };
  }
  if (/\b(pricing|tarifs?|prix)\b/i.test(message)) {
    return french ? { about: "de nos tarifs", title: "Nos tarifs" } : { about: "our pricing", title: "Pricing" };
  }
  return french
    ? { about: "de la gestion de votre stock", title: "La gestion de votre stock" }
    : { about: "how you manage your stock", title: "Managing your stock" };
}

export function writeDraft(prompt) {
  const lead = readLead(prompt);
  const owner = lead.owner || "Hélène Garnier";
  const topic = topicOf(lead.message, lead.language);
  const company = lead.company || (lead.language === "fr" ? "votre entreprise" : "your company");
  const hot = /\bhot\b/i.test(prompt.match(/^Tier: (.*)$/m)?.[1] ?? "");

  if (lead.language === "fr") {
    const next = hot
      ? "Seriez-vous disponible pour un échange de 30 minutes cette semaine ou la suivante\u00a0? Je vous montrerai Kestrel Stock sur un cas proche du vôtre."
      : "Si cela vous est utile, je peux vous envoyer un court cas client et convenir d'un échange quand le sujet sera d'actualité chez vous.";
    return {
      subject: `${company} · ${topic.title}`,
      body: `Bonjour ${lead.firstName},\n\nMerci pour votre message au sujet ${topic.about}. Plusieurs équipes comme la vôtre sont passées d'un suivi manuel à Kestrel Stock pour voir leur stock à jour, entrepôt par entrepôt, et anticiper les réapprovisionnements.\n\n${next}\n\nBien à vous,\n${owner}\nKestrel Stock`,
    };
  }
  const next = hot
    ? "Would you have 30 minutes this week or next? I will walk you through Kestrel Stock on a setup close to yours."
    : "If useful, I can send you a short customer story and we can talk when the topic is on your agenda.";
  return {
    subject: `${company} · ${topic.title}`,
    body: `Hi ${lead.firstName},\n\nThanks for reaching out about ${topic.about}. Teams like yours moved to Kestrel Stock to see up-to-date stock in every warehouse and plan replenishment before they run out.\n\n${next}\n\nBest regards,\n${owner}\nKestrel Stock`,
  };
}
