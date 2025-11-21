import { config } from "./config.js";
import { AutomationUnavailableError } from "./errors.js";

export async function sendToAutomation(webhook: string, payload: unknown): Promise<Response> {
  try {
    return await fetch(`${config.automationWebhookUrl}/${webhook}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Import-Token": config.importWebhookToken },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new AutomationUnavailableError(webhook, error);
  }
}
