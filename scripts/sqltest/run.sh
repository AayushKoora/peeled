#!/usr/bin/env bash
# Runs sql/*.sql against a throwaway local Postgres that mimics Supabase, then the tests.
# Usage: PGHOST=<socket dir> PGPORT=<port> scripts/sqltest/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
export PGUSER=${PGUSER:-postgres}
# Run under both Supabase grant defaults: old (auto-grant new tables) and new (grant nothing).
for old in true false; do
  DB=peeled_sqltest_$$_$old
  echo "== old_default=$old"
  psql -q -d postgres -c "create database $DB"
  trap "psql -q -d postgres -c 'drop database if exists $DB' >/dev/null" EXIT
  P="psql -q -v ON_ERROR_STOP=1 -v old_default=$old -d $DB"
  $P -f scripts/sqltest/supabase_stub.sql
  for f in sql/[0-9]*.sql; do echo "applying $f"; $P -f "$f"; done
  $P -f scripts/sqltest/tests.sql
  psql -q -d postgres -c "drop database $DB"
done
