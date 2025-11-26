#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

setting() {
  grep -E "^$1=" .env | tail -n 1 | cut -d= -f2-
}

compose="docker compose -f docker-compose.yml -f docker-compose.demo.yml"
app="http://127.0.0.1:$(setting APP_PORT)"
n8n="http://127.0.0.1:$(setting N8N_PORT)"
owner_email=$(setting N8N_OWNER_EMAIL)
owner_password=$(setting N8N_OWNER_PASSWORD)
import_webhook_token=$(setting IMPORT_WEBHOOK_TOKEN)

wait_for() {
  attempts=0
  until curl -sf "$1" > /dev/null; do
    attempts=$((attempts + 1))
    if [ "$attempts" -gt 60 ]; then
      echo "Timed out waiting for $1" >&2
      exit 1
    fi
    sleep 3
  done
}

$compose down -v
$compose up -d --build

wait_for "$app/health"
wait_for "$n8n/rest/settings"
sleep 10

owner_ready=0
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl -sf -X POST "$n8n/rest/owner/setup" -H "Content-Type: application/json" \
    -d "{\"email\":\"$owner_email\",\"firstName\":\"Demo\",\"lastName\":\"Owner\",\"password\":\"$owner_password\"}" > /dev/null; then
    owner_ready=1
    break
  fi
  sleep 5
done
if [ "$owner_ready" -ne 1 ]; then
  echo "Could not create the n8n owner account" >&2
  exit 1
fi

for persona in ops-director-ecommerce coo-logistics supply-chain-manager law-firm job-seeker unknown-company opted-out; do
  curl -sf -X POST "$app/api/demo/personas/$persona" > /dev/null
  sleep 8
done

curl -sf -X POST "$app/api/demo/import" > /dev/null
sleep 30
curl -sf -X POST "$app/api/demo/personas/same-lead-again" > /dev/null
sleep 5

curl -sf -X POST "$n8n/webhook/lead-report" -H "X-Import-Token: $import_webhook_token" \
  -H "Content-Type: application/json" -d '{}' > /dev/null

echo "Demo reset at $(date)"
