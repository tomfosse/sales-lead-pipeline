export function readField(prompt, label) {
  const match = prompt.match(new RegExp(`^${label}: (.*)$`, "m"));
  return match?.[1]?.trim() ?? "";
}

export function readMessage(prompt) {
  const start = prompt.indexOf("Message:\n");
  if (start === -1) {
    return "";
  }
  const rest = prompt.slice(start + "Message:\n".length);
  const end = rest.indexOf("\n\n");
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

export function readLead(prompt) {
  const contact = readField(prompt, "Lead");
  const [person, role] = contact.split(", ");
  const [jobTitle, company] = (role ?? "").split(" at ");
  return {
    name: person ?? "",
    firstName: (person ?? "").split(" ")[0],
    jobTitle: jobTitle?.trim() ?? "",
    company: company?.trim() ?? "",
    companyLine: readField(prompt, "Company"),
    language: readField(prompt, "Language") === "fr" ? "fr" : "en",
    owner: readField(prompt, "Sales rep"),
    summary: readField(prompt, "Need summary"),
    category: readField(prompt, "Need category"),
    message: readMessage(prompt),
  };
}
