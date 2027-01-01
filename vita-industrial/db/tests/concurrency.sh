#!/bin/sh
set -eu
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
t=00000000-0000-0000-0000-000000000001
s=00000000-0000-0000-0000-000000000011
for side in A B; do
 cat > "$tmp/$side.sql" <<EOF
\\set ON_ERROR_STOP on
SET SESSION AUTHORIZATION vita_stage12_test_actor;
BEGIN;
SELECT vita.allocate_stock('$t','$s','race-$side',gen_random_uuid(),
 (SELECT l.line_id FROM vita.order_line l JOIN vita.warehouse_order o USING(tenant_id,site_id,order_id) WHERE o.external_ref='RACE-$side'),4,'fefo');
SELECT pg_sleep(0.5);
COMMIT;
EOF
done
psql -X -f "$tmp/A.sql" > "$tmp/A.log" 2>&1 & a=$!
psql -X -f "$tmp/B.sql" > "$tmp/B.log" 2>&1 & b=$!
a_status=0; b_status=0
wait "$a" || a_status=$?
wait "$b" || b_status=$?
if [ "$a_status" -eq 0 ] && [ "$b_status" -ne 0 ]; then grep -q 'INSUFFICIENT_STOCK' "$tmp/B.log"; elif [ "$b_status" -eq 0 ] && [ "$a_status" -ne 0 ]; then grep -q 'INSUFFICIENT_STOCK' "$tmp/A.log"; else cat "$tmp/A.log" "$tmp/B.log"; exit 1; fi
count="$(psql -X -Atc "SELECT sum(reserved) FROM vita.stock_balance WHERE tenant_id='$t' AND site_id='$s'")"
test "$count" = 4
echo 'PASS double concurrent allocation: exactly one commits; no oversell.'
