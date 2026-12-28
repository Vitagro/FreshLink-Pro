#!/bin/sh
set -eu
# Use only a fresh, local vita-industrial database, never FreshLink/Supabase.
case "${VITA_RUNTIME_PASSWORD:-}" in ''|*[!a-fA-F0-9]*) echo 'VITA_RUNTIME_PASSWORD must be hexadecimal' >&2;exit 1;; esac
test "${#VITA_RUNTIME_PASSWORD}" -ge 32
psql -X -v ON_ERROR_STOP=1 -v secret="$VITA_RUNTIME_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L',r,:'secret') FROM unnest(ARRAY['vita_demo_wms','vita_demo_wes','vita_demo_wcs','vita_demo_relay']) r WHERE NOT EXISTS(SELECT FROM pg_roles WHERE rolname=r) \gexec
GRANT vita_api TO vita_demo_wms,vita_demo_wes,vita_demo_wcs,vita_demo_relay;
SQL
n="$(psql -X -Atc 'SELECT count(*) FROM vita.tenant')"
if [ "$n" = "0" ]; then psql -X -v ON_ERROR_STOP=1 -f /work/db/scripts/demo_seed.sql
else
 n="$(psql -X -Atc "SELECT count(*) FROM vita.tenant WHERE code IN ('VITA-DEMO-DRY','VITA-DEMO-FRESH')")"
 test "$n" = "2" || { echo 'Refusing non-demo database' >&2;exit 1; }
fi
psql -X -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO vita.membership(login,tenant_id,site_id,role)
 SELECT r::name,t.tenant_id,s.site_id,b::vita.business_role FROM vita.tenant t JOIN vita.site s USING(tenant_id)
 CROSS JOIN (VALUES('vita_demo_wms','wms'),('vita_demo_wes','wes'),('vita_demo_wcs','wcs'),('vita_demo_relay','integration')) a(r,b)
 WHERE t.code IN ('VITA-DEMO-DRY','VITA-DEMO-FRESH') ON CONFLICT DO NOTHING;
SQL
