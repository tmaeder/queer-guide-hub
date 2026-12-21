-- Scan bounded primary-key ranges before evaluating link and suppression rules.
create table public.content_link_scan_progress (
  source_table text primary key check (source_table in ('events','event_sources','venues','organizations','marketplace_brands')),
  after_id uuid
);
alter table public.content_link_scan_progress enable row level security;
revoke all on public.content_link_scan_progress from public,anon,authenticated;
grant select,update on public.content_link_scan_progress to service_role;
create policy content_link_scan_operator on public.content_link_scan_progress
  for all to service_role using (true) with check (true);
insert into public.content_link_scan_progress(source_table)
values ('events'),('event_sources'),('venues'),('organizations'),('marketplace_brands');

create function public.next_content_link_scan()
returns table(entity_type text,entity_id uuid,field text)
language plpgsql set search_path='' as $$
declare
  source record;
  next_id uuid;
  links jsonb;
begin
  for source in
    select p.source_table,p.after_id,
      case p.source_table when 'events' then 'event' when 'venues' then 'venue'
        when 'organizations' then 'organization' when 'marketplace_brands' then 'brand' else 'event_source' end as kind
    from public.content_link_scan_progress p order by p.source_table for update
  loop
    execute format(
      'with page as materialized (
         select t.id from public.%I t where ($1 is null or t.id>$1)
         order by t.id limit 60
       ), due as materialized (
         select p.id, targets.fields
         from page p cross join lateral (
           select array_agg(d.field order by d.field) as fields
           from (
             select l.field from public.content_link_checks_due l
             where l.entity_id=p.id and l.entity_type=$2
             limit 2
           ) d
         ) targets where targets.fields is not null
         order by p.id limit 15
       )
       select case when (select count(*) from due)=15 then (select id from due order by id desc limit 1)
                   else (select id from page order by id desc limit 1) end,
              coalesce((select jsonb_agg(jsonb_build_object(
                ''entity_type'',$2,''entity_id'',due.id,''field'',f.field) order by due.id,f.field)
                from due cross join lateral unnest(due.fields) f(field)),''[]''::jsonb)',
      source.source_table)
      into next_id,links using source.after_id,source.kind;

    update public.content_link_scan_progress p set after_id=next_id where p.source_table=source.source_table;
    return query select result.entity_type,result.entity_id,result.field
      from jsonb_to_recordset(links) result(entity_type text,entity_id uuid,field text);
  end loop;
end;
$$;
revoke all on function public.next_content_link_scan() from public,anon,authenticated;
grant execute on function public.next_content_link_scan() to service_role;
