function readEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: readEnv("DATABASE_URL"),
  automationWebhookUrl: readEnv("AUTOMATION_WEBHOOK_URL").replace(/\/$/, ""),
  importToken: readEnv("IMPORT_TOKEN"),
  importWebhookToken: readEnv("IMPORT_WEBHOOK_TOKEN"),
  enrichmentCacheDays: Number(process.env.ENRICHMENT_CACHE_DAYS ?? 30),
};
