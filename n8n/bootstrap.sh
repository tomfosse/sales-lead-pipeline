#!/bin/sh
set -e

if [ -n "$ANTHROPIC_API_KEY" ]; then
  claude_url="https://api.anthropic.com"
  claude_key="$ANTHROPIC_API_KEY"
  echo "Using the Anthropic API"
else
  claude_url="$CLAUDE_SIMULATOR_URL"
  claude_key="demo-mode"
  echo "ANTHROPIC_API_KEY is empty: using the Claude simulator at $claude_url"
fi

secrets=$(mktemp)
cat > "$secrets" <<JSON
[
  {
    "id": "anthropicClaude01",
    "name": "Anthropic (Claude)",
    "type": "anthropicApi",
    "data": { "apiKey": "$claude_key", "url": "$claude_url" }
  },
  {
    "id": "hubspotPrivateApp",
    "name": "HubSpot private app (sandbox)",
    "type": "httpHeaderAuth",
    "data": { "name": "Authorization", "value": "Bearer $HUBSPOT_ACCESS_TOKEN" }
  },
  {
    "id": "firmoEnrichmentKey",
    "name": "Firmo enrichment API key",
    "type": "httpHeaderAuth",
    "data": { "name": "Authorization", "value": "Bearer $ENRICHMENT_API_KEY" }
  },
  {
    "id": "leadImportToken01",
    "name": "Lead import token",
    "type": "httpHeaderAuth",
    "data": { "name": "X-Import-Token", "value": "$IMPORT_WEBHOOK_TOKEN" }
  }
]
JSON

n8n import:credentials --input=/bootstrap/credentials/local-mail.json
n8n import:credentials --input="$secrets"
rm -f "$secrets"
unset ANTHROPIC_API_KEY claude_key HUBSPOT_ACCESS_TOKEN ENRICHMENT_API_KEY IMPORT_WEBHOOK_TOKEN

n8n import:workflow --separate --input=/bootstrap/workflows

for workflow in leadIntake000001 leadRetry0000006 leadReport000007; do
  n8n update:workflow --id="$workflow" --active=true
done

exec n8n start
