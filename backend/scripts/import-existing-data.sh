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

COUNTS_SQL="
  SELECT
    (SELECT count(*) FROM public.users) || ',' ||
    (SELECT count(*) FROM public.categories) || ',' ||
    (SELECT count(*) FROM public.items) || ',' ||
    (SELECT count(*) FROM public.transaction_logs) || ',' ||
    (SELECT count(*) FROM public.alert_logs) || ',' ||
    (SELECT count(*) FROM public.vehicles) || ',' ||
    (SELECT count(*) FROM public.deliveries);
"

# Refuse to merge into a non-empty target.
TARGET_BEFORE="$(psql "$SUPABASE_DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "$COUNTS_SQL")"
if [[ "$TARGET_BEFORE" != "0,0,0,0,0,0,0" ]]; then
  echo "Refusing import: destination application tables are not empty (users,categories,items,transactions,alerts,vehicles,deliveries = $TARGET_BEFORE)." >&2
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

# Set SERIAL sequences to the imported maximum IDs so future inserts cannot collide.
psql "$SUPABASE_DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
SELECT setval(pg_get_serial_sequence('public.users', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.users;
SELECT setval(pg_get_serial_sequence('public.categories', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.categories;
SELECT setval(pg_get_serial_sequence('public.items', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.items;
SELECT setval(pg_get_serial_sequence('public.transaction_logs', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.transaction_logs;
SELECT setval(pg_get_serial_sequence('public.alert_logs', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.alert_logs;
SELECT setval(pg_get_serial_sequence('public.vehicles', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.vehicles;
SELECT setval(pg_get_serial_sequence('public.deliveries', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.deliveries;
SQL

TARGET_AFTER="$(psql "$SUPABASE_DATABASE_URL" -v ON_ERROR_STOP=1 -Atqc "$COUNTS_SQL")"
echo "Imported counts (users,categories,items,transactions,alerts,vehicles,deliveries): $TARGET_AFTER"
echo "Now verify the audit hash chain and foreign keys before switching traffic."
