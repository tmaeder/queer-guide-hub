-- Exercise the live linker without publishing fixtures or committing queue work.
begin;
set local statement_timeout = '90s';
create temporary table auto_link_checks (
  case_name text primary key, event_id uuid not null,
  observance_id uuid not null, expected text not null
) on commit drop;

create function pg_temp.add_observance_case(
  p_case text,p_slug text,p_title text,p_date date,p_description text,
  p_country uuid,p_expected text
) returns uuid language plpgsql as $fn$
declare v_event uuid := gen_random_uuid(); v_obs uuid;
begin
  select id into strict v_obs from public.observances where slug=p_slug and status='published';
  insert into public.events(id,title,slug,event_type,start_date,timezone,description,country_id,is_public,seo_indexable)
  values(v_event,p_title,'obs-auto-verify-20261202-'||v_event,'social',p_date::timestamp at time zone 'UTC','UTC',p_description,p_country,false,false);
  insert into auto_link_checks values(p_case,v_event,v_obs,p_expected);
  return v_event;
end $fn$;

do $seed$
declare r record; v_event uuid; v_parent uuid;
begin
  for r in
    select o.slug,o.name,d.country_id,lower(public.observance_occurrence(o.id,2050,d.country_id)) as starts
    from public.observances o join public.observance_dates d on d.observance_id=o.id
    where o.status='published'
  loop
    perform pg_temp.add_observance_case('published-'||r.slug||'-'||coalesce(r.country_id::text,'global'),r.slug,r.name,r.starts,null,r.country_id,'linked');
  end loop;
  perform pg_temp.add_observance_case('hashtag-spirit','spirit-day','#SpiritDay Concert',
    lower(public.observance_occurrence((select id from public.observances where slug='spirit-day'),2050,null)),null,null,'linked');
  perform pg_temp.add_observance_case('trans-asterisk','transgender-day-of-remembrance','Trans* Day of Remembrance Vigil','2050-11-20',null,null,'linked');
  perform pg_temp.add_observance_case('german-remembrance','transgender-day-of-remembrance','Internationaler Trans-Gedenktag','2050-11-20',null,null,'linked');
  perform pg_temp.add_observance_case('trans-visibility-asterisk','transgender-day-of-visibility','Demo zum Trans* Day of Visibility','2050-03-31',null,null,'linked');
  perform pg_temp.add_observance_case('visibility-night','lesbian-visibility-day','Lesbian Visibility Night','2050-04-24',null,null,'linked');
  perform pg_temp.add_observance_case('worlds-spelling','world-aids-day','Worlds Aids Day Event','2050-12-01',null,null,'linked');
  perform pg_temp.add_observance_case('french-aids','world-aids-day','Journée mondiale de la lutte contre le VIH/SIDA','2050-12-01',null,null,'linked');
  perform pg_temp.add_observance_case('fresh-historical-import','world-aids-day','World AIDS Day Historical Gathering','2011-12-01',null,null,'linked');
  perform pg_temp.add_observance_case('description-only','world-aids-day','Community gathering','2050-12-01','A World AIDS Day observance.',null,'review');
  perform pg_temp.add_observance_case('date-only','world-aids-day','Community gathering','2050-12-01',null,null,'none');
  perform pg_temp.add_observance_case('wrong-date','world-aids-day','World AIDS Day Gathering','2050-07-01',null,null,'review');
  perform pg_temp.add_observance_case('idaho-state','idahobit','Idaho Pride Picnic','2050-05-17',null,null,'none');
  perform pg_temp.add_observance_case('wrong-regional-month','lgbt-history-month','LGBT+ History Month Gathering','2050-10-01',null,
    (select country_id from public.observance_dates where observance_id=(select id from public.observances where slug='lgbt-history-month') and month=2 limit 1),'review');
  v_event := pg_temp.add_observance_case('human-rejection','world-aids-day','World AIDS Day Gathering','2050-12-01',null,null,'rejected');
  insert into public.event_observances(event_id,observance_id,method,status,evidence)
    select v_event,id,'human','rejected','{}'::jsonb from public.observances where slug='world-aids-day';
  v_event := pg_temp.add_observance_case('human-approval','world-aids-day','A separately reviewed gathering','2050-07-01',null,null,'linked');
  insert into public.event_observances(event_id,observance_id,method,status,evidence)
    select v_event,id,'human','linked','{}'::jsonb from public.observances where slug='world-aids-day';
  v_event := pg_temp.add_observance_case('dedicated-source','idahobit','Community solidarity gathering','2050-05-17',null,null,'linked');
  insert into public.event_sources(event_id,source_slug,source_entity_id) values(v_event,'may17',v_event::text);
  v_event := pg_temp.add_observance_case('duplicate','world-aids-day','World AIDS Day Gathering','2050-12-01',null,null,'none');
  select event_id into v_parent from auto_link_checks where case_name='published-world-aids-day-global';
  update public.events set duplicate_of_id=v_parent where id=v_event;
end $seed$;

select public.run_observance_link('full','2050-01-01'::timestamptz);

do $check$
declare r record; actual text;
begin
  for r in select * from auto_link_checks loop
    select status into actual from public.event_observances where event_id=r.event_id and observance_id=r.observance_id;
    if coalesce(actual,'none')<>r.expected then
      raise exception 'Automatic linking regression: %, expected %, got %',r.case_name,r.expected,actual;
    end if;
  end loop;
end $check$;

update public.events set title='Unrelated community gathering'
where id=(select event_id from auto_link_checks where case_name='published-world-aids-day-global');
update public.events set start_date='2050-12-01'::timestamptz
where id=(select event_id from auto_link_checks where case_name='wrong-date');
update public.events set title='Unrelated historical gathering',updated_at=now()
where id=(select event_id from auto_link_checks where case_name='fresh-historical-import');
select public.run_observance_link('full','2050-01-01'::timestamptz);

do $recheck$
begin
  if not exists(select 1 from public.event_observances eo join auto_link_checks c using(event_id,observance_id) where c.case_name='published-world-aids-day-global' and eo.status='review' and eo.method='auto') then
    raise exception 'A retitled auto link was not demoted';
  end if;
  if not exists(select 1 from public.event_observances eo join auto_link_checks c using(event_id,observance_id) where c.case_name='fresh-historical-import' and eo.status='review' and eo.method='auto') then
    raise exception 'A retitled historical auto link was not demoted';
  end if;
  if not exists(select 1 from public.event_observances eo join auto_link_checks c using(event_id,observance_id) where c.case_name='wrong-date' and eo.status='linked' and eo.method='auto') then
    raise exception 'A corrected event date did not promote the review candidate';
  end if;
  if (select count(*) from public.event_observances eo join auto_link_checks c using(event_id,observance_id) where c.case_name in ('human-approval','human-rejection') and eo.method='human' and eo.status=c.expected)<>2 then
    raise exception 'Human decisions were overwritten';
  end if;
  if has_function_privilege('anon','public.run_observance_link(text,timestamptz)','EXECUTE') or has_function_privilege('authenticated','public.run_observance_link(text,timestamptz)','EXECUTE') then
    raise exception 'Public clients must not execute the batch linker';
  end if;
end $recheck$;
select jsonb_build_object('cases',count(*),'linking','passed','retitling_and_rescheduling','passed','human_decisions','preserved') as verification from auto_link_checks;
rollback;
