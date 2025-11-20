const freeMailDomains = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.fr",
  "hotmail.com",
  "hotmail.fr",
  "outlook.com",
  "outlook.fr",
  "live.fr",
  "icloud.com",
  "orange.fr",
  "wanadoo.fr",
  "free.fr",
  "laposte.net",
  "sfr.fr",
  "proton.me",
]);

export function normalizeEmail(email: string): string {
  const [local, domain] = email.trim().toLowerCase().split("@");
  const withoutTag = local.split("+")[0];
  return `${withoutTag}@${domain}`;
}

export function emailDomain(email: string): string {
  return normalizeEmail(email).split("@")[1];
}

export function isFreeMail(domain: string): boolean {
  return freeMailDomains.has(domain);
}

export function normalizeDomain(input: string): string | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }
  const withoutScheme = trimmed.replace(/^[a-z]+:\/\//, "");
  const host = withoutScheme.split(/[/?#]/)[0].replace(/^www\./, "").replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

export function companyDomainFor(email: string, website?: string | null): string | null {
  const fromWebsite = website ? normalizeDomain(website) : null;
  if (fromWebsite) {
    return fromWebsite;
  }
  const domain = emailDomain(email);
  return isFreeMail(domain) ? null : domain;
}

export function titleCaseName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/(^|[\s'-])(\p{L})/gu, (_match, separator: string, letter: string) => separator + letter.toUpperCase());
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) {
    return null;
  }
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) {
    return digits;
  }
  if (digits.startsWith("0033")) {
    return `+33${digits.slice(4)}`;
  }
  if (digits.length === 10 && digits.startsWith("0")) {
    return `+33${digits.slice(1)}`;
  }
  return digits || null;
}

export function companyNameFromDomain(domain: string): string {
  const label = domain.split(".")[0];
  return label
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
