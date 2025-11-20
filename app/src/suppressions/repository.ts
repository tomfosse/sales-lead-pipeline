import type { Queryable } from "../db.js";
import { emailDomain, normalizeEmail } from "../leads/normalize.js";

export interface SuppressionMatch {
  kind: "email" | "domain";
  reason: string;
}

export async function findSuppression(db: Queryable, email: string): Promise<SuppressionMatch | null> {
  const normalized = normalizeEmail(email);
  const { rows } = await db.query<SuppressionMatch>(
    `select kind, reason from suppression_list
      where (kind = 'email' and value = $1) or (kind = 'domain' and value = $2)
      order by kind = 'email' desc
      limit 1`,
    [normalized, emailDomain(normalized)],
  );
  return rows[0] ?? null;
}
