#!/usr/bin/env bash
# Build or load the CI database snapshot.
#
#   db-snapshot.sh dump <prod-db-url> <out-dir>   (nightly, main only)
#   db-snapshot.sh load <local-db-url> <in-dir>   (Critical paths, e2e-pr.yml)
#
# The snapshot is the production SCHEMA plus a DATA SUBSET read as the `anon`
# role, so RLS decides what is copied: it holds only rows an anonymous visitor
# can already read on queer.guide, plus four static review configuration tables.
# No auth, profiles, staging, logs, private queue records or vault.
# Tables up to FULL_MAX_BYTES are copied whole; larger ones are capped at
# ROW_CAP rows. Loading runs with session_replication_role=replica so foreign
# keys and triggers (search sync, pg_net posts) do not fire.
set -euo pipefail

FULL_MAX_BYTES=${FULL_MAX_BYTES:-20000000}
ROW_CAP=${ROW_CAP:-3000}
# Preserve main's complete public glossary export. Other large tables remain capped.
FULL_TABLES=${FULL_TABLES:-unified_tags}
# Fixed static registries only; no private queue records or user data.
CONFIG_TABLES=admin_review_sources,admin_review_finding_codes,triage_sources,review_field_registry

cmd=$1 db=$2 dir=$3
# SUPABASE_DB_URL is written for node-postgres; libpq and the CLI reject no-verify.
db=${db//sslmode=no-verify/sslmode=require}
psqlq() { psql "$db" -X -v ON_ERROR_STOP=1 "$@"; }

case "$cmd" in
dump)
  mkdir -p "$dir/data"
  "$(dirname "$0")/supabase-retry.sh" db dump --db-url "$db" --role-only -f "$dir/roles.sql"
  "$(dirname "$0")/supabase-retry.sh" db dump --db-url "$db" -f "$dir/schema.sql"
  psqlq -At -c "select version from supabase_migrations.schema_migrations order by 1" > "$dir/versions.txt"

  # Bound the export while prioritizing actual browser route fixtures and
  # their parent cities. Public data is read as anon; the fixed static registries
  # are exported separately, matching main.
  FULL_MAX_BYTES="$FULL_MAX_BYTES" ROW_CAP="$ROW_CAP" FULL_TABLES="$FULL_TABLES" \
    node "$(dirname "$0")/snapshot-fixtures.mjs" manifest > "$dir/manifest-query.sql"
  psqlq -At -F'|' -f "$dir/manifest-query.sql" > "$dir/manifest.txt"
  rm "$dir/manifest-query.sql"

  {
    # These definitions are code/configuration, as in main's exporter.
    while IFS='|' read -r t cols _; do
      case ",$CONFIG_TABLES," in *",$t,"*) echo "\\copy (select $cols from public.\"$t\") to '$dir/data/$t.csv' csv" ;; esac
    done < "$dir/manifest.txt"
    echo "set role anon;"
    # Match an anonymous PostgREST request: auth.role() reads JWT claims,
    # not the SQL role. No subject or authenticated/service claim is set.
    echo "set request.jwt.claims = '{\"role\":\"anon\"}';"
    while IFS='|' read -r t cols lim; do
      case ",$CONFIG_TABLES," in *",$t,"*) continue ;; esac
      echo "\\copy (select $cols from public.\"$t\"$lim) to '$dir/data/$t.csv' csv"
    done < "$dir/manifest.txt"
  } > "$dir/copy-out.sql"
  # A table anon cannot actually read (column grants, RLS errors) is skipped, not fatal.
  psql "$db" -X -q -f "$dir/copy-out.sql" 2>&1 | grep -i error || true
  rm "$dir/copy-out.sql"
  du -sh "$dir"
  ;;

load)
  # The restore path mutates a disposable database, never the source project.
  # Reject remote URLs (including libpq host/service overrides) before any write.
  node --input-type=module -e '
    let url;
    try { url = new URL(process.argv[1]); }
    catch { throw new Error("CI snapshot restore requires a valid loopback database URL"); }
    if (!(["postgres:", "postgresql:"].includes(url.protocol) &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
          [...url.searchParams.keys()].every(key => key === "sslmode"))) {
      throw new Error("CI snapshot restore requires a loopback database URL");
    }
  ' -- "$db"
  # The steps below tolerate SQL errors, so a crashed server used to surface only
  # as "in recovery mode" one step later. Name the step and show the server log.
  step='roles and schema'
  on_load_exit() {
    local code=$?
    [ "$code" = 0 ] && return
    echo "::error::Snapshot load failed during or just after: $step"
    free -m || true
    df -h / || true
    sudo dmesg 2>/dev/null | grep -iE 'out of memory|oom-kill|segfault' | tail -5 || true
    local container
    container=$(docker ps -a --filter name=supabase_db_ --format '{{.Names}}' | head -1) || true
    [ -n "$container" ] && docker logs --tail 80 "$container" 2>&1 | cut -c1-600 || true
  }
  trap on_load_exit EXIT
  begin() { step=$1; echo "$(date -u +%T) load: $step"; }
  begin "$step"
  psql "$db" -X -q -f "$dir/roles.sql" 2>&1 | grep -i error | grep -iv 'already exists' || true
  # The local Supabase bootstrap grants new public tables to browser roles by
  # default. pg_dump does not emit REVOKEs for grants production never had, so
  # those local defaults would survive restoring backend-only table ACLs.
  # Clear creation-time defaults first; schema.sql restores the actual grants
  # and production's default privileges. This does not alter existing tables.
  psqlq -q -c 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated, service_role;'
  # New local public functions otherwise inherit anon/authenticated EXECUTE even
  # when the source function revoked PUBLIC and granted only authenticated and
  # service_role. The schema dump has no object-level REVOKE for an absent anon.
  # Remove only the local browser-role defaults before restoring the schema;
  # explicit dump grants (including intentionally anonymous RPCs) still apply.
  psqlq -q -c 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;'
  # Not ON_ERROR_STOP: report every schema error, then let the specs decide.
  psql "$db" -X -q -f "$dir/schema.sql" > /tmp/schema-load.log 2>&1 || true
  echo "schema errors: $(grep -c ERROR /tmp/schema-load.log)"; grep ERROR /tmp/schema-load.log | head -20 || true
  psqlq -q -f "$(dirname "$0")/verify-snapshot-backend-grants.sql"
  {
    echo "set session_replication_role = replica;"
    while IFS='|' read -r t cols _; do
      if [ -s "$dir/data/$t.csv" ]; then echo "\\copy public.\"$t\" ($cols) from '$dir/data/$t.csv' csv"; fi
    done < "$dir/manifest.txt"
  } > /tmp/copy-in.sql
  begin 'table data'
  psql "$db" -X -q -f /tmp/copy-in.sql 2>&1 | grep -iE 'error|connection' || true
  psqlq -q -At -c 'select 1' > /dev/null
  # Fresh rows have no planner statistics yet. Without them the refresh of
  # api_private.catalogue_tag_terms rescans every alias and translation once per
  # tag, and the server is OOM-killed at 15 GB (2026-12-25). With them: ~0.5 s.
  begin 'planner statistics'
  psqlq -q -c 'set client_min_messages = error' -c 'analyze'
  # A schema-only dump creates materialized views WITH NO DATA; populate them
  # now that the rows are in. Two passes: a view reading another view refreshes
  # on the second pass. Every schema: tag_usage_summary lives in api_cache.
  for pass in 1 2; do
    begin "materialized views, pass $pass"
    views=$(psqlq -q -At -c "select format('%I.%I', schemaname, matviewname) from pg_matviews where not ispopulated order by 1")
    for view in $views; do
      begin "refresh $view"
      psql "$db" -X -q -c "refresh materialized view $view" 2>&1 | grep -iE 'error|connection' || true
      psqlq -q -At -c 'select 1' > /dev/null
    done
  done
  begin 'neutralize dangling references'
  psql "$db" -X -q -v ON_ERROR_STOP=1 -f "$(dirname "$0")/neutralize-dangling-redirects.sql"
  # The Supabase CLI leaves event triggers out of a schema dump. Migrations check that
  # this one exists (entity_email_exposure), so recreate it as 99991798713605 does.
  # Older snapshots lack the function; that migration then creates both.
  begin 'event triggers'
  psqlq -q <<'SQL'
do $$
begin
  if to_regprocedure('api_private.entity_email_grant_guard()') is not null
     and not exists (select 1 from pg_event_trigger where evtname = 'entity_email_grant_guard') then
    create event trigger entity_email_grant_guard
      on ddl_command_end
      when tag in ('ALTER TABLE', 'GRANT', 'REVOKE')
      execute function api_private.entity_email_grant_guard();
  end if;
end $$;
SQL
  # /cities lists api_private.cities_directory_members, which triggers maintain.
  # The snapshot copies public rows only and loads with triggers off, so seed it
  # with production's own refresh. Snapshots older than the function skip this:
  # its migration seeds the table when it is applied afterwards.
  begin 'city directory'
  if [ "$(psqlq -q -At -c "select to_regprocedure('api_private.cities_directory_refresh()') is not null")" = t ]; then
    psqlq -q -At -c 'select api_private.cities_directory_refresh()' > /dev/null
  fi
  ;;

*) echo "usage: $0 dump|load <db-url> <dir>" >&2; exit 2 ;;
esac
