#!/usr/bin/env bash
set -euo pipefail

: "${SOURCE_DATABASE_URL:?Set SOURCE_DATABASE_URL to the existing Smart Inventory PostgreSQL URL}"
: "${SUPABASE_DATABASE_URL:?Set SUPABASE_DATABASE_URL to the new Supabase PostgreSQL connection URL}"

for cmd in pg_dump pg_restore psql; do
  command -v "$cmd" >/dev/null 2>&1 || {
    echo "Missing required command: $cmd" >&2
    exit 1
  }
done

# Refuse to merge into a non-empty target. This prevents accidental duplicate
# inventory rows and makes the import safe to retry only after manual review.
TARGET_COUNTS="$(psql "$SUPABASE_DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "
  SELECT
    (SELECT count(*) FROM public.users) || ',' ||
    (SELECT count(*) FROM public.categories) || ',' ||
    (SELECT count(*) FROM public.items) || ',' ||
    (SELECT count(*) FROM public.transaction_logs) || ',' ||
    (SELECT count(*) FROM public.alert_logs) || ',' ||
    (SELECT count(*) FROM public.vehicles) || ',' ||
    (SELECT count(*) FROM public.deliveries);
")"

if [[ "$TARGET_COUNTS" != "0,0,0,0,0,0,0" ]]; then
  echo "Refusing import: target tables are not empty (users,categories,items,transactions,alerts,vehicles,deliveries = $TARGET_COUNTS)." >&2
  exit 1
fi

DUMP_FILE="$(mktemp "${TMPDIR:-/tmp}/smart-inventory-data.XXXXXX.dump")"
trap 'rm -f "$DUMP_FILE"' EXIT

echo "Exporting application data from the source database..."
pg_dump \
  --data-only \
  --no-owner \
  --no-acl \
  --format=custom \
  --table=public.users \
  --table=public.categories \
  --table=public.items \
  --table=public.transaction_logs \
  --table=public.alert_logs \
  --table=public.vehicles \
  --table=public.deliveries \
  --file="$DUMP_FILE" \
  "$SOURCE_DATABASE_URL"

echo "Importing rows into Supabase. Legacy refresh-token sessions are intentionally not copied."
pg_restore \
  --data-only \
  --no-owner \
  --no-acl \
  --exit-on-error \
  --dbname="$SUPABASE_DATABASE_URL" \
  "$DUMP_FILE"

echo "Import completed. Verify row counts and audit-chain integrity before switching traffic."
