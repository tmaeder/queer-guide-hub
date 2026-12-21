create table public.content_import_findings (
  entity_table text not null,
  entity_id uuid not null,
  issue text not null,
  candidate_id uuid,
  created_at timestamptz not null default now(),
  primary key(entity_table,entity_id,issue)
);
alter table public.content_import_findings enable row level security;
revoke all on public.content_import_findings from public,anon,authenticated;
grant select on public.content_import_findings to authenticated;
grant select,insert,update on public.content_import_findings to service_role;
create policy content_import_findings_admin on public.content_import_findings for select to authenticated
  using ((select public.has_role_jwt('admin'::public.app_role)));
create policy content_import_findings_worker on public.content_import_findings for all to service_role
  using (true) with check (true);

create function api_private.repair_import_text(p_text text)
returns text language plpgsql immutable strict set search_path='' as $$
declare
  value text := p_text;
  repaired text;
  part text[];
  continuation text := '[ -¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]';
  broken_utf8 text := '([Â-ß]'||continuation||'|[à-ï]'||continuation||'{2}|[ð-ô]'||continuation||'{3})';
begin
  for attempt in 1..2 loop
    exit when value !~ '[ÃÂâðï]';
    begin
      repaired := convert_from(convert_to(value,'WIN1252'),'UTF8');
    exception when character_not_in_repertoire or untranslatable_character then
      repaired := value;
      for part in select distinct matches from regexp_matches(value,broken_utf8,'g') as matches loop
        begin
          repaired := replace(repaired,part[1],convert_from(convert_to(part[1],'WIN1252'),'UTF8'));
        exception when character_not_in_repertoire or untranslatable_character then
          continue;
        end;
      end loop;
    end;
    exit when repaired=value;
    value := repaired;
  end loop;
  return value;
end;
$$;

create function api_private.import_text_issue(p_name text,p_description text)
returns text language sql immutable set search_path='' as $$
  select case when btrim(coalesce(p_name,'')) ~* '^(zz[[:space:]]|test\M|qa\M)' then 'test_record'
    when strpos(coalesce(p_name,'')||coalesce(p_description,''),chr(65533))>0 then 'encoding_replacement'
    else null end;
$$;

create function api_private.mainstream_event_for_review(p_url text,p_evidence text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(public.url_host(p_url) ~ '(^|\.)(ticketmaster\.[a-z.]+|livenation\.com|axs\.com|eventim\.[a-z.]+)$'
    and coalesce(p_evidence,'') !~* 'lgbt|\m(queer|pride|csd|gay|lesbian|drag|transgender|bisexual|intersex|nonbinary)\M',false);
$$;

create function api_private.check_location_content_write()
returns trigger language plpgsql set search_path='' as $$
declare
  payload jsonb := to_jsonb(new);
  name_field text := case tg_table_name when 'events' then 'title' when 'marketplace_brands' then 'display_name' else 'name' end;
  description_field text := case when tg_table_name='marketplace_brands' then 'story' else 'description' end;
  cleaned_name text;
  cleaned_description text;
  issue text;
begin
  cleaned_name := api_private.repair_import_text(payload->>name_field);
  cleaned_description := api_private.repair_import_text(payload->>description_field);
  issue := api_private.import_text_issue(cleaned_name,cleaned_description);
  if issue is not null then raise exception 'Content validation rejected %',issue using errcode='23514'; end if;
  payload := payload || jsonb_build_object(name_field,cleaned_name);
  if payload ? description_field then
    payload := payload || jsonb_build_object(description_field,cleaned_description);
  end if;
  new := jsonb_populate_record(new,payload);
  return new;
end;
$$;

create trigger a1_location_content_validation before insert or update of title,description on public.events
  for each row execute function api_private.check_location_content_write();
create trigger a1_location_content_validation before insert or update of name,description on public.venues
  for each row execute function api_private.check_location_content_write();
create trigger a1_location_content_validation before insert or update of name,description on public.organizations
  for each row execute function api_private.check_location_content_write();
create trigger a1_location_content_validation before insert or update of display_name,story on public.marketplace_brands
  for each row execute function api_private.check_location_content_write();

create function api_private.validate_location_staging()
returns trigger language plpgsql set search_path='' as $$
declare
  original jsonb := new.normalized_data;
  title text;
  description text;
  key text;
  issue text;
begin
  if original is null or not coalesce(
    new.target_table in ('events','venues','organizations','marketplace_brands')
      or new.entity_type in ('event','venue','organization','marketplace_brand'),false
  ) then return new; end if;

  foreach key in array array['name','title','display_name','description','story'] loop
    if original ? key then
      new.normalized_data := jsonb_set(new.normalized_data,array[key],
        coalesce(to_jsonb(api_private.repair_import_text(original->>key)),'null'::jsonb));
    end if;
  end loop;
  title := coalesce(new.normalized_data->>'name',new.normalized_data->>'title',new.normalized_data->>'display_name');
  description := coalesce(new.normalized_data->>'description',new.normalized_data->>'story');
  issue := api_private.import_text_issue(title,description);
  if issue is not null then
    new.disposition := 'rejected';
    new.error_message := 'Content validation rejected ' || issue;
  end if;
  return new;
end;
$$;

create function api_private.flag_location_staging_relevance()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  normalized jsonb := new.normalized_data;
begin
  if (new.target_table='events' or new.entity_type='event') and new.disposition is distinct from 'rejected'
    and api_private.mainstream_event_for_review(
      coalesce(normalized#>>'{metadata,ticket_url}',normalized#>>'{metadata,website}',
               normalized#>>'{metadata,url}',normalized#>>'{urls,0}'),
      concat_ws(' ',normalized->>'name',normalized->>'title',normalized->>'description',normalized->>'tags')
    ) then
    insert into public.content_import_findings(entity_table,entity_id,issue)
      values ('ingestion_staging',new.id,'relevance_review') on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke all on function api_private.flag_location_staging_relevance() from public,anon,authenticated;

create trigger a1_location_staging_validation before insert or update of normalized_data on public.ingestion_staging
  for each row execute function api_private.validate_location_staging();
create trigger z_location_staging_relevance after insert or update of normalized_data on public.ingestion_staging
  for each row execute function api_private.flag_location_staging_relevance();

create function api_private.flag_location_event_relevance()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if api_private.mainstream_event_for_review(coalesce(new.ticket_url,new.website),
      concat_ws(' ',new.title,new.description,to_jsonb(new)->>'tags')) then
    insert into public.content_import_findings(entity_table,entity_id,issue)
      values ('events',new.id,'relevance_review') on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke all on function api_private.flag_location_event_relevance() from public,anon,authenticated;
create trigger z_location_event_relevance after insert or update of title,description,ticket_url,website
  on public.events for each row execute function api_private.flag_location_event_relevance();

create function api_private.location_merge_candidate(p_table text,p_id uuid,p_url text)
returns uuid language plpgsql stable set search_path='' as $$
declare other_id uuid;
begin
  if nullif(p_url,'') is null then return null; end if;
  if p_table='events' then
    select other.id into other_id from public.events e
    join public.event_sources s on s.source_url is not null and public.strip_content_url_tracking(s.source_url)=p_url and s.event_id<>e.id
    join public.events other on other.id=s.event_id
    where e.id=p_id and other.duplicate_of_id is null and other.start_date=e.start_date
      and lower(regexp_replace(btrim(other.title),'[[:space:]]+',' ','g'))
        =lower(regexp_replace(btrim(e.title),'[[:space:]]+',' ','g'))
    order by other.id limit 1;
  elsif p_table='venues' then
    select other.id into other_id from public.venues v
    join public.venue_sources s on s.source_url is not null and public.strip_content_url_tracking(s.source_url)=p_url and s.venue_id<>v.id
    join public.venues other on other.id=s.venue_id
    where v.id=p_id and other.duplicate_of_id is null
      and lower(regexp_replace(btrim(other.name),'[[:space:]]+',' ','g'))
        =lower(regexp_replace(btrim(v.name),'[[:space:]]+',' ','g'))
    order by other.id limit 1;
  end if;
  return other_id;
end;
$$;
revoke all on function api_private.location_merge_candidate(text,uuid,text) from public,anon,authenticated;
grant execute on function api_private.location_merge_candidate(text,uuid,text) to service_role;

create function api_private.flag_location_source_duplicate()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  content_table text := case when tg_table_name='event_sources' then 'events' else 'venues' end;
  current_id uuid;
  other_id uuid;
begin
  if tg_table_name='event_sources' then
    current_id := new.event_id;
  else
    current_id := new.venue_id;
  end if;
  other_id := api_private.location_merge_candidate(content_table,current_id,public.strip_content_url_tracking(new.source_url));
  if other_id is not null then
    insert into public.content_import_findings(entity_table,entity_id,issue,candidate_id)
      values(content_table,current_id,'merge_suggestion',other_id)
      on conflict(entity_table,entity_id,issue) do update set candidate_id=excluded.candidate_id;
  end if;
  return null;
end;
$$;
revoke all on function api_private.flag_location_source_duplicate() from public,anon,authenticated;

create index if not exists event_sources_validation_url_idx on public.event_sources(public.strip_content_url_tracking(source_url)) where source_url is not null;
create index if not exists venue_sources_validation_url_idx on public.venue_sources(public.strip_content_url_tracking(source_url)) where source_url is not null;
create trigger z_location_duplicate_review after insert or update of source_url on public.event_sources
  for each row execute function api_private.flag_location_source_duplicate();
create trigger z_location_duplicate_review after insert or update of source_url on public.venue_sources
  for each row execute function api_private.flag_location_source_duplicate();

create function public.preview_location_import_cleanup(p_table text,p_after uuid default null,p_limit integer default 250)
returns table(id uuid,fingerprint text,issue text)
language plpgsql stable set search_path='' as $$
declare name_field text; description_field text;
begin
  if p_table is null or p_table not in ('events','venues','organizations','marketplace_brands') then raise exception 'Unknown content table'; end if;
  name_field := case p_table when 'events' then 'title' when 'marketplace_brands' then 'display_name' else 'name' end;
  description_field := case when p_table='marketplace_brands' then 'story' else 'description' end;
  return query execute format(
    'select t.id,md5(jsonb_build_array(t.%1$I,t.%3$I)::text),
       coalesce(api_private.import_text_issue(api_private.repair_import_text(t.%1$I),
         api_private.repair_import_text(t.%3$I)),''mojibake'')
     from public.%2$I t where ($1 is null or t.id>$1)
       and (api_private.import_text_issue(api_private.repair_import_text(t.%1$I),
         api_private.repair_import_text(t.%3$I)) is not null
         or api_private.repair_import_text(t.%1$I) is distinct from t.%1$I
         or api_private.repair_import_text(t.%3$I) is distinct from t.%3$I)
     order by t.id limit $2',name_field,p_table,description_field)
    using p_after,greatest(1,least(coalesce(p_limit,250),10000));
end;
$$;

create function public.apply_location_import_cleanup(p_table text,p_id uuid,p_fingerprint text,p_apply boolean default false)
returns text language plpgsql set search_path='' as $$
declare payload jsonb; name_field text; description_field text; issue text; fingerprint text;
begin
  if p_apply is distinct from true then return 'preview_only'; end if;
  if p_table is null or p_table not in ('events','venues','organizations','marketplace_brands') then raise exception 'Unknown content table'; end if;
  name_field := case p_table when 'events' then 'title' when 'marketplace_brands' then 'display_name' else 'name' end;
  description_field := case when p_table='marketplace_brands' then 'story' else 'description' end;
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',p_table) into payload using p_id;
  fingerprint := md5(jsonb_build_array(payload->>name_field,payload->>description_field)::text);
  if payload is null or p_fingerprint is distinct from fingerprint then return 'stale'; end if;
  issue := api_private.import_text_issue(api_private.repair_import_text(payload->>name_field),
    api_private.repair_import_text(payload->>description_field));
  if issue is not null then
    insert into public.content_import_findings(entity_table,entity_id,issue)
      values(p_table,p_id,issue) on conflict do nothing;
    return 'review';
  end if;
  execute format('update public.%I set %I=api_private.repair_import_text(%I),
    %I=api_private.repair_import_text(%I) where id=$1',p_table,name_field,name_field,description_field,description_field)
    using p_id;
  return 'cleaned';
end;
$$;

revoke all on function public.preview_location_import_cleanup(text,uuid,integer),public.apply_location_import_cleanup(text,uuid,text,boolean)
  from public,anon,authenticated;
grant execute on function public.preview_location_import_cleanup(text,uuid,integer),public.apply_location_import_cleanup(text,uuid,text,boolean)
  to service_role;

create function public.preview_historical_import_findings(p_table text,p_after uuid default null,p_limit integer default 250)
returns table(id uuid,issue text,candidate_id uuid)
language plpgsql stable set search_path='' as $$
declare source_table text; id_column text;
begin
  case p_table
    when 'events' then source_table := 'event_sources'; id_column := 'event_id';
    when 'venues' then source_table := 'venue_sources'; id_column := 'venue_id';
    else raise exception 'Unknown source table';
  end case;
  return query execute format(
    'with candidates as materialized (
       select t.id from public.%1$I t where t.duplicate_of_id is null
         and ($1 is null or t.id>$1)
       order by t.id limit $2
     )
     select c.id,''merge_suggestion''::text,d.id
     from candidates c cross join lateral (
       select m.id from public.%2$I s
       cross join lateral api_private.location_merge_candidate($3,c.id,public.strip_content_url_tracking(s.source_url)) m(id)
       where s.%3$I=c.id and m.id is not null
       order by m.id limit 1
     ) d
     union all
     select c.id,''relevance_review''::text,null::uuid
     from candidates c join public.events e on e.id=c.id and $3=''events''
     where api_private.mainstream_event_for_review(coalesce(e.ticket_url,e.website),
       concat_ws('' '',e.title,e.description,to_jsonb(e)->>''tags''))
     union all
     select c.id,''cursor''::text,null::uuid from (select id from candidates order by id desc limit 1) c
     order by 1,2',
    p_table,source_table,id_column)
    using p_after,greatest(1,least(coalesce(p_limit,250),1000)),p_table;
end;
$$;

create function public.apply_historical_import_findings(p_table text,p_rows jsonb,p_apply boolean default false)
returns integer language plpgsql set search_path='' as $$
declare suggested record; still_valid boolean; changed integer:=0; affected integer;
begin
  if p_apply is distinct from true then return 0; end if;
  if p_table is null or p_table not in ('events','venues') then raise exception 'Unknown content table'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>250 then
    raise exception 'Expected up to 250 reviewed findings';
  end if;
  for suggested in select * from jsonb_to_recordset(p_rows) as r(id uuid,issue text,candidate_id uuid) loop
    if suggested.issue='relevance_review' and p_table='events' and suggested.candidate_id is null then
      select exists(select 1 from public.events e where e.id=suggested.id and e.duplicate_of_id is null
        and api_private.mainstream_event_for_review(coalesce(e.ticket_url,e.website),
          concat_ws(' ',e.title,e.description,to_jsonb(e)->>'tags'))) into still_valid;
    elsif suggested.issue='merge_suggestion' and suggested.candidate_id is not null then
      execute format(
        'select exists(select 1 from public.%I s where s.%I=$1 and
          api_private.location_merge_candidate($2,$1,public.strip_content_url_tracking(s.source_url))=$3)',
        case when p_table='events' then 'event_sources' else 'venue_sources' end,
        case when p_table='events' then 'event_id' else 'venue_id' end)
        into still_valid using suggested.id,p_table,suggested.candidate_id;
    else
      still_valid := false;
    end if;
    if still_valid then
      insert into public.content_import_findings(entity_table,entity_id,issue,candidate_id)
      values(p_table,suggested.id,suggested.issue,suggested.candidate_id)
      on conflict(entity_table,entity_id,issue) do nothing;
      get diagnostics affected=row_count;
      changed:=changed+affected;
    end if;
  end loop;
  return changed;
end;
$$;
revoke all on function public.preview_historical_import_findings(text,uuid,integer),
  public.apply_historical_import_findings(text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.preview_historical_import_findings(text,uuid,integer),
  public.apply_historical_import_findings(text,jsonb,boolean) to service_role;
