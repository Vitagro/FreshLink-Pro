#!/bin/sh
set -eu
# One session, one global migration lock; each file and its checksum commit atomically.
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT HUP INT TERM
printf '%s\n' '\set ON_ERROR_STOP on' "SELECT pg_advisory_lock(90872461023);" "CREATE TABLE IF NOT EXISTS public.vita_schema_migration(version text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT clock_timestamp());" > "$tmp"
for f in /work/db/migrations/[0-9][0-9][0-9]_*.sql; do
  name="$(basename "$f")"
  checksum="$(sha256sum "$f" | cut -d ' ' -f1)"
  cat >> "$tmp" <<EOF
SELECT EXISTS(SELECT FROM public.vita_schema_migration WHERE version='$name' AND sha256<>'$checksum') AS conflict \\gset
\\if :conflict
  \\echo Migration checksum mismatch: $name
  SELECT 1/0;
\\endif
SELECT EXISTS(SELECT FROM public.vita_schema_migration WHERE version='$name') AS applied \\gset
\\if :applied
  \\echo Already applied: $name
\\else
  BEGIN;
  \\i $f
  INSERT INTO public.vita_schema_migration(version,sha256) VALUES('$name','$checksum');
  COMMIT;
\\endif
EOF
done
printf '%s\n' "SELECT pg_advisory_unlock(90872461023);" >> "$tmp"
psql -X -f "$tmp"
