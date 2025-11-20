import type { Queryable } from "./db.js";

export type EventOutcome = "ok" | "skipped" | "retry" | "failed";

export interface ExecutionEvent {
  leadId?: number | null;
  correlationId?: string | null;
  workflow: string;
  step: string;
  outcome: EventOutcome;
  detail?: string | null;
  durationMs?: number | null;
}

export async function recordEvent(db: Queryable, event: ExecutionEvent): Promise<void> {
  await db.query(
    `insert into execution_events (lead_id, correlation_id, workflow, step, outcome, detail, duration_ms)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      event.leadId ?? null,
      event.correlationId ?? null,
      event.workflow,
      event.step,
      event.outcome,
      event.detail ?? null,
      event.durationMs ?? null,
    ],
  );
}
