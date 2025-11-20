import { z } from "zod";

const optionalText = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .nullable()
  .transform((value) => (value ? value : null));

export const intakeSchema = z.object({
  source: z.enum(["website_form", "csv_import"]),
  sourceId: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  jobTitle: optionalText,
  phone: optionalText,
  companyName: optionalText,
  website: optionalText,
  country: optionalText,
  message: optionalText,
  consentBasis: z.enum(["form_consent", "trade_show_badge_scan", "partner_referral", "inbound_request"]),
  language: z.enum(["en", "fr"]).default("en"),
  receivedAt: z.iso.datetime({ offset: true }),
  correlationId: z.string().min(8).max(64),
});

export type IntakePayload = z.infer<typeof intakeSchema>;

const attribute = z.object({
  value: z.union([z.string(), z.number()]).nullable(),
  source: z.string().min(1),
  retrievedAt: z.iso.datetime({ offset: true }),
});

export const enrichmentSchema = z.object({
  status: z.enum(["enriched", "not_found", "partial"]),
  name: z.string().trim().min(1).max(200).optional(),
  attributes: z.object({
    sector: attribute.optional(),
    employees: attribute.optional(),
    city: attribute.optional(),
    region: attribute.optional(),
    country: attribute.optional(),
  }),
  correlationId: z.string().min(8).max(64),
});

export const enrichmentFailureSchema = z.object({
  reason: z.string().min(1).max(300),
  retryable: z.boolean(),
  correlationId: z.string().min(8).max(64),
});

export const qualificationSchema = z.object({
  summary: z.string().min(1).max(600),
  category: z.enum(["core_need", "adjacent_need", "no_clear_need", "not_a_buyer"]),
  timeline: z.enum(["within_3_months", "within_12_months", "unknown"]),
  currentTool: z.enum(["spreadsheets", "legacy_software", "none", "unknown"]),
  correlationId: z.string().min(8).max(64),
});

export const scoreSchema = z.object({
  rulesVersion: z.string().min(1),
  score: z.number().int().min(0).max(100),
  tier: z.enum(["hot", "warm", "cold", "disqualified"]),
  ownerEmail: z.email().nullable(),
  details: z
    .array(
      z.object({
        criterion: z.string().min(1),
        points: z.number().int().min(0),
        maxPoints: z.number().int().min(0),
        reason: z.string().min(1),
      }),
    )
    .min(1),
  correlationId: z.string().min(8).max(64),
});

export const crmSchema = z.object({
  companyId: z.string().nullable(),
  contactId: z.string().min(1),
  dealId: z.string().nullable(),
  correlationId: z.string().min(8).max(64),
});

export const draftSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(5000),
  ownerEmail: z.email(),
  model: z.string().min(1).max(100),
  correlationId: z.string().min(8).max(64),
});

export const followUpTaskSchema = z.object({
  taskId: z.string().min(1).max(64),
  dueAt: z.iso.datetime(),
  correlationId: z.string().min(8).max(64),
});

export const eventSchema = z.object({
  leadId: z.coerce.number().int().positive().nullable().optional(),
  correlationId: z.string().max(64).nullable().optional(),
  workflow: z.string().min(1).max(80),
  step: z.string().min(1).max(120),
  outcome: z.enum(["ok", "skipped", "retry", "failed"]),
  detail: z.string().max(500).nullable().optional(),
  durationMs: z.number().int().min(0).nullable().optional(),
});
