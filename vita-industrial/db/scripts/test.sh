#!/bin/sh
set -eu
# Never run destructive tests against the operational database.
name="vita_test_$(date +%s)_$$"
createdb "$name"
trap 'dropdb --if-exists "$name"' EXIT HUP INT TERM
export PGDATABASE="$name"
/bin/sh /work/db/scripts/migrate.sh
/bin/sh /work/db/scripts/migrate.sh
psql -X -v ON_ERROR_STOP=1 -f /work/db/tests/invariants.sql
/bin/sh /work/db/tests/concurrency.sh
psql -X -v ON_ERROR_STOP=1 -f /work/db/tests/execution.sql
