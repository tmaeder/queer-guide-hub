-- gate_snapshots_refresh: 240s statement timeout instead of 120s.
--
-- refresh_gate_snapshots() took 95s, 96s and 116s on its last three
-- successful runs (2026-12-07), and the 19:23 run hit the 120s timeout. A
-- failed refresh leaves the snapshot older than the 30-min limit in
-- scripts/lib/gate-rpc.mjs, so Trust & safety gates and Critical data-quality
-- gates fall back to live RPCs that time out under load, which reddens every
-- open PR at once. The schedule (every 20 min) is unchanged.
--
-- Registry and live job updated together (registry is canonical); a row absent
-- on a fresh or snapshot database is skipped. Already applied live.

do $gate$
declare
  v_cmd text := $c$SET statement_timeout = '240s'; SELECT public.refresh_gate_snapshots();$c$;
begin
  update public.admin_automations
     set action = jsonb_set(action, '{command}', to_jsonb(v_cmd))
   where slug = 'gate_snapshots_refresh' and action->>'command' is distinct from v_cmd;
  perform cron.alter_job(j.jobid, command => v_cmd)
     from cron.job j
    where j.jobname = 'gate_snapshots_refresh' and j.command is distinct from v_cmd;
end
$gate$;

do $verify$
begin
  if exists (select 1 from cron.job where jobname = 'gate_snapshots_refresh'
              and command not like 'SET statement_timeout = ''240s''%')
     or exists (select 1 from public.admin_automations where slug = 'gate_snapshots_refresh'
              and action->>'command' not like 'SET statement_timeout = ''240s''%') then
    raise exception 'gate_snapshots_refresh timeout not applied';
  end if;
end
$verify$;
