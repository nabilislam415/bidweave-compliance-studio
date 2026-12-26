#!/usr/bin/env bash
# Runs the applied migrations and the rolled-back workflow check in a throwaway local Postgres.
set -euo pipefail
cd "$(dirname "$0")/../.."
D=$(mktemp -d); chown nobody "$D" 2>/dev/null || true
U=(env); [ "$(id -u)" = 0 ] && U=(setpriv --reuid=65534 --regid=65534 --clear-groups env HOME="$D")
"${U[@]}" initdb -D "$D/db" -U postgres -A trust >/dev/null
"${U[@]}" pg_ctl -D "$D/db" -o "-k $D -p 5432 -c listen_addresses=''" -l "$D/log" -w start >/dev/null
trap '"${U[@]}" pg_ctl -D "$D/db" -m immediate stop >/dev/null; rm -rf "$D"' EXIT
export PGHOST="$D" PGUSER=postgres PGDATABASE=postgres; unset PGPASSWORD PGPORT PGSSLMODE || true
psql -qv ON_ERROR_STOP=1 <<'S'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims',true)::json->>'sub','')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text, name text); CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql AS $$ SELECT string_to_array(name,'/') $$;
S
for f in drizzle/migrations/*.sql; do psql -qv ON_ERROR_STOP=1 -f "$f"; done
psql -q -f db/tests/workflow.sql 2>&1 | sed '/^CONTEXT/,$d'
