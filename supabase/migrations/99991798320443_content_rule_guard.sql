-- Test runs and a volume alarm for SQL rules that change content.
--
-- About 95% of the 100,000 machine changes in a day carried no name, so nobody could say which rule made
-- them, and a rule that went wrong was noticed from its results. The rules listed at the end now run through
-- api_private.run_content_rule(), which counts the rows they changed (content_revisions) before the
-- transaction commits:
--   live     changes are kept, unless the rule has changed far more records today than on its busiest recent
--            day. Then the run is rolled back, the changes it wanted to make are kept as examples and the rule
--            stops until an admin decides.
--   preview  the rule runs, the changes are recorded and everything is rolled back.
--   halted   stopped by the alarm. Later runs do nothing.
-- Only database changes can be rolled back, so only pure SQL rules may be added. Rules that run in edge
-- functions are not covered.
create table public.content_rule_guards(
 slug text primary key,
 command text not null check(command !~ ';' and command ~* '^select '),
 mode text not null default 'live' check(mode in('live','preview','halted')),
 max_per_day integer check(max_per_day>0),
 adopted_at timestamptz not null default now(),
 allowed_until timestamptz,
 preview_requested_at timestamptz,
 halted_at timestamptz,
 updated_by uuid,
 updated_at timestamptz not null default now());
create table public.content_rule_runs(
 id bigint generated always as identity primary key,
 slug text not null references public.content_rule_guards(slug) on delete cascade,
 kind text not null check(kind in('live','preview','halted','failed')),
 started_at timestamptz not null default now(),
 duration_ms integer,
 records integer not null default 0,
 day_total integer,
 day_limit integer,
 fields jsonb not null default '{}',
 sample jsonb,
 error text);
create index content_rule_runs_slug_idx on public.content_rule_runs(slug,started_at desc);
alter table public.content_rule_guards enable row level security;
alter table public.content_rule_runs enable row level security;
revoke all on public.content_rule_guards,public.content_rule_runs from public,anon,authenticated;
grant select on public.content_rule_guards,public.content_rule_runs to service_role;
comment on table public.content_rule_runs is 'Runs of guarded content rules that changed, or would have changed, at least one record. Examples can contain login-only venues: admins only, through admin_content_rule().';

-- Records a rule may change in 24 hours: its own maximum if one is set; in the first week 5,000, because there
-- is nothing to compare with; then three times its busiest day of the last 14, at least 300.
create or replace function api_private.content_rule_day_limit(p_slug text) returns integer
language sql stable security definer set search_path to '' as $$
 select coalesce(g.max_per_day,case when g.adopted_at>now()-interval '7 days' then 5000 else greatest(300,3*coalesce((
  select max(n) from (select sum(r.records) n from public.content_rule_runs r where r.slug=g.slug and r.kind='live'
   and r.started_at>now()-interval '14 days' and r.started_at<date_trunc('day',now()) group by date_trunc('day',r.started_at)) d),0))::int end)
 from public.content_rule_guards g where g.slug=p_slug
$$;

create or replace function api_private.run_content_rule(p_slug text,p_preview boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public','extensions' as $$
declare g public.content_rule_guards; v_kind text; v_records int:=0; v_day int; v_limit int; v_fields jsonb:='{}'; v_sample jsonb;
 v_t timestamptz:=clock_timestamp();
begin
 select * into g from public.content_rule_guards where slug=p_slug;
 if not found then raise exception 'Unknown content rule %',p_slug;end if;
 if g.mode='halted' and not p_preview then return jsonb_build_object('skipped','halted');end if;
 v_kind:=case when p_preview or g.mode='preview' then 'preview' else 'live' end;
 -- A rule in preview needs one picture an hour, not one per scheduled run.
 if g.mode='preview' and not p_preview and exists(select 1 from public.content_rule_runs
  where slug=p_slug and kind='preview' and started_at>now()-interval '55 minutes') then return jsonb_build_object('skipped','recent_preview');end if;
 v_limit:=api_private.content_rule_day_limit(p_slug);
 select coalesce(sum(records),0) into v_day from public.content_rule_runs
  where slug=p_slug and kind='live' and started_at>now()-interval '24 hours';
 perform set_config('app.actor','system:rule:'||p_slug,true);
 begin
  execute g.command;
  -- created_at defaults to now(), the start of this transaction, and is indexed for system changes.
  select count(distinct(source_table,source_id)) into v_records from public.content_revisions where created_at=now() and actor_kind='system';
  if v_records>0 then
   select jsonb_object_agg(f,n) into v_fields from (select source_table||'.'||f f,count(*) n from public.content_revisions,unnest(changed_fields) f
    where created_at=now() and actor_kind='system' and op='U' group by 1 order by 2 desc limit 20) x;
  end if;
  if v_kind='live' and v_day+v_records>v_limit and coalesce(g.allowed_until,'-infinity')<now() then v_kind:='halted';end if;
  if v_kind<>'live' then
   select jsonb_agg(x) into v_sample from (select source_table,source_id,op,
     (select coalesce(j->>'title',j->>'name') from api_private.jev_record(source_table,source_id) j) label,
     (select jsonb_object_agg(k,jsonb_build_object('from',left(before->>k,300),'to',left(after->>k,300))) from (
       select k from unnest(changed_fields) k where op='U' and k not in('updated_at','field_provenance','enrichment_status') order by k limit 12) c) changes
    from public.content_revisions where created_at=now() and actor_kind='system' order by md5(source_id::text),seq limit 20) x;
   raise exception using errcode='RG001';
  end if;
 exception when sqlstate 'RG001' then null; -- everything the rule wrote is rolled back; the variables above stay
 end;
 if v_records>0 or v_kind='preview' then
  insert into public.content_rule_runs(slug,kind,duration_ms,records,day_total,day_limit,fields,sample)
  values(p_slug,v_kind,(extract(epoch from clock_timestamp()-v_t)*1000)::int,v_records,v_day+case when v_kind='preview' then 0 else v_records end,v_limit,coalesce(v_fields,'{}'),v_sample);
 end if;
 if v_kind='halted' then
  update public.content_rule_guards set mode='halted',halted_at=now(),updated_at=now(),updated_by=null where slug=p_slug;
 end if;
 return jsonb_build_object('kind',v_kind,'records',v_records,'day_total',v_day,'day_limit',v_limit);
end $$;

-- Runs one requested test run per minute, and keeps 60 days of history.
create or replace function api_private.content_rule_preview_tick() returns jsonb
language plpgsql security definer set search_path to 'public','extensions' as $$
declare v_slug text; v_error text; v_result jsonb;
begin
 delete from public.content_rule_runs where started_at<now()-interval '60 days';
 select slug into v_slug from public.content_rule_guards where preview_requested_at is not null
  order by preview_requested_at limit 1 for update skip locked;
 if v_slug is null then return jsonb_build_object('previews',0);end if;
 update public.content_rule_guards set preview_requested_at=null where slug=v_slug;
 begin
  v_result:=api_private.run_content_rule(v_slug,true);
 exception when others then
  v_error:=left(sqlerrm,500);
 end;
 if v_error is not null then
  insert into public.content_rule_runs(slug,kind,error) values(v_slug,'failed',v_error);
  return jsonb_build_object('slug',v_slug,'error',v_error);
 end if;
 return v_result||jsonb_build_object('slug',v_slug);
end $$;

-- Puts a scheduled rule behind the guard. Refuses anything that is not one SELECT.
create or replace function api_private.content_rule_adopt(p_slug text) returns text
language plpgsql security definer set search_path to '' as $$
declare a public.admin_automations; j record; v_prefix text; v_body text; v_new text;
begin
 select * into a from public.admin_automations where slug=p_slug;
 select jobid,command into j from cron.job where jobname=coalesce(a.action->>'jobname',p_slug);
 if a.slug is null or j.jobid is null then return 'not_scheduled';end if;
 if j.command ~ 'run_content_rule' then return 'already';end if;
 if a.action ? 'job' or j.command ~* 'http_post|enqueue' then return 'not_sql';end if;
 v_prefix:=coalesce(substring(j.command from '(?i)^\s*(set\s+statement_timeout\s*(?:=|to)\s*(?:''[^'']*''|\d+)\s*;)\s*'),'');
 v_body:=btrim(substr(ltrim(j.command,E' \n\t'),length(v_prefix)+1),E' \n\t;');
 if v_body ~ ';' or v_body !~* '^select ' then return 'not_one_select';end if;
 insert into public.content_rule_guards(slug,command) values(p_slug,v_body)
  on conflict(slug) do update set command=excluded.command,updated_at=now();
 v_new:=v_prefix||case when v_prefix='' then '' else ' ' end||format('select api_private.run_content_rule(%L);',p_slug);
 if a.action ? 'command' then
  update public.admin_automations set action=jsonb_set(action,'{command}',to_jsonb(v_new)) where slug=p_slug;end if;
 perform cron.alter_job(j.jobid,command=>v_new);
 return 'adopted';
end $$;
create or replace function api_private.content_rule_release(p_slug text) returns text
language plpgsql security definer set search_path to '' as $$
declare a public.admin_automations; j record; g public.content_rule_guards; v_new text;
begin
 select * into g from public.content_rule_guards where slug=p_slug;
 select * into a from public.admin_automations where slug=p_slug;
 select jobid,command into j from cron.job where jobname=coalesce(a.action->>'jobname',p_slug);
 if g.slug is null then return 'not_guarded';end if;
 if j.jobid is not null then
  v_new:=regexp_replace(j.command,'select api_private\.run_content_rule\([^)]*\)',replace(g.command,'\','\\'));
  if a.action ? 'command' then update public.admin_automations set action=jsonb_set(action,'{command}',to_jsonb(v_new)) where slug=p_slug;end if;
  perform cron.alter_job(j.jobid,command=>v_new);
 end if;
 delete from public.content_rule_guards where slug=p_slug;
 return 'released';
end $$;
revoke all on function api_private.content_rule_day_limit(text),api_private.run_content_rule(text,boolean),
 api_private.content_rule_preview_tick(),api_private.content_rule_adopt(text),api_private.content_rule_release(text) from public,anon,authenticated;

create or replace function public.admin_content_rules() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
 if not coalesce(public.has_role_jwt('admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('slug',g.slug,'mode',g.mode,'halted_at',g.halted_at,'max_per_day',g.max_per_day,
   'allowed_until',g.allowed_until,'preview_requested_at',g.preview_requested_at,'learning',g.max_per_day is null and g.adopted_at>now()-interval '7 days',
   'day_limit',api_private.content_rule_day_limit(g.slug),
   'day_total',(select coalesce(sum(r.records),0) from public.content_rule_runs r where r.slug=g.slug and r.kind='live' and r.started_at>now()-interval '24 hours')) order by g.slug),'[]')
  from public.content_rule_guards g);
end $$;
create or replace function public.admin_content_rule_runs(p_slug text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
 if not coalesce(public.has_role_jwt('admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(to_jsonb(r) order by r.started_at desc),'[]') from (
  select * from public.content_rule_runs where slug=p_slug and kind<>'live' order by started_at desc limit 5) r);
end $$;
-- p_action: test (one test run), preview (test runs only), live (apply; after an alarm the next 24 hours are
-- allowed), limit (own daily maximum, null = automatic).
create or replace function public.admin_content_rule_set(p_slug text,p_action text,p_max_per_day integer default null) returns void
language plpgsql security definer set search_path to '' as $$
begin
 if not coalesce(public.has_role_jwt('admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
 update public.content_rule_guards set updated_by=auth.uid(),updated_at=now(),
  preview_requested_at=case when p_action='test' then coalesce(preview_requested_at,now()) else preview_requested_at end,
  allowed_until=case when p_action='live' and mode='halted' then now()+interval '24 hours' else allowed_until end,
  halted_at=case when p_action in('live','preview') then null else halted_at end,
  max_per_day=case when p_action='limit' then p_max_per_day else max_per_day end,
  mode=case when p_action in('live','preview') then p_action else mode end
 where slug=p_slug and p_action in('test','preview','live','limit');
 if not found then raise exception 'Unknown rule or action';end if;
end $$;
revoke all on function public.admin_content_rules(),public.admin_content_rule_runs(text),public.admin_content_rule_set(text,text,integer) from public,anon;
grant execute on function public.admin_content_rules(),public.admin_content_rule_runs(text),public.admin_content_rule_set(text,text,integer) to authenticated,service_role;

create or replace function public.content_rule_signals() returns jsonb
language sql stable security definer set search_path to '' as $$
 select jsonb_build_object('probe_ok',true,'rules',(select count(*) from public.content_rule_guards),
  'halted',(select coalesce(jsonb_agg(jsonb_build_object('slug',slug,'since',halted_at)),'[]') from public.content_rule_guards where mode='halted'),
  -- Someone rescheduled the plain command: the rule runs, but without its guard.
  'unguarded',(select coalesce(jsonb_agg(g.slug),'[]') from public.content_rule_guards g join public.admin_automations a on a.slug=g.slug
    join cron.job j on j.jobname=coalesce(a.action->>'jobname',a.slug) where j.active and j.command !~ 'run_content_rule'))
$$;
revoke all on function public.content_rule_signals() from public,anon,authenticated;
grant execute on function public.content_rule_signals() to service_role;

insert into public.admin_automations(slug,name,description,enabled,trigger,schedule,action,conditions,managed_by)
values('content_rule_preview','Content rule test runs','Runs the test runs that admins request for content rules. A test run changes nothing.',
 true,'{"type":"schedule"}','* * * * *','{"type":"rpc","fn":"content_rule_preview_tick","jobname":"content_rule_preview","command":"select api_private.content_rule_preview_tick();"}','{}','system')
on conflict (slug) do nothing;
select cron.schedule('content_rule_preview','* * * * *','select api_private.content_rule_preview_tick();');

do $adopt$
declare s text; v text;
begin
 foreach s in array array['event_venue_address_link','event_venue_link','event_city_link','event_geo_fill','event_timezone_fill',
  'event_type_reclassify','event_type_title_fill','event_series_tag_fill','event_shared_url_dedup','event_title_variant_dedup',
  'event_source_schedule_recovery','event_auto_archive','event_inherit_moat_from_venue','event_recurrence_horizon','event_venue_photo_fallback',
  'venue_category_reclassify','venue_category_reconcile','venue_closure_decision','venue_coord_snap','venue_nonvenue_flag','venue_premises_dedup',
  'kink_tag_fill','existence_decision_event','existence_decision_marketplace','existence_decision_venue','geo_containment_sweep',
  'city_timezone_fill','city_region_polygon_fill','city_airport_link','news_safe_publish_sweep','marketplace_absent_sweep',
  'marketplace_ownership_apply','personality_auto_promote'] loop
  v:=api_private.content_rule_adopt(s);
  if v<>'adopted' then raise notice 'content rule % : %',s,v;end if;
 end loop;
end $adopt$;
