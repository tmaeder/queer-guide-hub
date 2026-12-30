#!/usr/bin/env bash
# Isolated PostgreSQL regression suite. Never connects to the project's database.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${PG_BIN:-}" ]]; then
  if command -v pg_config-17 >/dev/null; then PG_BIN="$(pg_config-17 --bindir)";
  else PG_BIN="$(pg_config --bindir)"; fi
fi
scratch="$(mktemp -d /tmp/qg-automation-sql.XXXXXX)"
port="$(python3 - <<'PY'
import socket
with socket.socket() as s:
 s.bind(('127.0.0.1',0)); print(s.getsockname()[1])
PY
)"
cleanup() {
  "$PG_BIN/pg_ctl" -D "$scratch/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "${scratch:?}"
}
trap cleanup EXIT
"$PG_BIN/initdb" -D "$scratch/data" -A trust --no-locale --wal-segsize=1 >"$scratch/init.log"
"$PG_BIN/pg_ctl" -D "$scratch/data" -o "-p $port -k $scratch -h 127.0.0.1" -l "$scratch/server.log" -w start >/dev/null
sql=("$PG_BIN/psql" -h "$scratch" -p "$port" -d postgres -v ON_ERROR_STOP=1 -X -q)
"${sql[@]}" -f supabase/tests/automation/scratch-bootstrap.sql
for name in automation_optimizer_registry_repair automation_sql_efficiency city_ingestion_queue_pilot city_ingestion_pilot_commit_metrics; do
  files=(supabase/migrations/*_"$name".sql)
  [[ ${#files[@]} == 1 ]]
  "${sql[@]}" -f "${files[0]}"
done
# Replay adoption to prove it does not create duplicates.
"${sql[@]}" -f supabase/migrations/*_automation_optimizer_registry_repair.sql
files=(supabase/migrations/*_marketplace_optimizer_idle_gate.sql)
"${sql[@]}" -f "${files[0]}"
files=(supabase/migrations/*_city_ingestion_pilot_timeout_cooldown.sql)
"${sql[@]}" -f "${files[0]}"
for name in optimizer_registry optimizer_idle_gate city_ingestion_queue city_ingestion_commit_metrics; do
  "${sql[@]}" -f "supabase/tests/automation/$name.sql"
  echo "Passed: $name"
done
"${sql[@]}" -f supabase/tests/automation/domain-bootstrap.sql
for name in ingestion_domain_queue ingestion_domain_commit_scope; do
  files=(supabase/migrations/*_"$name".sql)
  [[ ${#files[@]} == 1 ]]
  "${sql[@]}" -f "${files[0]}"
done
for name in ingestion_domain_queue ingestion_domain_commit_scope; do
  "${sql[@]}" -f "supabase/tests/automation/$name.sql"
  echo "Passed: $name"
done
"${sql[@]}" -f supabase/migrations/*_ingestion_domain_fair_recovery.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_domain_capacity.sql
echo "Passed: ingestion_domain_capacity"
"${sql[@]}" -f supabase/migrations/*_ingestion_readiness_quality_gate.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_readiness.sql
echo "Passed: ingestion_readiness"
"${sql[@]}" -f supabase/tests/automation/ingestion_throughput_bootstrap.sql
"${sql[@]}" -f supabase/migrations/*_ingestion_throughput_trial.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_throughput.sql
echo "Passed: ingestion_throughput"
"${sql[@]}" -f supabase/migrations/*_ingestion_dispatch_fill_capacity.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_dispatch_capacity.sql
echo "Passed: ingestion_dispatch_capacity"
"${sql[@]}" -f supabase/migrations/*_ingestion_throughput_trial_revert.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_trial_revert.sql
echo "Passed: ingestion_trial_revert"
"${sql[@]}" -f supabase/migrations/*_ingestion_finalization_receipts.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_finalization.sql
echo "Passed: ingestion_finalization"
"${sql[@]}" -f supabase/migrations/*_ingestion_dispatch_runtime_limit.sql
"${sql[@]}" -f supabase/tests/automation/ingestion_runtime_limit.sql
echo "Passed: ingestion_runtime_limit"
"${sql[@]}" -f supabase/migrations/*_news_commit_bounded_cohorts.sql
"${sql[@]}" -f supabase/tests/automation/news_commit_bounded_cohorts.sql
echo "Passed: news_commit_bounded_cohorts"
"${sql[@]}" -f supabase/migrations/*_ingestion_claim_bounded_wait.sql
# Separate connections reproduce the lost wake-up; sequential calls cannot.
"${sql[@]}" <<'SQL'
UPDATE public.admin_automations SET enabled=true WHERE slug IN('ingestion_queue_dispatch','venue_ingestion_queue','news_ingestion_queue','event_ingestion_queue');
UPDATE api_private.ingestion_domain_controls SET validation_ids=NULL,batch_size=1,max_batches_per_hour=2,claimed_in_hour=0 WHERE domain IN('venue','news','event');
INSERT INTO public.ingestion_staging(id,target_table,entity_type,disposition,raw_data)
SELECT gen_random_uuid(),t,e,'pending','{}'::jsonb FROM (VALUES('venues','venue'),('news_articles','news'),('events','event')) x(t,e);
CREATE TABLE public.test_claim_results(domain text,lease_token uuid);
SQL
wait_for_claim_lock() {
  for attempt in {1..100}; do
    if [[ "$("${sql[@]}" -Atc "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND granted AND objid=hashtext('ingestion_domain_claim')::bigint & 4294967295)")" == t ]]; then return; fi
    sleep 0.01
  done
  echo "Claim lock holder never started" >&2; return 1
}
"${sql[@]}" -c "BEGIN; SELECT pg_advisory_xact_lock(hashtext('ingestion_domain_claim')); SELECT pg_sleep(0.4); INSERT INTO public.test_claim_results SELECT domain,lease_token FROM public.claim_ingestion_domain_queue(); COMMIT;" >"$scratch/first-claim.log" &
first_claim=$!
wait_for_claim_lock
for worker in second third; do
  "${sql[@]}" -c "BEGIN; SET LOCAL lock_timeout='8s'; INSERT INTO public.test_claim_results SELECT domain,lease_token FROM public.claim_ingestion_domain_queue(); DO \$\$ BEGIN IF current_setting('lock_timeout')<>'8s' THEN RAISE EXCEPTION 'caller timeout changed'; END IF; END \$\$; COMMIT;" >"$scratch/$worker-claim.log" &
  if [[ "$worker" == second ]]; then second_claim=$!; else third_claim=$!; fi
done
wait "$first_claim"; wait "$second_claim"; wait "$third_claim"
"${sql[@]}" <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM public.test_claim_results)<>2
  OR (SELECT count(DISTINCT domain) FROM public.test_claim_results)<>2
  OR (SELECT count(DISTINCT lease_token) FROM api_private.ingestion_domain_queue WHERE lease_expires_at>now())<>2
 THEN RAISE EXCEPTION 'contending wake lost or capacity/domain exclusion failed'; END IF;
END $$;
SQL
"${sql[@]}" -c "BEGIN; SELECT pg_advisory_xact_lock(hashtext('ingestion_domain_claim')); SELECT pg_sleep(2); ROLLBACK;" >"$scratch/held-claim.log" &
held_claim=$!
wait_for_claim_lock
"${sql[@]}" <<'SQL'
BEGIN;
SET LOCAL lock_timeout='8s';
SET LOCAL statement_timeout='3s';
DO $$ DECLARE started timestamptz:=clock_timestamp();n integer; BEGIN
 SELECT count(*) INTO n FROM public.claim_ingestion_domain_queue();
 IF n<>0 OR clock_timestamp()-started<interval '0.9 seconds' OR clock_timestamp()-started>interval '1.8 seconds'
  OR current_setting('lock_timeout')<>'8s' THEN RAISE EXCEPTION 'claim wait not bounded or timeout leaked';END IF;
END $$;
ROLLBACK;
SQL
wait "$held_claim"
# A pause committed by the lock holder must be visible to the waiting claim.
"${sql[@]}" -c "UPDATE api_private.ingestion_domain_queue SET lease_token=NULL,lease_expires_at=NULL; UPDATE api_private.ingestion_domain_controls SET claimed_in_hour=0;"
"${sql[@]}" -c "BEGIN; SELECT pg_advisory_xact_lock(hashtext('ingestion_domain_claim')); UPDATE public.admin_automations SET enabled=false WHERE slug='ingestion_queue_dispatch'; SELECT pg_sleep(0.4); COMMIT;" >"$scratch/paused-claim.log" &
paused_claim=$!
wait_for_claim_lock
"${sql[@]}" -c "DO \$\$ BEGIN IF EXISTS(SELECT 1 FROM public.claim_ingestion_domain_queue()) THEN RAISE EXCEPTION 'pause ignored after mutex wait'; END IF; END \$\$;"
wait "$paused_claim"
echo "Passed: ingestion_claim_contention"
