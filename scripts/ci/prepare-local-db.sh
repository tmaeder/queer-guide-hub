#!/usr/bin/env bash
# Test preparation only. Consume an existing authorized encrypted snapshot;
# the separate main-only producer is never called from this script.
# Missing key/cache or a changed snapshot builder fails the required check.
set -euo pipefail

node scripts/ci/local-test-backend.mjs snapshot
[ -f db-snapshot.tgz.enc ] || { echo "::error::Encrypted DB snapshot cache file missing."; exit 1; }
# The cache is produced by the separate authorized nightly workflow. No dump,
# production credentials, or local-to-live fallback exists in test preparation.
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:KEY -in db-snapshot.tgz.enc | tar -xzf -
echo "snapshot: $HIT" >> "$GITHUB_STEP_SUMMARY"
unset KEY

mkdir -p /tmp/migrations && mv supabase/migrations/*.sql /tmp/migrations/
# Hosted runners can already have a listener on the default database port.
LOCAL_DB_PORT=$(python3 - <<'PY'
import pathlib, re, socket
with socket.socket() as listener:
    listener.bind(('127.0.0.1', 0))
    port = listener.getsockname()[1]
config = pathlib.Path('supabase/config.toml')
text, count = re.subn(r'(\[db\]\s*\nport = )\d+', rf'\g<1>{port}', config.read_text())
assert count == 1, 'Expected one local database port'
config.write_text(text)
print(port)
PY
)
# Verify the disposable hosted runner and absence of any existing project
# container/data volume before asking the CLI to create its own local DB.
LOCAL_CONTAINER_STARTED=$(node scripts/ci/local-cron-container.mjs before-start)
# PostgREST stays unhealthy until the snapshot creates pgmq_public (config.toml
# exposes it); it retries the schema cache on its own, so do not wait for it.
scripts/ci/supabase-retry.sh start --ignore-health-check -x studio,imgproxy,mailpit,edge-runtime,logflare,vector,postgres-meta,supavisor
# Parse only the local CLI's exact status fields, never eval its output.
# Verify loopback ports and local HS256 key provenance before any DB/API call.
local_status=$(supabase status -o env | node scripts/ci/local-test-backend.mjs status "$LOCAL_DB_PORT")
IFS=$'\t' read -r API_URL DB_URL ANON_KEY SERVICE_ROLE_KEY <<< "$local_status"
unset local_status
echo "::add-mask::$ANON_KEY"
echo "::add-mask::$SERVICE_ROLE_KEY"
LOCAL_ANON_SHA256=$(printf '%s' "$ANON_KEY" | openssl dgst -sha256 | awk '{print $NF}')
export NO_PROXY=127.0.0.1,localhost,::1
# The freshly started, validated disposable DB must not dispatch ANY cron
# worker during schema restore/replay. Keep exact historical guards as well.
# Do not change production cron settings; status validation above pins local ports.
DB_URL="$DB_URL" LOCAL_DB_PORT="$LOCAL_DB_PORT" node scripts/ci/local-test-backend.mjs database
# The local CLI's postgres role is deliberately demoted. The fresh,
# validated container's internal role is used only for the launcher switch
# and its read-only verification. No host role or grant is modified.
LOCAL_CONTAINER_ID=$(node scripts/ci/local-cron-container.mjs disable "$LOCAL_DB_PORT" "$LOCAL_CONTAINER_STARTED")
cron_isolated() {
  node scripts/ci/local-cron-container.mjs verify "$LOCAL_DB_PORT" "$LOCAL_CONTAINER_STARTED" "$LOCAL_CONTAINER_ID"
}
for i in $(seq 1 30); do if cron_isolated; then break; fi; sleep 1; done
cron_isolated || { echo '::error::Local cron launcher could not be isolated'; exit 1; }
scripts/ci/db-snapshot.sh load "$DB_URL" snapshot
cron_isolated || { echo '::error::Local snapshot changed cron isolation'; exit 1; }
# Schema-only snapshots omit global event triggers. An already-applied
# entity email lockdown must retain its exact event trigger for later DDL
# and the original preflight/postcondition assertions. Never replay its SQL
# or treat a missing guard as success.
if grep -qx '99991798713605' snapshot/versions.txt; then
  node scripts/ci/local-cron-container.mjs entity-email-guard "$LOCAL_DB_PORT" "$LOCAL_CONTAINER_STARTED" "$LOCAL_CONTAINER_ID"
fi
cron_isolated || { echo '::error::Local email guard restoration changed cron isolation'; exit 1; }

# Explicit copied IDs leave schema-only serial/identity counters behind.
DB_URL="$DB_URL" node scripts/ci/seed-glossary-migration.mjs reset-sequences > /tmp/ci-snapshot-sequences.sql
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-snapshot-sequences.sql
DB_URL="$DB_URL" node scripts/ci/seed-city-refresh-migration.mjs geo-parents > /tmp/ci-geo-parents.sql
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-geo-parents.sql

# Private automation state is deliberately absent from the anonymous
# snapshot. Supply local, no-network dependencies only while this
# guarded migration is pending; never resurrect the retired producer.
if [ -f /tmp/migrations/99991792816500_event_owned_artwork_producer.sql ] && ! grep -qx '99991792816500' snapshot/versions.txt; then
  DB_URL="$DB_URL" node scripts/ci/seed-event-artwork-migration.mjs > /tmp/ci-artwork-dependencies.sql
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-artwork-dependencies.sql
fi

# The schema-only snapshot omits ACLs. Local defaults must not invent
# browser access to backend tables before their guarded migration.
if [ -f /tmp/migrations/20261025175909_complete_security_advisor_backend_contracts.sql ] && ! grep -qx '20261025175909' snapshot/versions.txt; then
  DB_URL="$DB_URL" node scripts/ci/seed-backend-migration-grants.mjs /tmp/migrations/20261025175909_complete_security_advisor_backend_contracts.sql > /tmp/ci-backend-grants.sql
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-backend-grants.sql
fi

# Only the PR's NEW migrations: versions production has not applied.
# Private native city jobs are absent from the anonymous snapshot.
# Synthetic local SQL commands exercise the guarded migration without
# contacting any provider or production endpoint.
if [ -f /tmp/migrations/99991793214974_city_refresh_fair_bounded_drain.sql ] && ! grep -qx '99991793214974' snapshot/versions.txt; then
  DB_URL="$DB_URL" node scripts/ci/seed-city-refresh-migration.mjs > /tmp/ci-city-refresh-dependencies.sql
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-city-refresh-dependencies.sql
fi

# The private Review registry row is absent from anonymous snapshots.
# A paused local fixture exercises recovery without scheduling work.
if [ -f /tmp/migrations/20261117222014_register_review_cron_recovery.sql ] && ! grep -qx '20261117222014' snapshot/versions.txt; then
  DB_URL="$DB_URL" node scripts/ci/seed-review-cron-migration.mjs > /tmp/ci-review-cron-dependency.sql
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-review-cron-dependency.sql
fi

# The recovered verifier regression needs four city rows that can be
# absent from the anonymous, capped snapshot. Fill synthetic local
# dependencies without changing its historical SQL or country geometry.
if [ -f /tmp/migrations/20261119190359_geo_cms_territory_country_comparison.sql ] && ! grep -qx '20261119190359' snapshot/versions.txt; then
  DB_URL="$DB_URL" node scripts/ci/seed-territory-verifier-migration.mjs > /tmp/ci-territory-verifier-fixtures.sql
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-territory-verifier-fixtures.sql
fi

# Safety-gated milestones are intentionally absent from the anonymous
# snapshot. Seed missing local dependencies, then let the historical
# data migration fill and validate its own text and source links.
if [ -f /tmp/migrations/99991795947806_milestone_what_changed_batch5_laws.sql ] && ! grep -qx '99991795947806' snapshot/versions.txt; then
  DB_URL="$DB_URL" node scripts/ci/seed-milestone-laws-migration.mjs > /tmp/ci-milestone-laws-fixtures.sql
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-milestone-laws-fixtures.sql
fi

# MCP-stamped recovery versions sort below their already-deployed dependencies.
# Replay those main-branch definitions first, matching production application order.
if [ -f /tmp/migrations/20261213184010_automation_worker_query_budgets.sql ] && ! grep -qx '20261213184010' snapshot/versions.txt; then
  for v in 99991797176368 99991797179880; do
    if ! grep -qx "$v" snapshot/versions.txt; then
      psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -f /tmp/migrations/${v}_*.sql
      echo "$v" >> snapshot/versions.txt
    fi
  done
fi

# Only the PR's NEW migrations: versions production has not applied.
for f in $(ls /tmp/migrations/*.sql | sort); do
  v=$(basename "$f" | cut -d_ -f1)
  grep -qx "$v" snapshot/versions.txt && continue
  # This guard was relabelled in the live ledger without changing its SQL.
  # Older snapshots already executed it under the original recorded version.
  if [ "$v" = 99991797361409 ] && grep -qx 20261215190428 snapshot/versions.txt; then
    snapshot_guard_hash=$(openssl dgst -sha256 "$f" | awk '{print $NF}')
    if [ "$snapshot_guard_hash" != c741bf401122fb5fad791d0cfc151f11985ea247de3a1174ef49f812fc3a614e ]; then
      echo '::error::Relabelled geographic guard SQL changed; snapshot replay needs review.'
      exit 1
    fi
    echo 'Geographic guard already applied in snapshot as 20261215190428'
    continue
  fi
  # Replay recovered definitions and their dependents in production dependency order.
  case "$v" in 20261215164634|20261215164643|20261215164719|20261215170859|20261215170920|20261215172246|20261215173051|20261215181044|20261215181408|20261215182146|20261215191459|20261216091429|20261216091430|20261216092026|20261216114526|20261216114906|20261216115424|20261216115816|20261216120355|20261216123906|20261216124012|20261216124039|20261216124101|20261216124123|20261216155940|20261216160436|99991797413990) continue ;; esac
  cron_isolated || { echo '::error::Local cron isolation changed before migration replay'; exit 1; }
  echo "applying $(basename "$f")"
  # Anonymous snapshots omit private scheduler rows. Restore only the paused
  # predecessor expected at this point, leaving unexpected commands to fail.
  case "$v" in
    99991798620543|99991798623001|99991798716834)
      psql "$DB_URL" -X -v ON_ERROR_STOP=1 -v version="$v" <<'SQL'
insert into public.content_rule_guards(slug, command, mode)
values ('venue_premises_dedup', case :'version'
  when '99991798620543' then 'select public.run_venue_premises_dedup(false, 30)'
  when '99991798623001' then 'select api_private.place_identity_sweep(false,30-(r->>''merged'')::int) from public.run_venue_premises_dedup(false,30) r where not (r ? ''skipped'')'
  when '99991798716834' then $cmd$select case when s ? 'skipped' then null else api_private.place_alias_review() end from (select api_private.place_identity_sweep(false,30-(r->>'merged')::int) s from public.run_venue_premises_dedup(false,30) r where not (r ? 'skipped')) runs$cmd$
end, 'halted')
on conflict (slug) do nothing;
SQL
      ;;
  esac
  # New glossary captures can reference identities absent from an older anon
  # snapshot. Fill only missing local rows, then execute the original guard.
  case "$(basename "$f")" in
    20261215??????_kinktionary_explainers_*.sql)
      DB_URL="$DB_URL" node scripts/ci/seed-glossary-migration.mjs "$f" > /tmp/ci-glossary-capture.sql
      psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-glossary-capture.sql ;;
  esac
  # The capped snapshot can omit the chain logos this migration
  # must preserve. Seed local controls immediately before its checks.
  if [ "$v" = 99991796147252 ]; then
    DB_URL="$DB_URL" node scripts/ci/seed-logo-identity-migration.mjs > /tmp/ci-logo-identity-fixtures.sql
    psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-logo-identity-fixtures.sql
  fi
  # The capped snapshot can keep events whose city spine row was not sampled.
  if [ "$v" = 99991797749351 ]; then
    DB_URL="$DB_URL" node scripts/ci/seed-section-tags-migration.mjs > /tmp/ci-section-tags-fixtures.sql
    psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-section-tags-fixtures.sql
  fi
  # The capped snapshot can omit all upcoming projection-only events.
  if [ "$v" = 99991796205698 ]; then
    DB_URL="$DB_URL" node scripts/ci/seed-event-date-migration.mjs > /tmp/ci-event-date-fixture.sql
    psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-event-date-fixture.sql
  fi
  # Historical directory image migrations enable scheduler jobs. In the
  # disposable snapshot only, keep their exact SQL and pause the exact jobs
  # inside the same transaction, before pg_cron can observe them as active.
  case "$v" in
    20261230105718|20261230110527|20261230110719)
      # Recheck the same loopback/connection-option policy as the restore.
      node --input-type=module -e '
        const url = new URL(process.argv[1]);
        if (!(["postgres:", "postgresql:"].includes(url.protocol) &&
              ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
              [...url.searchParams.keys()].every(key => key === "sslmode"))) {
          throw new Error("CI directory replay requires a loopback database URL");
        }
      ' -- "$DB_URL"
      case "$v" in
        20261230105718) expected_hash=edaf773dc7c11192fece8e44e64478cd3a2e3381345cfe04ecc3a16381a7c6ca ;;
        20261230110527) expected_hash=9a9bdff2a194db92f6d7c394d8227604b43ec8e8f4d2f8225e7b69c38d13add9 ;;
        20261230110719) expected_hash=f10e4f807c75296d42cf96bee057592fc35e9b87010b0a1d099408818173f0ac ;;
      esac
      if [ "$(openssl dgst -sha256 "$f" | awk '{print $NF}')" != "$expected_hash" ]; then
        echo '::error::Historical directory migration bytes changed; local replay needs review.'
        exit 1
      fi
      directory_guard=scripts/ci/isolate-directory-image-cron.sql
      case "$v" in
        20261230105718)
          psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_phase=daily \
            -f "$f" -f "$directory_guard" ;;
        20261230110527)
          psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_phase=queue-pre \
            -f "$directory_guard" -f "$f" -c '\set directory_phase queue-post' -f "$directory_guard" ;;
        20261230110719)
          psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_phase=backoff-pre \
            -f "$directory_guard" -f "$f" -c '\set directory_phase backoff-post' -f "$directory_guard" ;;
      esac
      continue ;;
  esac
  # The recovered social migration also schedules an external research queue.
  # Keep the original SQL and pause only its exact jobs before transaction commit.
  if [ "$v" = 99991798623010 ]; then
    node --input-type=module -e '
      const url = new URL(process.argv[1]);
      if (!(["postgres:", "postgresql:"].includes(url.protocol) &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
            [...url.searchParams.keys()].every(key => key === "sslmode"))) {
        throw new Error("CI directory social replay requires a loopback database URL");
      }
    ' -- "$DB_URL"
    if [ "$(openssl dgst -sha256 "$f" | awk '{print $NF}')" != e5e30ec758776a21b54a7093fea54082a5a4b65d32362273ea7560dc83368fcf ]; then
      echo '::error::Historical directory social migration bytes changed; local replay needs review.'
      exit 1
    fi
    social_guard=scripts/ci/isolate-directory-social-cron.sql
    psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_social_phase=pre \
      -f "$social_guard" -f "$f" -c '\set directory_social_phase post' -f "$social_guard"
    continue
  fi
  # The recovered stale-handle repair can recreate two image scheduler jobs.
  # Preserve the original no-op on missing cron rows and pause both before commit.
  if [ "$v" = 20261230113007 ]; then
    node --input-type=module -e '
      const url = new URL(process.argv[1]);
      if (!(["postgres:", "postgresql:"].includes(url.protocol) &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
            [...url.searchParams.keys()].every(key => key === "sslmode"))) {
        throw new Error("CI directory restore replay requires a loopback database URL");
      }
    ' -- "$DB_URL"
    if [ "$(openssl dgst -sha256 "$f" | awk '{print $NF}')" != a8f581bef02b1fe5040ac43b135759d4a82507628921bf6ffc9af313a3e4d1e2 ]; then
      echo '::error::Historical directory scheduler restore bytes changed; local replay needs review.'
      exit 1
    fi
    restore_guard=scripts/ci/isolate-directory-restored-cron.sql
    psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_restore_phase=pre \
      -f "$restore_guard" -f "$f" -c '\set directory_restore_phase post' -f "$restore_guard"
    continue
  fi
  # Recovered directory registration and cadence changes can activate external
  # research jobs during local replay. Run only exact historical bytes between
  # per-phase checks in the same transaction, so no active cron row commits.
  case "$v" in
    99991798620201|99991798623000|99991798623011|99991798623013|99991798623014|99991798623016|99991798623019|99991798623020|20261230124537|99991798623024|99991798491664|99991798623027|99991798623028|99991798623029|99991798623031|99991798623032)
      node --input-type=module -e '
        const url = new URL(process.argv[1]);
        if (!(["postgres:", "postgresql:"].includes(url.protocol) &&
              ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
              [...url.searchParams.keys()].every(key => key === "sslmode")) ||
            ["PGHOSTADDR", "PGHOST", "PGSERVICE", "PGSERVICEFILE"].some(key => process.env[key])) {
          throw new Error("CI directory continuation replay requires a loopback database URL");
        }
      ' -- "$DB_URL"
      case "$v" in
        99991798620201) expected_hash=f382036082f09dea39e1317f17f55017c500afe0f513eed5f3a84e80cf53c227 ;;
        99991798623000) expected_hash=de78f6a4752591ae8521155fd6bb29962a142dfa9be5cb854cda0925a9a43643 ;;
        99991798623011) expected_hash=39a63de58f03fa7a6f893cbb94caccc8bd13b81562c324deb36f54d857cbd71e ;;
        99991798623013) expected_hash=cae92664e961b0601822f6495308168ca68521073deae18aff383c1914822253 ;;
        99991798623014) expected_hash=9c533837b8a978557152d94d8756c49f2ae55e0b0c8a8a4b1e9e077da4e1f2e8 ;;
        99991798623016) expected_hash=a9eac03252a8fd3dcc282cc9e23e69e3c4541f1c4aa53ba0432c11cbc78a1218 ;;
        99991798623019) expected_hash=3d69d00197e17b43842315968bc8d4e6e0eb981bf926e6c5e3e6148f2eeb5208 ;;
        99991798623020) expected_hash=47bd38b55b8855a2b7a41e529142e5dc84c01786ee44dd9faef7d4f0f5942c7b ;;
        20261230124537) expected_hash=f02ccbd7216af98c91d7ce44895d623a520601f40f829e773ecc09f9d046d540 ;;
        99991798623024) expected_hash=13e7bfa1166a013e74bf4768794367ab53591766e063b55e2af58aca3d427fe0 ;;
        99991798491664) expected_hash=eedfebc9ffc5a406d507ee4be3c59889d09a2f16c03d7e0bc8e83a36561c0985 ;;
        99991798623027) expected_hash=d8f59a9cfa474e12bef6bf58049f0a0a8480971b346c862532934edf08fa847a ;;
        99991798623028) expected_hash=f19c9628ccca5ebfdf6d1f69b731bd6ab197aad007fb1971c2b1fbf7b227cb42 ;;
        99991798623029) expected_hash=9eed5611427fdd914b858f74e8f49f6ea6babcbc071607e341f06bb540bb75b9 ;;
        99991798623031) expected_hash=a7c91cfcf47c9a06bab09bb740884829bc91b3bd08a235447c3556ed2caef6cd ;;
        99991798623032) expected_hash=59b949aa5765ec041c8f754448491b206f4ab2aed7bd50b75ba4b8acd88bd863 ;;
      esac
      if [ "$(openssl dgst -sha256 "$f" | awk '{print $NF}')" != "$expected_hash" ]; then
        echo '::error::Historical directory continuation migration bytes changed; local replay needs review.'
        exit 1
      fi
      if [ "$v" = 20261230124537 ]; then
        audit_guard=scripts/ci/isolate-directory-schedule-audit-cron.sql
        psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_audit_phase=pre \
          -f "$audit_guard" -f "$f" -c '\set directory_audit_phase post' -f "$audit_guard"
      else
        continuation_guard=scripts/ci/isolate-directory-continuation-cron.sql
        psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -v directory_continuation_version="$v" \
          -v directory_continuation_phase=pre -f "$continuation_guard" -f "$f" \
          -c '\set directory_continuation_phase post' -f "$continuation_guard"
      fi
      continue ;;
  esac
  # These single-statement concurrent indexes require autocommit, as on prod.
  case "$v" in
    20261230134139)
      # Restore only a missing historical comment anchor in this disposable
      # local database; the original guarded boundary migration remains intact.
      DB_URL="$DB_URL" LOCAL_DB_PORT="$LOCAL_DB_PORT" node scripts/ci/local-test-backend.mjs database
      if [ "$(sha256sum "$f" | cut -d ' ' -f 1)" != b00b53acdc554da69c18754af238b9a590615c0156b8ce2320a500d630c881fa ]; then
        echo '::error::Historical boundary migration bytes changed; local replay needs review.'
        exit 1
      fi
      psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -f - -f "$f" <<'SQL'
do $boundary$
declare
  src text := pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure);
  marker constant text := '-- Only registered municipal evidence for the unchanged point can overrule a coarse country polygon.';
  predicate constant text := $predicate$and (p.polygon_country<>k.code and exists(
  select from public.geo_cms_verifications vf where vf.place_id=c.id and vf.status='verified'
  and vf.fingerprint=public.geo_cms_fingerprint(c.id)
  and vf.checks->>'country_code'=k.code and vf.checks->>'country_match'='true'
  and vf.checks->>'identity_verified'='true' and vf.checks->>'coordinates_verified'='true'
  and vf.checks->>'parent_verified'='true'
)) is not true$predicate$;
  fingerprint constant text := $fp$md5(concat_ws('|',c.id,k.code,c.region_code,c.latitude,c.longitude,p.region_code,p.polygon_country))$fp$;
begin
  if array_length(string_to_array(src,predicate),1) <> 2
     or array_length(string_to_array(src,fingerprint),1) <> 2 then
    raise exception 'Local boundary evidence predicate or fingerprint changed';
  end if;
  if position(marker in src) = 0 then
    execute replace(src,predicate,marker || chr(10) || predicate);
  elsif array_length(string_to_array(src,marker),1) <> 2
      or position(marker || chr(10) || predicate in src) = 0 then
    raise exception 'Local boundary evidence marker changed';
  end if;
end $boundary$;
SQL
      ;;
    99991796193556|99991796194555|99991796195266|99991796195405|99991796593840|99991796599607|99991796599608|99991796599609|99991797459653|99991797500747|99991797500748)
      psql "$DB_URL" -X -q -v ON_ERROR_STOP=1 -f "$f" ;;
    20261230105007)
      # Take the migration's NOWAIT locks before replay so local snapshot maintenance can finish.
      psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 \
        -c "set local lock_timeout = '30s'; lock table public.organizations, public.venues, public.events, public.festivals, public.hotels in share row exclusive mode;" \
        -f "$f" ;;
    *) psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -f "$f" ;;
  esac
done
for v in 20261215164634 20261215164643 20261215164719 20261215170859 20261215170920 20261215172246 20261215173051 20261215181044 20261215181408 20261215182146 20261215191459 20261216091429 20261216091430 20261216092026 99991797413990 20261216114526 20261216114906 20261216115424 20261216115816 20261216120355 20261216123906 20261216124012 20261216124039 20261216124101 20261216124123 20261216155940 20261216160436; do
  grep -qx "$v" snapshot/versions.txt && continue
  for f in /tmp/migrations/${v}_*.sql; do
    [ -f "$f" ] || continue
    psql "$DB_URL" -X -q -1 -v ON_ERROR_STOP=1 -f "$f"
  done
done
cron_isolated || { echo '::error::Local cron isolation changed during replay'; exit 1; }
# The CLI starts real local Realtime on the same validated Kong/API URL.
# Wait for its REST health route without following redirects or using a proxy.
realtime_ready=0
for i in $(seq 1 30); do
  code=$(curl --noproxy '*' --proto '=http' --max-time 5 -sS -I -o /dev/null -w '%{http_code}' \
    -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ANON_KEY" "$API_URL/realtime/v1/api/ping" || true)
  if [ "$code" = 200 ]; then realtime_ready=1; break; fi
  sleep 2
done
[ "$realtime_ready" = 1 ] || { echo '::error::Local Realtime did not become ready'; exit 1; }
# Managed realtime schemas are omitted from the cached schema dump. Restore only
# the exact existing inbox owner policy on this isolated container, no grants.
node scripts/ci/local-cron-container.mjs inbox-policy "$LOCAL_DB_PORT" "$LOCAL_CONTAINER_STARTED" "$LOCAL_CONTAINER_ID"
DB_URL="$DB_URL" node scripts/ci/check-geo-sweep.mjs
psql "$DB_URL" -X -q -c "notify pgrst, 'reload schema'"
for i in $(seq 30); do curl --noproxy '*' --proto '=http' -sf "$API_URL/rest/v1/" -H "apikey: $ANON_KEY" -o /dev/null && break; sleep 2; done

# A local admin, plus synthetic admin rows the anon-only snapshot lacks.
pw=$(openssl rand -hex 16); echo "::add-mask::$pw"
email=ci-admin@example.test
uid=$(curl --noproxy '*' --proto '=http' -sf "$API_URL/auth/v1/admin/users" -H "apikey: $SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$email\",\"password\":\"$pw\",\"email_confirm\":true}" | jq -r .id)
[[ "$uid" =~ ^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$ ]] || { echo '::error::Local admin fixture did not return a valid ID'; exit 1; }
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -c "insert into public.user_roles (user_id, role) values ('$uid', 'admin')"
# The dump has no auth.users triggers, so nothing creates this admin's profile.
# Directory review needs it: review_queue.resolved_by points at profiles.id.
# The inbox seed fills in the rest later.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<SQL
begin;
set local session_replication_role = replica;
insert into public.profiles (user_id) values ('$uid') on conflict (user_id) do nothing;
commit;
SQL
# Synthetic review/archived fixtures (loopback DB only), then prove the
# real admin and public RPCs answer before Playwright starts.
DB_URL="$DB_URL" node scripts/ci/seed-feedback-board.mjs > /tmp/ci-feedback-fixtures.sql
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-feedback-fixtures.sql
DB_URL="$DB_URL" QG_CI_LOCAL_ONLY=1 QG_CI_LOCAL_DB_PORT="$LOCAL_DB_PORT" CI_DIRECTORY_ADMIN_ID="$uid" node scripts/ci/seed-directory-fixtures.mjs > /tmp/ci-directory-fixtures.sql
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-directory-fixtures.sql
DB_URL="$DB_URL" QG_CI_LOCAL_ONLY=1 QG_CI_LOCAL_DB_PORT="$LOCAL_DB_PORT" CI_DIRECTORY_ADMIN_ID="$uid" node scripts/ci/local-directory-admin-seed.mjs > /tmp/ci-review-fixtures.sql
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-review-fixtures.sql
# The seed disables producer triggers. Run the seeded case through its normal
# write path to populate and verify the grouped read projection.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
UPDATE public.admin_review_cases SET item=item WHERE case_key='ci-review-decision';
DO $fixture$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM api_private.review_worklist_case_keys k
    JOIN public.admin_review_cases c USING (id)
    WHERE c.case_key='ci-review-decision' AND k.active AND k.stage='ready'
  ) THEN
    RAISE EXCEPTION 'CI review case is missing from the grouped read projection';
  END IF;
END $fixture$;
SQL
DB_URL="$DB_URL" API_URL="$API_URL" ANON_KEY="$ANON_KEY" \
  E2E_ADMIN_EMAIL="$email" E2E_ADMIN_PASSWORD="$pw" \
  node scripts/ci/snapshot-fixtures.mjs verify

DB_URL="$DB_URL" E2E_INBOX_OWNER_ID="$uid" node scripts/ci/seed-inbox-fixtures.mjs > /tmp/ci-inbox-fixtures.sql
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f /tmp/ci-inbox-fixtures.sql

# Sanity: an anon read must see the glossary (it once silently copied 0 tags).
n=$(curl --noproxy '*' --proto '=http' -sf "$API_URL/rest/v1/unified_tags?select=id&limit=1" -H "apikey: $ANON_KEY" | jq length)
[ "$n" = 1 ] || { echo "::error::anon sees no unified_tags in the local DB"; exit 1; }

{ echo "VITE_SUPABASE_URL=$API_URL"; echo "VITE_SUPABASE_ANON_KEY=$ANON_KEY";
  echo "E2E_ADMIN_EMAIL=$email"; echo "E2E_ADMIN_PASSWORD=$pw";
  echo "QG_CI_LOCAL_ONLY=1";
  echo "QG_CI_LOCAL_ANON_SHA256=$LOCAL_ANON_SHA256";
  echo "VITE_SEARCH_PROXY_URL=http://127.0.0.1:4175";
  echo "VITE_ASSISTANT_URL=http://127.0.0.1:4176";
  echo "E2E_TAXONOMY_DB_URL=$DB_URL";
  echo "QG_CI_LOCAL_DB_PORT=$LOCAL_DB_PORT";
  echo "NO_PROXY=127.0.0.1,localhost,::1";
  echo "E2E_INBOX_OWNER_ID=$uid"; echo "E2E_INBOX_EMAIL=ci-inbox@queer.guide"; } >> "$GITHUB_ENV"
echo "mode=local" >> "$GITHUB_OUTPUT"
