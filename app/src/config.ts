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
  leadRetentionDays: Number(process.env.LEAD_RETENTION_DAYS ?? 365),
  demo: {
    sandboxUrl: process.env.DEMO_SANDBOX_URL?.replace(/\/$/, "") ?? null,
    crmUrl: process.env.DEMO_CRM_URL ?? null,
    mailboxUrl: process.env.DEMO_MAILBOX_URL ?? null,
    workflowsUrl: process.env.DEMO_WORKFLOWS_URL ?? null,
    websiteUrl: process.env.DEMO_WEBSITE_URL ?? null,
  },
};
