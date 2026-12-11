-- Recovered verbatim from the live migration ledger; already applied to production.

create function api_private.same_venue_premises(a jsonb,b jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare sa text:=public.dedup_street_key(a->>'address');sb text:=public.dedup_street_key(b->>'address');
 ha text:=public.dedup_house_number(a->>'address');hb text:=public.dedup_house_number(b->>'address');ua text;ub text;
begin
 if ha is null or hb is null or ha<>hb or least(length(sa),length(sb))<6 then return false; end if;
 ua:=(regexp_match(public.normalize_name(a->>'address'),'\m(?:suite|unit|floor|apt|apartment|room|local)\s+([a-z0-9-]+)'))[1];
 ub:=(regexp_match(public.normalize_name(b->>'address'),'\m(?:suite|unit|floor|apt|apartment|room|local)\s+([a-z0-9-]+)'))[1];
 if ua is not null and ub is not null and ua<>ub then return false; end if;
 return sa=sb or position(sa in sb)>0 or position(sb in sa)>0;
end $$;
revoke all on function api_private.same_venue_premises(jsonb,jsonb) from public,anon,authenticated;

create function api_private.venue_source_shell_matches(a jsonb,b jsonb) returns boolean language sql stable set search_path='' as $$
 select coalesce(api_private.provider_identity_key(a->>'data_source')='spartacus'
 and api_private.provider_identity_key(b->>'data_source')='spartacus'
 and a->>'city_id'=b->>'city_id' and a->>'country_id' is not distinct from b->>'country_id'
 and public.dedup_despace(a->>'name')=public.dedup_despace(b->>'name')
 and coalesce(a->>'external_id','') like 'spartacus:%' and coalesce(b->>'external_id','') ~ '^[0-9]+$'
 and nullif(a->>'website','') is null and nullif(a->>'phone','') is null
 and (coalesce((a->>'substance')::int,0)=0 or (a->>'substance' is null and length(coalesce(a->>'description',''))<=60))
 and (nullif(a->>'address','') is null or public.dedup_despace(a->>'address')=public.dedup_despace(a->>'name'))
 and (select count(*) from api_private.content_identity_cache c where c.entity_type='venue' and c.city_id=(a->>'city_id')::uuid
  and c.name_key=public.dedup_despace(a->>'name') and c.source_slug='spartacus' and c.source_entity_id ~ '^[0-9]+$')=1,false)
$$;
revoke all on function api_private.venue_source_shell_matches(jsonb,jsonb) from public,anon,authenticated;

create function api_private.venue_pair_auto_eligible(keep_id uuid,drop_id uuid,reason text) returns boolean language plpgsql stable set search_path='' as $$
declare a jsonb;b jsonb;gid text;
begin
 select document into a from api_private.content_identity_cache where entity_type='venue' and entity_id=keep_id;
 select document into b from api_private.content_identity_cache where entity_type='venue' and entity_id=drop_id;
 if a is null or b is null or a->>'country_id' is distinct from b->>'country_id' then return false; end if;
 gid:=nullif(a#>>'{platform_ids,google}','');
 if gid is not null and gid=b#>>'{platform_ids,google}' then return true; end if;
 if a->>'city_id' is null or a->>'city_id' is distinct from b->>'city_id' then return false; end if;
 if nullif(a#>>'{platform_ids,google}','') is not null and nullif(b#>>'{platform_ids,google}','') is not null and a#>>'{platform_ids,google}'<>b#>>'{platform_ids,google}' then return false; end if;
 if nullif(a->>'phone_e164','') is not null and nullif(b->>'phone_e164','') is not null and a->>'phone_e164'<>b->>'phone_e164' then return false; end if;
 return api_private.same_venue_premises(a,b) or api_private.venue_source_shell_matches(a,b) or api_private.venue_source_shell_matches(b,a);
end $$;
revoke all on function api_private.venue_pair_auto_eligible(uuid,uuid,text) from public,anon,authenticated;

alter table public.dedup_review_queue add column decision_kind text not null default 'inconclusive'
 check(decision_kind in ('human_distinct','machine_distinct','inconclusive','confirmed_duplicate')),
 add column evidence_fingerprint text, add column decision_history jsonb not null default '[]';
create function api_private.dedup_pair_fingerprint(kind text,a uuid,b uuid) returns text language sql stable set search_path='' as $$
 select encode(extensions.digest(coalesce(jsonb_agg((document-'quality_score'-'is_featured'-'created_at') order by entity_id)::text,'missing'),'sha256'),'hex')
 from api_private.content_identity_cache where entity_type=kind and entity_id in (a,b)
$$;
revoke all on function api_private.dedup_pair_fingerprint(text,uuid,uuid) from public,anon,authenticated;
create function api_private.record_dedup_evidence() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' and OLD.status is distinct from NEW.status then
  NEW.decision_history:=coalesce(OLD.decision_history,'[]')||jsonb_build_array(jsonb_build_object(
   'status',OLD.status,'note',OLD.reviewer_note,'reviewer_id',OLD.reviewer_id,'at',OLD.reviewed_at,
   'kind',OLD.decision_kind,'evidence_fingerprint',OLD.evidence_fingerprint));
 end if;
 if NEW.status='rejected' then
  NEW.decision_kind:=case when NEW.reviewer_id is not null or coalesce(NEW.reviewer_note,'') ~* 'manual-distinct|owner-directed-review|separate showtimes|different branches|human-distinct'
    then 'human_distinct' when coalesce(NEW.reviewer_note,'') like 'auto-distinct:%' then 'machine_distinct' else 'inconclusive' end;
 elsif NEW.status='approved' then NEW.decision_kind:='confirmed_duplicate'; end if;
 if NEW.entity_type in ('event','venue') and (TG_OP='INSERT' or NEW.status in ('rejected','approved')) then
  NEW.evidence_fingerprint:=api_private.dedup_pair_fingerprint(NEW.entity_type,NEW.keep_id,NEW.drop_id);
 end if;
 return NEW;
end $$;
revoke all on function api_private.record_dedup_evidence() from public,anon,authenticated;
create trigger dedup_decision_evidence before insert or update of status on public.dedup_review_queue
 for each row execute function api_private.record_dedup_evidence();
update public.dedup_review_queue set decision_kind=case
 when reviewer_id is not null or coalesce(reviewer_note,'') ~* 'manual-distinct|owner-directed-review|separate showtimes|different branches|human-distinct' then 'human_distinct'
 when coalesce(reviewer_note,'') like 'auto-distinct:%' then 'machine_distinct' else 'inconclusive' end
 where status='rejected';

create function api_private.dedup_pair_blocked(kind text,a uuid,b uuid) returns boolean language plpgsql set search_path='' as $$
declare q public.dedup_review_queue; fingerprint text;
begin
 select * into q from public.dedup_review_queue where entity_type=kind and status='rejected'
 and least(keep_id,drop_id)=least(a,b) and greatest(keep_id,drop_id)=greatest(a,b) limit 1;
 if not found then return false; end if;
 if kind not in ('event','venue') or q.decision_kind='human_distinct' then return true; end if;
 fingerprint:=api_private.dedup_pair_fingerprint(kind,a,b);
 if q.evidence_fingerprint is not distinct from fingerprint then return true; end if;
 update public.dedup_review_queue set status='open',evidence_fingerprint=fingerprint where id=q.id;
 return false;
end $$;
revoke all on function api_private.dedup_pair_blocked(text,uuid,uuid) from public,anon,authenticated;

create table api_private.event_verified_title_aliases (
 city_id uuid not null, venue_key text not null, a_key text not null,b_key text not null,
 source_audit_id uuid not null references public.entity_merge_audit(id),
 primary key(city_id,venue_key,a_key,b_key),check(a_key<b_key)
);
alter table api_private.event_verified_title_aliases enable row level security;
revoke all on api_private.event_verified_title_aliases from public,anon,authenticated;

create function api_private.learn_event_title_alias() returns trigger language plpgsql security definer set search_path='' as $$
declare a public.events; b public.events; ak text; bk text; vk text;
begin
 if NEW.entity_type<>'event' or NEW.undone_at is not null then return NEW; end if;
 if NEW.actor is null and NEW.details->>'review_evidence' is null then return NEW; end if;
 select * into a from public.events where id=NEW.keep_id;
 select * into b from public.events where id=NEW.drop_id;
 if a.city_id is null or a.city_id is distinct from b.city_id or a.start_date is distinct from b.start_date
  or a.parent_event_id=b.id or b.parent_event_id=a.id then return NEW; end if;
 vk:=coalesce(a.venue_id::text,b.venue_id::text,nullif(public.dedup_despace(coalesce(a.venue_name,b.venue_name)),''));
 if vk is null then return NEW; end if;
 ak:=public.dedup_despace(a.title);bk:=public.dedup_despace(b.title);
 if ak=bk or least(length(ak),length(bk))<5 or greatest(length(ak),length(bk))>500 then return NEW; end if;
 insert into api_private.event_verified_title_aliases values(a.city_id,vk,least(ak,bk),greatest(ak,bk),NEW.id) on conflict do nothing;
 return NEW;
end $$;
revoke all on function api_private.learn_event_title_alias() from public,anon,authenticated;
create trigger learn_verified_title_alias after insert or update of details on public.entity_merge_audit
 for each row execute function api_private.learn_event_title_alias();
-- Backfill only owner-reviewed evidence. An undone or unreviewed automatic merge cannot teach an alias.
insert into api_private.event_verified_title_aliases
select distinct on (a.city_id,coalesce(a.venue_id::text,b.venue_id::text,nullif(public.dedup_despace(coalesce(a.venue_name,b.venue_name)),'')),least(public.dedup_despace(a.title),public.dedup_despace(b.title)),greatest(public.dedup_despace(a.title),public.dedup_despace(b.title)))
 a.city_id,coalesce(a.venue_id::text,b.venue_id::text,nullif(public.dedup_despace(coalesce(a.venue_name,b.venue_name)),'')),
 least(public.dedup_despace(a.title),public.dedup_despace(b.title)),greatest(public.dedup_despace(a.title),public.dedup_despace(b.title)),m.id
from public.entity_merge_audit m join public.events a on a.id=m.keep_id join public.events b on b.id=m.drop_id
where m.entity_type='event' and m.undone_at is null and (m.actor is not null or m.details->>'review_evidence' is not null)
 and a.city_id=b.city_id and a.start_date=b.start_date and a.parent_event_id is distinct from b.id and b.parent_event_id is distinct from a.id
 and coalesce(a.venue_id::text,b.venue_id::text,nullif(public.dedup_despace(coalesce(a.venue_name,b.venue_name)),'')) is not null
 and public.dedup_despace(a.title)<>public.dedup_despace(b.title)
 and least(length(public.dedup_despace(a.title)),length(public.dedup_despace(b.title)))>=5
 and greatest(length(public.dedup_despace(a.title)),length(public.dedup_despace(b.title)))<=500 on conflict do nothing;
CREATE OR REPLACE FUNCTION api_private.event_identity_reason_base_20261211(a jsonb, b jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  sa timestamptz := (a->>'start_date')::timestamptz;
  sb timestamptz := (b->>'start_date')::timestamptz;
  ea timestamptz := (a->>'end_date')::timestamptz;
  eb timestamptz := (b->>'end_date')::timestamptz;
  multi boolean; same_place boolean; exact_name boolean := false; subset_name boolean := false;
  keys_a jsonb; keys_b jsonb; ka text[]; kb text[]; ya text[]; yb text[]; ca text[]; cb text[];
  subtypes text[] := array['black','trans','transgender','lesbian','dyke','bear','leather','youth','winter','summer','village'];
  festival_like boolean; venue_conflict boolean;
  full_range boolean; contained boolean; overlap_ratio numeric;
begin
  if sa is null or sb is null then return null; end if;
  -- Programme structure and conflicting editions are explicit vetoes.
  if nullif(a->>'parent_event_id','') is not null or nullif(b->>'parent_event_id','') is not null then return null; end if;
  if nullif(a->>'edition','') is not null and nullif(b->>'edition','') is not null
     and public.normalize_name(a->>'edition') <> public.normalize_name(b->>'edition') then return null; end if;
  select array_agg(x[1] order by x[1]) into ya from regexp_matches(a->>'title', '\m((19|20)[0-9]{2})\M','g') x;
  select array_agg(x[1] order by x[1]) into yb from regexp_matches(b->>'title', '\m((19|20)[0-9]{2})\M','g') x;
  if ya is not null and yb is not null and ya <> yb then return null; end if;
  if nullif(a->>'country_id','') is not null and nullif(b->>'country_id','') is not null
     and a->>'country_id' <> b->>'country_id' then return null; end if;
  if nullif(a->>'country','') is not null and nullif(b->>'country','') is not null
     and public.normalize_name(a->>'country') <> public.normalize_name(b->>'country') then return null; end if;
  if nullif(a->>'city_id','') is not null and nullif(b->>'city_id','') is not null then
    same_place := a->>'city_id' = b->>'city_id';
  else
    same_place := nullif(public.normalize_name(a->>'city'),'') is not null
      and public.normalize_name(a->>'city') = public.normalize_name(b->>'city')
      and ((nullif(a->>'country_id','') is not null and a->>'country_id' = b->>'country_id')
        or (nullif(a->>'country','') is not null and lower(a->>'country') = lower(b->>'country')));
  end if;
  if not coalesce(same_place,false) then return null; end if;
  multi := coalesce(ea-sa between interval '20 hours' and interval '31 days'
    and eb-sb between interval '20 hours' and interval '31 days', false);
  -- Never discard pre-party/show/session names to manufacture a festival identity.
  if multi and (public.normalize_name(a->>'title') ~ '\m(pre|opening|closing|workshop|social|session|concert|show|presents|supports|hosted|dj|at)\M'
    or public.normalize_name(b->>'title') ~ '\m(pre|opening|closing|workshop|social|session|concert|show|presents|supports|hosted|dj|at)\M'
    or a->>'title' like '%@%' or b->>'title' like '%@%') then return null; end if;
  if multi then
    if sa >= eb or sb >= ea then return null; end if;
  elsif sa <> sb then return null;
  end if;
  ca := case when a ? 'tokens_short' then array(select jsonb_array_elements_text(a->case when multi then 'tokens_multi' else 'tokens_short' end))
    else api_private.event_name_tokens(a->>'title',a->>'city',multi) end;
  cb := case when b ? 'tokens_short' then array(select jsonb_array_elements_text(b->case when multi then 'tokens_multi' else 'tokens_short' end))
    else api_private.event_name_tokens(b->>'title',b->>'city',multi) end;
  keys_a := a->case when multi then 'identity_keys_multi' else 'identity_keys_short' end;
  keys_b := b->case when multi then 'identity_keys_multi' else 'identity_keys_short' end;
  if keys_a is null then
    select jsonb_agg(to_jsonb(api_private.event_name_tokens(t,a->>'city',multi))) into keys_a
      from (select a->>'title' t union select jsonb_array_elements_text(coalesce(a->'aliases','[]'))) titles;
  end if;
  if keys_b is null then
    select jsonb_agg(to_jsonb(api_private.event_name_tokens(t,b->>'city',multi))) into keys_b
      from (select b->>'title' t union select jsonb_array_elements_text(coalesce(b->'aliases','[]'))) titles;
  end if;
  for ka in select array(select jsonb_array_elements_text(k)) from jsonb_array_elements(keys_a) k loop
    for kb in select array(select jsonb_array_elements_text(k)) from jsonb_array_elements(keys_b) k loop
      if cardinality(ka)=0 or cardinality(kb)=0 then continue; end if;
      -- Earlier merges can contain mistakes. An alias may abbreviate a canonical
      -- title, but may never introduce a separately named party into its identity.
      if not (ca @> ka) or not (cb @> kb) then continue; end if;
      if exists(select 1 from unnest(ca) t where t=any(subtypes) and not t=any(ka))
        or exists(select 1 from unnest(cb) t where t=any(subtypes) and not t=any(kb)) then continue; end if;
      if ka=kb then exact_name := true; end if;
      if (ka @> kb or kb @> ka) and exists (
        select 1 from unnest(ka) t where t=any(kb) and length(t)>=5
          and t <> all(array['pride','leather','carnival','music','dance','film','easter','festival','weekend'])
      ) then subset_name := true; end if;
    end loop;
  end loop;
  if not exact_name and not subset_name then return null; end if;
  if multi then
    festival_like := coalesce(a->>'event_type' in ('pride','festival') or b->>'event_type' in ('pride','festival')
      or nullif(a->>'festival_id','') is not null or nullif(b->>'festival_id','') is not null
      or public.normalize_name(a->>'title') ~ '\m(festival|pride|carnival)\M|mardi gras'
      or public.normalize_name(b->>'title') ~ '\m(festival|pride|carnival)\M|mardi gras',false);
    venue_conflict := coalesce((nullif(a->>'venue_id','') is not null and nullif(b->>'venue_id','') is not null and a->>'venue_id'<>b->>'venue_id')
      or (nullif(public.normalize_name(a->>'venue_name'),'') is not null and nullif(public.normalize_name(b->>'venue_name'),'') is not null
          and public.normalize_name(a->>'venue_name')<>public.normalize_name(b->>'venue_name')),false);
    -- Recurring classes and venue offers can span weeks in imported calendars.
    -- Their date containment is not evidence of a shared festival identity.
    if not festival_like then return 'event_identity_review'; end if;
    if venue_conflict and not (a->>'event_type' in ('pride','festival') or b->>'event_type' in ('pride','festival'))
      and nullif(a->>'festival_id','') is null and nullif(b->>'festival_id','') is null then
      return 'event_identity_review';
    end if;
    full_range := (sa at time zone 'UTC')::date = (sb at time zone 'UTC')::date
      and (ea at time zone 'UTC')::date = (eb at time zone 'UTC')::date;
    contained := (sa <= sb and ea >= eb) or (sb <= sa and eb >= ea);
    overlap_ratio := extract(epoch from least(ea,eb)-greatest(sa,sb)) / greatest(extract(epoch from ea-sa),extract(epoch from eb-sb));
    if exact_name and ((contained and overlap_ratio>=0.5) or full_range) then
      return 'festival_identity_range';
    end if;
    return 'festival_identity_review';
  end if;
  if not exact_name then return null; end if;
  if nullif(a->>'venue_id','') is not null and nullif(b->>'venue_id','') is not null
     and a->>'venue_id' <> b->>'venue_id' then return 'event_identity_review'; end if;
  if nullif(public.normalize_name(a->>'venue_name'),'') is not null and nullif(public.normalize_name(b->>'venue_name'),'') is not null
     and public.normalize_name(a->>'venue_name') <> public.normalize_name(b->>'venue_name') then return 'event_identity_review'; end if;
  if (sa at time zone 'UTC')::time <> time '00:00:00'
     or (nullif(a->>'venue_id','') is not null and a->>'venue_id'=b->>'venue_id') then return 'event_identity_instant'; end if;
  return 'event_identity_review';
end $function$
;

revoke all on function api_private.event_identity_reason_base_20261211(jsonb,jsonb) from public,anon,authenticated;
create or replace function api_private.event_identity_reason(a jsonb,b jsonb) returns text
language plpgsql stable set search_path='' as $$
declare answer text; same_venue boolean; ak text;bk text;vk text;prefix_match boolean;
begin
 -- Hard vetoes apply to every extension, including learned aliases.
 if api_private.event_identity_conflicts(a,b) then return null; end if;
 if a->>'parent_event_id'=b->>'id' or b->>'parent_event_id'=a->>'id' then return null; end if;
 if (nullif(a->>'parent_event_id','') is not null and nullif(b->>'parent_event_id','') is not null
   and a->>'parent_event_id'<>b->>'parent_event_id') then return null; end if;
 if coalesce(a->>'date_status','') in ('unknown','cancelled') or coalesce(b->>'date_status','') in ('unknown','cancelled') then return null; end if;
 answer:=api_private.event_identity_reason_base_20261211(a,b);
 if answer in ('event_identity_instant','festival_identity_range') then return answer; end if;
 if a->>'city_id' is null or a->>'city_id' is distinct from b->>'city_id'
  or (a->>'start_date')::timestamptz is distinct from (b->>'start_date')::timestamptz
  or (a->>'start_date')::timestamptz is null
  or ((a->>'start_date')::timestamptz at time zone 'UTC')::time=time '00:00:00' then return answer; end if;
 if coalesce(a->>'title','')||' '||coalesce(b->>'title','') ~* '\m(vip|package|upgrade|pass|addon|preparty|afterparty)\M|meet.{0,5}greet|not an admission|pre.show' then return answer; end if;
 same_venue:=coalesce((a->>'venue_id' is not null and a->>'venue_id'=b->>'venue_id')
  or (nullif(public.dedup_despace(a->>'venue_name'),'') is not null and public.dedup_despace(a->>'venue_name')=public.dedup_despace(b->>'venue_name')),false);
 if not same_venue then return answer; end if;
 ak:=public.dedup_despace(a->>'title');bk:=public.dedup_despace(b->>'title');
 vk:=coalesce(a->>'venue_id',b->>'venue_id',nullif(public.dedup_despace(coalesce(a->>'venue_name',b->>'venue_name')),''));
 if exists(select 1 from api_private.event_verified_title_aliases v join public.entity_merge_audit m on m.id=v.source_audit_id
  where v.city_id=(a->>'city_id')::uuid and v.venue_key=vk and v.a_key=least(ak,bk) and v.b_key=greatest(ak,bk)
   and m.undone_at is null) then return 'event_verified_alias'; end if;
 prefix_match:=public.dedup_despace(regexp_replace(a->>'title','^(queerfilmfest(ival)?|filmfestival)\s*:\s*','','i'))=bk
   or public.dedup_despace(regexp_replace(b->>'title','^(queerfilmfest(ival)?|filmfestival)\s*:\s*','','i'))=ak;
 if prefix_match and ak<>bk then return 'event_verified_alias'; end if;
 if least(length(ak),length(bk))>=8 and (position(ak in bk)>0 or position(bk in ak)>0) then return 'event_identity_review'; end if;
 return answer;
end $$;

create function api_private.lock_content_identity(kind text,d jsonb) returns void language plpgsql set search_path='' as $$
begin
 -- Source lock first, then occurrence/place lock. All import and direct-insert paths share this order.
 if nullif(d->>'external_id','') is not null and coalesce(d->>'data_source','unknown')<>'unknown' and coalesce(d->>'external_id','') !~ '^[a-zA-Z_-]+:[^:]+:[^:]+$' then
  perform pg_advisory_xact_lock(hashtextextended(kind||':source:'||api_private.provider_identity_key(d->>'data_source')||':'||btrim(d->>'external_id'),81211));
 end if;
 if nullif(d->>'city_id','') is not null then
  perform pg_advisory_xact_lock(hashtextextended(kind||':place:'|| (d->>'city_id')||':'||
   case kind when 'event' then extract(epoch from (d->>'start_date')::timestamptz)::text
    else public.dedup_despace(d->>'name') end,81211));
 end if;
end $$;
revoke all on function api_private.lock_content_identity(text,jsonb) from public,anon,authenticated;

create function api_private.resolve_content_identity(kind text,d jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare r record; matches uuid[]:='{}'; nm text; norm text; street text; hn text; matches_source boolean; eligible boolean;
begin
 if kind not in ('event','venue') then raise exception 'Unsupported identity type'; end if;
 nm:=coalesce(d->>'name',d->>'title');norm:=public.dedup_despace(nm);
 street:=public.dedup_street_key(d->>'address');hn:=public.dedup_house_number(d->>'address');
 for r in select c.* from api_private.content_identity_cache c where c.entity_type=kind and c.entity_id is distinct from (d->>'id')::uuid
  and ((nullif(d->>'external_id','') is not null and api_private.provider_identity_key(d->>'data_source') not in ('unknown','manual') and coalesce(d->>'external_id','') !~ '^[a-zA-Z_-]+:[^:]+:[^:]+$' and
    c.source_slug=api_private.provider_identity_key(d->>'data_source') and c.source_entity_id=btrim(d->>'external_id'))
   or (c.city_id=(d->>'city_id')::uuid and ((kind='venue' and c.name_key=norm and length(norm)>=4)
      or (kind='event' and c.start_date=(d->>'start_date')::timestamptz))))
 loop
  matches_source:=coalesce(r.source_slug not in ('unknown','manual','') and coalesce(d->>'external_id','') !~ '^[a-zA-Z_-]+:[^:]+:[^:]+$' and nullif(d->>'external_id','')=r.source_entity_id and api_private.provider_identity_key(d->>'data_source')=r.source_slug,false);
  if nullif(d->>'country_id','') is not null and r.country_id is not null and (d->>'country_id')::uuid<>r.country_id then continue; end if;
  if kind='event' then
   if api_private.event_identity_conflicts(d,r.document) then continue; end if;
   if d->>'parent_event_id'=r.entity_id::text or r.document->>'parent_event_id'=d->>'id' then continue; end if;
   eligible:=matches_source or api_private.event_identity_reason(d,r.document) in ('event_identity_instant','event_verified_alias','festival_identity_range');
  else
   -- Shared phone/domain/name alone never merges a branch or a relocation.
   eligible:=matches_source or api_private.same_venue_premises(d,r.document) or api_private.venue_source_shell_matches(d,r.document);
   if not matches_source and nullif(d->>'phone_e164','') is not null and nullif(r.document->>'phone_e164','') is not null
      and d->>'phone_e164'<>r.document->>'phone_e164' then eligible:=false; end if;
   if d->>'data_source'='refuge-restrooms' or r.source_slug='refuge-restrooms' then eligible:=false; end if;
  end if;
  if eligible and not exists(select 1 from public.dedup_review_queue q where q.entity_type=kind and q.status='rejected'
    and least(q.keep_id,q.drop_id)=least((d->>'id')::uuid,r.entity_id) and greatest(q.keep_id,q.drop_id)=greatest((d->>'id')::uuid,r.entity_id)
    and q.decision_kind='human_distinct') then matches:=array_append(matches,r.entity_id); end if;
 end loop;
 if cardinality(matches)=1 then return matches[1]; end if;
 return null; -- Ambiguity is not an identity.
end $$;
revoke all on function api_private.resolve_content_identity(text,jsonb) from public,anon,authenticated;

create function api_private.guard_content_insert() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text:=case TG_TABLE_NAME when 'events' then 'event' else 'venue' end; existing uuid; d jsonb:=to_jsonb(NEW);
begin
 if NEW.duplicate_of_id is not null then return NEW; end if;
 perform api_private.lock_content_identity(kind,d);
 existing:=api_private.resolve_content_identity(kind,d);
 if existing is not null then
  raise unique_violation using message='Matching content already exists',detail='canonical_id='||existing::text,
   hint='Use the canonical record or resolve duplicate candidates before retrying.',constraint='content_identity_guard';
 end if;
 return NEW;
end $$;
revoke all on function api_private.guard_content_insert() from public,anon,authenticated;
create trigger zzzzzzzz_content_identity_guard before insert on public.venues for each row execute function api_private.guard_content_insert();
create trigger zzzzzzzz_content_identity_guard before insert on public.events for each row execute function api_private.guard_content_insert();

CREATE OR REPLACE FUNCTION public.commit_venue_staging_item(p_staging_id uuid, p_actor text DEFAULT 'pipeline-commit'::text)
 RETURNS TABLE(venue_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE v_gap_before jsonb; v_gap_after jsonb; v_gap_donor jsonb;
  v_stage       RECORD;
  v_norm        JSONB;
  v_enr         JSONB;
  v_loc         JSONB;
  v_contacts    JSONB;
  v_meta        JSONB;
  v_source_slug TEXT;
  v_source_eid  TEXT;
  v_phone       TEXT;
  v_email       TEXT;
  v_website     TEXT;
  v_phone_n     TEXT;
  v_email_n     TEXT;
  v_domain      TEXT;
  v_name        TEXT;
  v_existing_id UUID;
  v_city_id     UUID;
  v_country_id  UUID;
  v_lat         NUMERIC;
  v_lng         NUMERIC;
  v_address     TEXT;
  v_state       TEXT;
  v_postal      TEXT;
  v_category    TEXT;
  v_country_code TEXT;
  v_description TEXT;
  v_hours       JSONB;
  v_tags        TEXT[];
  v_images      TEXT[];
  v_access      TEXT[];
  v_relevance   NUMERIC;
  v_payload     JSONB;
  v_hash        TEXT;
  v_lock_key    BIGINT;
  v_action      TEXT;
  v_result_id   UUID;
BEGIN
  SELECT * INTO v_stage FROM public.ingestion_staging WHERE id = p_staging_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staging_item_not_found: %', p_staging_id; END IF;
  IF v_stage.target_table <> 'venues' THEN RAISE EXCEPTION 'not_a_venue_staging_item: target=%', v_stage.target_table; END IF;
  IF v_stage.disposition IN ('inserted','updated','committed','rejected') THEN
    RETURN QUERY SELECT v_stage.target_record_id, 'noop'::text;
    RETURN;
  END IF;

  v_norm     := coalesce(v_stage.normalized_data, '{}'::jsonb);
  v_enr      := coalesce(v_stage.enriched_data,   '{}'::jsonb);
  v_loc      := coalesce(v_norm->'location', '{}'::jsonb);
  v_contacts := coalesce(v_norm->'contacts', '{}'::jsonb);
  v_meta     := coalesce(v_norm->'metadata', v_stage.raw_data, '{}'::jsonb);

  v_name        := nullif(btrim(v_norm->>'name'), '');
  v_description := nullif(btrim(coalesce(v_norm->>'description', v_enr->>'description')), '');
  v_address     := nullif(btrim(v_loc->>'address'), '');
  v_lat         := nullif(v_loc->>'lat','')::numeric;
  v_lng         := nullif(v_loc->>'lng','')::numeric;
  -- Coerce to the venues_category_check vocabulary. This must handle a
  -- present-but-INVALID value, not just a missing one: sources shipped
  -- 'community-center' (hyphen; the member is 'community_center') and
  -- 'nightclub' (the member is 'club'), and a bad value rejects the whole row
  -- exactly like a missing one. Separator drift is repaired, anything still
  -- unrecognised degrades to 'other'. Deliberately NOT a synonym table:
  -- semantic mapping belongs in _shared/venue-category.ts where it is
  -- testable; this is only the backstop that keeps the class non-fatal.
  v_category    := lower(btrim(coalesce(nullif(v_norm->>'category',''), 'other')));
  v_category    := replace(replace(v_category, ' ', '_'), '-', '_');
  IF v_category = 'event_venue' THEN v_category := 'event-venue'; END IF;
  IF v_category NOT IN ('bar','club','cafe','restaurant','hotel','sauna','cruising',
                        'outdoor','shop','community_center','organization','event-venue',
                        'theater','gallery','salon','gym','toilet','other') THEN
    v_category := 'other';
  END IF;

  -- Accept `postcode` as well as `postal_code`: source-osm-venue emits the
  -- former, and pipeline-normalize now canonicalises to the latter.
  v_state  := nullif(btrim(coalesce(v_loc->>'state', v_loc->>'region', v_norm->>'state')), '');
  v_postal := nullif(btrim(coalesce(v_loc->>'postal_code', v_loc->>'postcode', v_norm->>'postal_code')), '');

  v_hours  := CASE WHEN jsonb_typeof(v_norm->'hours') = 'object' THEN v_norm->'hours' END;
  -- Default-reject scraper tag noise against the controlled vocabulary so it can
  -- never re-enter venues.tags via ingestion (see normalize_venue_tags).
  v_tags   := CASE WHEN jsonb_typeof(v_norm->'tags')   = 'array'
                   THEN public.normalize_venue_tags(array(SELECT jsonb_array_elements_text(v_norm->'tags'))) END;
  v_images := CASE WHEN jsonb_typeof(v_norm->'images') = 'array'
                   THEN array(SELECT jsonb_array_elements_text(v_norm->'images')) END;
  -- Default-reject against the controlled vocabulary, then settle any pair the
  -- source shipped. An unknown slug is dropped, never written and left to be
  -- filtered by a reader that may not exist.
  v_access := CASE WHEN jsonb_typeof(v_norm->'accessibility_attributes') = 'array'
                   THEN public.resolve_accessibility_conflicts(array(
                          SELECT x FROM jsonb_array_elements_text(v_norm->'accessibility_attributes') x
                          WHERE EXISTS (SELECT 1 FROM public.amenities a
                                        WHERE a.slug = x AND a.kind = 'accessibility' AND a.is_active)))
              END;
  v_relevance := nullif(coalesce(
                   v_norm->>'lgbti_relevance_score',
                   v_enr->>'lgbtq_relevance_score',
                   v_enr->>'lgbti_relevance_score'), '')::numeric;

  v_phone   := nullif(btrim(v_contacts->>'phone'), '');
  v_email   := nullif(btrim(v_contacts->>'email'), '');
  v_website := nullif(btrim(v_contacts->>'website'), '');
  v_phone_n := public.normalize_phone(v_phone);
  v_email_n := lower(v_email);
  v_domain  := public.extract_website_domain(v_website);

  v_source_slug := coalesce(v_stage.source_name, v_stage.source_type, 'unknown');
  v_source_eid  := coalesce(v_stage.source_entity_id, v_meta->>'id', v_meta->>'external_id', v_meta->>'source_id');

  IF v_name IS NULL THEN RAISE EXCEPTION 'venue_missing_name: staging=%', p_staging_id; END IF;

  v_lock_key := hashtextextended(
    coalesce(v_phone_n, v_email_n, v_domain, public.normalize_name(v_name)), 0
  );
  PERFORM pg_advisory_xact_lock(v_lock_key);

  IF v_source_eid IS NOT NULL THEN
    SELECT vs.venue_id INTO v_existing_id FROM public.venue_sources vs
    WHERE vs.source_slug = v_source_slug AND vs.source_entity_id = v_source_eid LIMIT 1;
  END IF;

  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table,'venues') = 'venues'
     AND v_stage.dedup_status IN ('duplicate','merge_candidate') THEN
    v_existing_id := v_stage.dedup_match_id;
  END IF;

  -- Country resolves INDEPENDENTLY of city. This lookup used to sit inside the
  -- `IF city IS NOT NULL` block below, so a staged venue carrying a country but
  -- no city text fell straight through and committed with country_id = NULL.
  IF nullif(btrim(v_loc->>'country'),'') IS NOT NULL THEN
    SELECT id, code INTO v_country_id, v_country_code FROM public.countries
    WHERE duplicate_of_id IS NULL
      AND (upper(code) = upper(btrim(v_loc->>'country'))
           OR lower(name) = lower(btrim(v_loc->>'country')))
    LIMIT 1;
  END IF;

  IF v_loc->>'city' IS NOT NULL AND length(btrim(v_loc->>'city')) > 0 THEN
    IF v_country_id IS NOT NULL THEN
      -- Same-name cities in one country are disambiguated by region, never
      -- by population (99991791233840). Covers lower(name) and canonical_key.
      v_city_id := public.city_pick_in_country(v_country_id, btrim(v_loc->>'city'), v_state, true);
    END IF;

    -- (b) Unaccented, same country. `canonical_key` is what
    -- city_resolve_or_create matches on and this path did not, so feed text
    -- that strips diacritics ("Dusseldorf", "Malaga") never found the row we
    -- already hold. Sits below the exact match and above the cross-country
    -- fallback. No ORDER BY: cities_country_canonical_key_uniq makes the
    -- match single by construction.
    IF v_city_id IS NULL AND v_country_id IS NOT NULL THEN
      NULL; -- canonical_key arm folded into city_pick_in_country (99991791233840)
    END IF;

    -- Name-only fallback: NEVER across a known country, and only where the
    -- row's own coordinates corroborate the candidate (99991791356737).
    IF v_city_id IS NULL AND v_country_id IS NULL AND v_lat IS NOT NULL AND v_lng IS NOT NULL THEN
      SELECT c.id INTO v_city_id FROM public.cities c
      WHERE lower(c.name) = lower(btrim(v_loc->>'city'))
        AND c.duplicate_of_id IS NULL
        AND (c.slug IS NULL OR c.slug NOT LIKE 'tmp-%')
        AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
        AND public.haversine_m(v_lat, v_lng, c.latitude, c.longitude) <= 100000
      ORDER BY public.haversine_m(v_lat, v_lng, c.latitude, c.longitude)
      LIMIT 1;
    END IF;
  END IF;

  -- Coordinate guard (99991791356737): a city more than 100 km from the
  -- venue's own coordinates is not this venue's city. Leave it NULL.
  IF v_city_id IS NOT NULL AND v_lat IS NOT NULL AND v_lng IS NOT NULL THEN
    PERFORM 1 FROM public.cities c
     WHERE c.id = v_city_id
       AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
       AND public.haversine_m(v_lat, v_lng, c.latitude, c.longitude) > 100000;
    IF FOUND THEN
      v_city_id := NULL;
    END IF;
  END IF;

  v_payload := jsonb_build_object('raw', v_stage.raw_data, 'normalized', v_norm, 'enriched', v_enr);
  v_hash := encode(extensions.digest(v_payload::text, 'sha256'), 'hex');

  PERFORM api_private.lock_content_identity('venue',jsonb_build_object('name',v_name,'description',v_description,'website',v_website,'phone',v_phone,'city_id',v_city_id,'country_id',v_country_id,'city',v_loc->>'city','country',v_country_code,'address',v_address,'phone_e164',v_phone_n,'data_source',v_source_slug,'external_id',v_source_eid));
  IF v_existing_id IS NOT NULL THEN
    SELECT c.id INTO v_existing_id FROM public.venues d JOIN public.venues c ON c.id=coalesce(d.duplicate_of_id,d.id) WHERE d.id=v_existing_id AND c.closed_at IS NULL;
  END IF;
  IF v_existing_id IS NULL THEN v_existing_id:=api_private.resolve_content_identity('venue',jsonb_build_object('name',v_name,'description',v_description,'website',v_website,'phone',v_phone,'city_id',v_city_id,'country_id',v_country_id,'city',v_loc->>'city','country',v_country_code,'address',v_address,'phone_e164',v_phone_n,'data_source',v_source_slug,'external_id',v_source_eid)); END IF;
  IF v_existing_id IS NULL THEN
    INSERT INTO public.venues (
      name, description, address, city, country, latitude, longitude,
      phone, email, website, category, city_id, country_id, state, postal_code,
      hours, tags, images, accessibility_attributes, lgbti_relevance_score,
      data_source, external_id, last_synced_at, last_refreshed_at, created_at, updated_at
    ) VALUES (
      v_name, v_description, coalesce(v_address, v_name),
      nullif(v_loc->>'city',''),
      -- The resolved country's ISO-2 code, not the raw text. The lookup above
      -- already matches on code OR NAME, so a source sending "Germany" has a
      -- perfectly good countries row in hand — writing the raw text instead
      -- just fails venues_country_iso2_check. Falls back to the raw value only
      -- when nothing resolved (and NULL when it is blank).
      coalesce(v_country_code, nullif(btrim(v_loc->>'country'), '')),
      v_lat, v_lng, v_phone, v_email, v_website, v_category, v_city_id, v_country_id, v_state, v_postal,
      v_hours, v_tags, v_images, v_access, v_relevance,
      v_source_slug, v_source_eid, now(), now(), now(), now()
    ) RETURNING id INTO v_result_id;
    v_action := 'inserted';
  ELSE
    SELECT to_jsonb(t) INTO v_gap_before FROM public.venues t WHERE id=v_existing_id FOR UPDATE; UPDATE public.venues SET
      description = public.merge_gap_value(description, v_description),
      address     = coalesce(nullif(address,''), v_address, address),
      phone       = public.merge_gap_value(phone, v_phone),
      email       = public.merge_gap_value(email, v_email),
      website     = public.merge_gap_value(website, v_website),
      latitude = CASE WHEN latitude IS NULL AND longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lat ELSE latitude END,
      longitude = CASE WHEN latitude IS NULL AND longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lng ELSE longitude END,
      city_id     = coalesce(city_id, v_city_id),
      country_id  = coalesce(country_id, v_country_id),
      state       = coalesce(state, v_state),
      postal_code = public.merge_gap_value(postal_code, v_postal),
      hours       = public.merge_gap_value(hours, v_hours),
      lgbti_relevance_score = coalesce(lgbti_relevance_score, v_relevance),
      category    = CASE WHEN coalesce(lower(category),'') IN ('','other','unknown')
                          AND v_category NOT IN ('unknown','other','cruising')
                         THEN v_category ELSE category END,
      tags        = CASE WHEN v_tags IS NULL THEN tags
                         ELSE public.normalize_venue_tags(
                                array(SELECT DISTINCT e FROM unnest(coalesce(tags,'{}'::text[]) || v_tags) e
                                      WHERE e IS NOT NULL AND e <> '')) END,
      images      = CASE WHEN v_images IS NULL THEN images
                         ELSE array(SELECT DISTINCT e FROM unnest(coalesce(images,'{}'::text[]) || v_images) e
                                    WHERE e IS NOT NULL AND e <> '') END,
      -- Union, then re-resolve: two individually clean arrays merged together is
      -- exactly how a contradicting pair comes into existence.
      accessibility_attributes = CASE WHEN v_access IS NULL THEN accessibility_attributes
                         ELSE public.resolve_accessibility_conflicts(
                                array(SELECT DISTINCT e FROM unnest(coalesce(accessibility_attributes,'{}'::text[]) || v_access) e
                                      WHERE e IS NOT NULL AND e <> '')) END,
      last_refreshed_at = now(), updated_at = now()
    WHERE id = v_existing_id; SELECT to_jsonb(t) INTO v_gap_after FROM public.venues t WHERE id=v_existing_id;
          SELECT public.merge_gap_normalized('venue',normalized_data,enriched_data) INTO v_gap_donor FROM public.ingestion_staging WHERE id=p_staging_id;
          PERFORM public.merge_gap_write('venues',v_existing_id,public.merge_gap_patch('venue',v_gap_after,v_gap_donor));
          SELECT to_jsonb(t) INTO v_gap_after FROM public.venues t WHERE id=v_existing_id;
    v_result_id := v_existing_id;
    v_action    := 'updated';
  END IF;

  IF v_source_eid IS NOT NULL THEN
    INSERT INTO public.venue_sources (
      venue_id, source_slug, source_entity_id, source_url, payload, payload_hash,
      confidence, is_primary, first_seen_at, last_seen_at
    ) VALUES (
      v_result_id, v_source_slug, v_source_eid,
      nullif(btrim(v_meta->>'url'), ''), v_payload, v_hash,
      coalesce(v_stage.ai_confidence_score, 1.0),
      v_action = 'inserted', now(), now()
    )
    ON CONFLICT (source_slug, source_entity_id) DO UPDATE SET
      payload = EXCLUDED.payload, payload_hash = EXCLUDED.payload_hash,
      confidence = EXCLUDED.confidence, last_seen_at = now();
  END IF;

  UPDATE public.ingestion_staging SET
    disposition = v_action, target_record_id = v_result_id,
    processed_at = now(), updated_at = now()
  WHERE id = p_staging_id;

  INSERT INTO public.ingestion_events (staging_id, venue_id, stage, old_status, new_status, actor, payload)
  VALUES (p_staging_id, v_result_id, 'commit', v_stage.disposition, v_action, p_actor,
          jsonb_build_object('field_transfer',public.merge_gap_changes('venue',v_gap_before,v_gap_after),'source_slug', v_source_slug, 'source_entity_id', v_source_eid, 'action', v_action));

  RETURN QUERY SELECT v_result_id, v_action;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.commit_event_staging_item(p_staging_id uuid, p_actor text DEFAULT 'pipeline-commit'::text)
 RETURNS TABLE(event_id uuid, action text)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_gap_before jsonb; v_gap_after jsonb; v_gap_donor jsonb;
  v_stage       RECORD;
  v_norm        JSONB;
  v_enr         JSONB;
  v_loc         JSONB;
  v_meta        JSONB;
  v_source_slug TEXT;
  v_source_eid  TEXT;
  v_title       TEXT;
  v_description TEXT;
  v_event_type  TEXT;
  v_start       TIMESTAMPTZ;
  v_end         TIMESTAMPTZ;
  v_venue_id    UUID;
  v_venue_name  TEXT;
  v_city        TEXT;
  v_country     TEXT;
  v_address     TEXT;
  v_state       TEXT;
  v_postal      TEXT;
  v_city_id     UUID;
  v_geo_reason  TEXT;
  v_country_id  UUID;
  v_lat         NUMERIC;
  v_lng         NUMERIC;
  v_website     TEXT;
  v_ticket_url  TEXT;
  v_edition     TEXT;
  v_timezone    TEXT;
  v_images      TEXT[];
  v_existing_id UUID;
  v_payload     JSONB;
  v_hash        TEXT;
  v_lock_key    BIGINT;
  v_action      TEXT;
  v_result_id   UUID;
BEGIN
  SELECT * INTO v_stage FROM public.ingestion_staging WHERE id = p_staging_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'staging_item_not_found: %', p_staging_id; END IF;
  IF v_stage.target_table <> 'events' THEN RAISE EXCEPTION 'not_an_event_staging_item: target=%', v_stage.target_table; END IF;
  IF v_stage.disposition IN ('inserted','updated','committed','rejected') THEN
    event_id := v_stage.target_record_id; action := 'noop'; RETURN NEXT; RETURN;
  END IF;

  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);
  v_enr  := coalesce(v_stage.enriched_data,   '{}'::jsonb);
  v_loc  := coalesce(v_norm->'location', '{}'::jsonb);
  v_meta := coalesce(v_norm->'metadata', v_stage.raw_data, '{}'::jsonb);

  v_title       := nullif(btrim(coalesce(v_norm->>'title', v_norm->>'name')), '');
  v_description := nullif(btrim(coalesce(v_norm->>'description', v_enr->>'description')), '');
  v_event_type  := coalesce(nullif(v_norm->>'event_type',''), 'other');
  v_start       := nullif(coalesce(v_norm->>'start_date', v_norm->'dates'->>'start'),'')::timestamptz;
  v_end         := nullif(coalesce(v_norm->>'end_date', v_norm->'dates'->>'end'),'')::timestamptz;
  v_venue_id    := nullif(v_norm->>'venue_id','')::uuid;
  v_venue_name  := nullif(btrim(coalesce(v_norm->>'venue_name', v_meta->>'venue_name')), '');
  v_city        := nullif(btrim(coalesce(v_loc->>'city', v_norm->>'city')), '');
  v_country     := nullif(btrim(coalesce(nullif(btrim(v_loc->>'country_code'),''), nullif(btrim(v_loc->>'countryCode'),''), nullif(btrim(v_loc->>'country'),''), nullif(btrim(v_norm->>'country'),''))), '');
  v_address     := nullif(btrim(coalesce(v_loc->>'address', v_norm->>'address')), '');
  v_state       := nullif(btrim(coalesce(v_loc->>'state', v_loc->>'region', v_norm->>'state',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,state,name}' END,
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,state,stateCode}' END)), '');
  v_postal      := nullif(btrim(coalesce(v_loc->>'postal_code', v_loc->>'postcode', v_norm->>'postal_code',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,postalCode}' END)), '');
  v_lat         := nullif(coalesce(v_loc->>'lat', v_norm->>'latitude'),'')::numeric;
  v_lng         := nullif(coalesce(v_loc->>'lng', v_norm->>'longitude'),'')::numeric;
  v_website     := nullif(btrim(v_norm->>'website'), '');
  v_ticket_url  := nullif(btrim(coalesce(v_norm->>'ticket_url', v_norm->'urls'->>0)), '');
  v_edition     := nullif(btrim(v_norm->>'edition'), '');
  v_timezone    := nullif(btrim(coalesce(v_loc->>'timezone', v_norm->>'timezone',
    CASE WHEN v_stage.source_name='ticketmaster' THEN v_stage.raw_data#>>'{_embedded,venues,0,timezone}' END)), '');

  IF jsonb_typeof(v_norm->'images') = 'array' THEN
    SELECT array_agg(value::text) INTO v_images FROM jsonb_array_elements_text(v_norm->'images');
  END IF;

  v_source_slug := coalesce(v_stage.source_name, v_stage.source_type, 'unknown');
  v_source_eid  := coalesce(v_stage.source_entity_id, v_meta->>'id', v_meta->>'external_id', v_meta->>'source_id');

  IF v_title IS NULL THEN RAISE EXCEPTION 'event_missing_title: staging=%', p_staging_id; END IF;
  IF v_start IS NULL THEN RAISE EXCEPTION 'event_missing_start_date: staging=%', p_staging_id; END IF;

  v_lock_key := hashtextextended(
    public.normalize_name(v_title) || '|' ||
    coalesce(v_venue_id::text, coalesce(v_city,'')) || '|' ||
    to_char(v_start, 'YYYY-MM-DD HH24'),
    0
  );
  PERFORM pg_advisory_xact_lock(v_lock_key);

  IF v_source_eid IS NOT NULL THEN
    SELECT es.event_id INTO v_existing_id FROM public.event_sources es
    WHERE es.source_slug = v_source_slug AND es.source_entity_id = v_source_eid LIMIT 1;
  END IF;

  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table,'events') = 'events'
     AND v_stage.dedup_status IN ('duplicate','merge_candidate') THEN
    v_existing_id := v_stage.dedup_match_id;
  END IF;

  -- Geo resolution — absent entirely before this migration, which is why 26,840
  -- live events carried a country STRING but a NULL country_id. Mirrors the
  -- venue RPC: country first (independent of city), then city scoped by it.
  -- The venue the event belongs to is the most specific signal, so it wins.
  IF v_venue_id IS NOT NULL THEN
    SELECT v.city_id, v.country_id INTO v_city_id, v_country_id
    FROM public.venues v WHERE v.id = v_venue_id;
  END IF;

  IF v_country_id IS NULL AND v_country IS NOT NULL THEN
    SELECT id INTO v_country_id FROM public.countries
    WHERE duplicate_of_id IS NULL
      AND (upper(code) = upper(v_country) OR lower(name) = lower(v_country)
           OR lower(name) = lower(regexp_replace(regexp_replace(btrim(v_country), '^the\s+', '', 'i'), '\s+of\s+america$', '', 'i')))
    LIMIT 1;
  END IF;
  -- events.country carries ISO2 (events_country_iso2_check): store the code
  -- when resolved; drop unresolvable full text rather than violate the CHECK.
  IF v_country_id IS NOT NULL THEN
    SELECT upper(c2.code) INTO v_country FROM public.countries c2 WHERE c2.id = v_country_id;
  ELSIF v_country IS NOT NULL AND v_country !~ '^[A-Za-z]{2}$' THEN
    v_country := NULL;
  END IF;

  IF v_city_id IS NULL AND v_city IS NOT NULL AND v_country_id IS NOT NULL THEN
    -- Use the canonical locality/municipality, region and coordinate evidence.
    -- Never choose a global population winner or create a city during a commit.
    SELECT r.city_id,r.reason INTO v_city_id,v_geo_reason
    FROM public.city_resolve_or_create(
      p_name=>v_city,p_country_id=>v_country_id,p_region_hint=>v_state,
      p_lat=>v_lat,p_lng=>v_lng,p_allow_create=>false,
      p_source_slug=>v_source_slug,p_actor=>'pipeline-commit',
      p_requester=>'event_staging',p_requester_ref=>p_staging_id,
      p_postal_code=>v_postal
    ) r;
    IF v_city_id IS NULL AND v_geo_reason IS NOT NULL AND v_geo_reason<>'create_not_allowed' THEN
      RAISE EXCEPTION 'event_city_resolution_refused: %',v_geo_reason USING ERRCODE='23514';
    END IF;
  END IF;

  v_payload := jsonb_build_object('raw', v_stage.raw_data, 'normalized', v_norm, 'enriched', v_enr);
  v_hash := encode(extensions.digest(v_payload::text, 'sha256'), 'hex');

  PERFORM api_private.lock_content_identity('event',jsonb_build_object('title',v_title,'city_id',v_city_id,'country_id',v_country_id,'city',v_city,'country',v_country,'start_date',v_start,'end_date',v_end,'venue_id',v_venue_id,'venue_name',v_venue_name,'edition',v_edition,'data_source',v_source_slug,'external_id',v_source_eid,'parent_event_id',coalesce(v_meta->>'parent_event_id',v_norm->>'parent_event_id')));
  IF v_existing_id IS NOT NULL THEN
    SELECT coalesce(duplicate_of_id,id) INTO v_existing_id FROM public.events WHERE id=v_existing_id;
  END IF;
  IF v_existing_id IS NULL THEN v_existing_id:=api_private.resolve_content_identity('event',jsonb_build_object('title',v_title,'city_id',v_city_id,'country_id',v_country_id,'city',v_city,'country',v_country,'start_date',v_start,'end_date',v_end,'venue_id',v_venue_id,'venue_name',v_venue_name,'edition',v_edition,'data_source',v_source_slug,'external_id',v_source_eid,'parent_event_id',coalesce(v_meta->>'parent_event_id',v_norm->>'parent_event_id'))); END IF;
  IF v_existing_id IS NULL THEN
    INSERT INTO public.events (
      title, description, event_type, start_date, end_date,
      venue_id, venue_name, address, city, country,
      city_id, country_id, state, postal_code,
      latitude, longitude, website, ticket_url, edition,
      timezone, images,
      data_source, external_id, last_synced_at, last_refreshed_at,
      status, created_at, updated_at
    ) VALUES (
      v_title, v_description, v_event_type, v_start, v_end,
      v_venue_id, v_venue_name, v_address,
      v_city, v_country,
      v_city_id, v_country_id, v_state, v_postal,
      v_lat, v_lng, v_website, v_ticket_url, v_edition,
      v_timezone, v_images,
      v_source_slug, v_source_eid, now(), now(),
      'active', now(), now()
    ) RETURNING id INTO v_result_id;
    v_action := 'inserted';
  ELSE
    SELECT to_jsonb(t) INTO v_gap_before FROM public.events t WHERE id=v_existing_id FOR UPDATE; UPDATE public.events e SET
      description = public.merge_gap_value(e.description, v_description),
      address     = coalesce(nullif(e.address,''), v_address, e.address),
      venue_name  = coalesce(nullif(e.venue_name,''), v_venue_name, e.venue_name),
      end_date    = coalesce(e.end_date, v_end),
      latitude = CASE WHEN e.latitude IS NULL AND e.longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lat ELSE e.latitude END,
      longitude = CASE WHEN e.latitude IS NULL AND e.longitude IS NULL AND v_lat BETWEEN -90 AND 90 AND v_lng BETWEEN -180 AND 180 THEN v_lng ELSE e.longitude END,
      city_id     = coalesce(e.city_id, v_city_id),
      country_id  = coalesce(e.country_id, v_country_id),
      state       = coalesce(e.state, v_state),
      postal_code = public.merge_gap_value(e.postal_code, v_postal),
      website     = public.merge_gap_value(e.website, v_website),
      ticket_url  = public.merge_gap_value(e.ticket_url, v_ticket_url),
      edition     = coalesce(e.edition, v_edition),
      timezone    = public.merge_gap_value(e.timezone, v_timezone),
      images      = CASE WHEN array_length(e.images,1) IS NULL THEN v_images ELSE e.images END,
      last_refreshed_at = now(),
      updated_at  = now()
    WHERE e.id = v_existing_id; SELECT to_jsonb(t) INTO v_gap_after FROM public.events t WHERE id=v_existing_id;
          SELECT public.merge_gap_normalized('event',normalized_data,enriched_data) INTO v_gap_donor FROM public.ingestion_staging WHERE id=p_staging_id;
          PERFORM public.merge_gap_write('events',v_existing_id,public.merge_gap_patch('event',v_gap_after,v_gap_donor));
          SELECT to_jsonb(t) INTO v_gap_after FROM public.events t WHERE id=v_existing_id;
    v_result_id := v_existing_id;
    v_action    := 'updated';
  END IF;

  IF v_source_eid IS NOT NULL THEN
    INSERT INTO public.event_sources AS es (
      event_id, source_slug, source_entity_id, source_url, payload, payload_hash,
      confidence, is_primary, first_seen_at, last_seen_at
    ) VALUES (
      v_result_id, v_source_slug, v_source_eid,
      nullif(btrim(v_meta->>'url'), ''), v_payload, v_hash,
      coalesce(v_stage.ai_confidence_score, 1.0),
      v_action = 'inserted', now(), now()
    )
    ON CONFLICT (source_slug, source_entity_id) DO UPDATE SET
      payload = EXCLUDED.payload, payload_hash = EXCLUDED.payload_hash,
      confidence = EXCLUDED.confidence, last_seen_at = now();
  END IF;

  -- Exact structured dates may update this official source's mapped occurrence.
  IF v_stage.source_name='festival-programme' AND v_existing_id IS NOT NULL
    AND v_norm->'metadata'->>'extraction_method'='structured'
    AND v_norm->'metadata'->>'date_precision'='datetime' THEN
    UPDATE public.events SET start_date=v_start,end_date=coalesce(v_end,end_date),
      timezone=coalesce(v_timezone,timezone),
      field_provenance=coalesce(field_provenance,'{}'::jsonb) || jsonb_build_object(
        'start_date',jsonb_build_object('source',v_website,'value',v_start,'precision','minute','at',now()))
    WHERE id=v_result_id AND (start_date IS DISTINCT FROM v_start
      OR (v_end IS NOT NULL AND end_date IS DISTINCT FROM v_end));
  END IF;

  IF v_stage.source_name='festival-programme'
    AND v_norm->'metadata'->>'edition_candidate'='true'
    AND EXISTS (SELECT 1 FROM public.festivals f WHERE f.id=(v_norm->'metadata'->>'festival_id')::uuid
      AND f.listed AND f.merged_into_id IS NULL) THEN
    UPDATE public.events SET festival_id=(v_norm->'metadata'->>'festival_id')::uuid
      WHERE id=v_result_id AND parent_event_id IS NULL;
  END IF;

  -- The server-selected edition survives the canonical staging commit.
  IF v_stage.source_name = 'festival-programme'
    AND nullif(v_norm->'metadata'->>'edition_id','') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.events parent
      WHERE parent.id=(v_norm->'metadata'->>'edition_id')::uuid
        AND parent.parent_event_id IS NULL AND parent.festival_id IS NOT NULL
        AND parent.duplicate_of_id IS NULL) THEN
      RAISE EXCEPTION 'Festival programme edition is no longer canonical';
    END IF;
    PERFORM set_config('app.programme_link_source','official-festival-programme-ingestion',true);
    UPDATE public.events SET parent_event_id=(v_norm->'metadata'->>'edition_id')::uuid
      WHERE id=v_result_id AND parent_event_id IS NULL;
  END IF;

  UPDATE public.ingestion_staging SET
    disposition = v_action, target_record_id = v_result_id,
    processed_at = now(), updated_at = now()
  WHERE id = p_staging_id;

  INSERT INTO public.ingestion_events (staging_id, stage, old_status, new_status, actor, payload)
  VALUES (p_staging_id, 'commit', v_stage.disposition, v_action, p_actor,
          jsonb_build_object('field_transfer',public.merge_gap_changes('event',v_gap_before,v_gap_after),'source_slug', v_source_slug, 'source_entity_id', v_source_eid,
                             'action', v_action, 'event_id', v_result_id, 'target_table', 'events'));

  event_id := v_result_id; action := v_action; RETURN NEXT;
END;
$function$
;

grant usage on schema api_private to service_role;
grant execute on function api_private.provider_identity_key(text) to service_role;
grant execute on function api_private.lock_content_identity(text,jsonb),api_private.resolve_content_identity(text,jsonb) to service_role;

CREATE OR REPLACE FUNCTION api_private.event_identity_conflicts(a jsonb, b jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare sa timestamptz:=(a->>'start_date')::timestamptz; sb timestamptz:=(b->>'start_date')::timestamptz;
  ea timestamptz:=(a->>'end_date')::timestamptz; eb timestamptz:=(b->>'end_date')::timestamptz;
  ya text[];yb text[];
begin
  if (sa is not null and sa<>date_trunc('second',sa)) or (sb is not null and sb<>date_trunc('second',sb)) then return true; end if;
  if nullif(a->>'city_id','') is not null and nullif(b->>'city_id','') is not null and a->>'city_id'<>b->>'city_id' then return true; end if;
  if not coalesce(nullif(a->>'city_id','')=nullif(b->>'city_id',''),false)
    and nullif(a->>'city','') is not null and nullif(b->>'city','') is not null
    and public.normalize_name(a->>'city')<>public.normalize_name(b->>'city') then return true; end if;
  if nullif(a->>'country_id','') is not null and nullif(b->>'country_id','') is not null and a->>'country_id'<>b->>'country_id' then return true; end if;
  if nullif(a->>'country','') is not null and nullif(b->>'country','') is not null
    and public.normalize_name(a->>'country')<>public.normalize_name(b->>'country') then return true; end if;
  if nullif(a->>'edition','') is not null and nullif(b->>'edition','') is not null
    and public.normalize_name(a->>'edition')<>public.normalize_name(b->>'edition') then return true; end if;
  select array_agg(x[1] order by x[1]) into ya from regexp_matches(a->>'title','\m((19|20)[0-9]{2})\M','g') x;
  select array_agg(x[1] order by x[1]) into yb from regexp_matches(b->>'title','\m((19|20)[0-9]{2})\M','g') x;
  if ya is not null and yb is not null and ya<>yb then return true; end if;
  if coalesce(ea-sa between interval '20 hours' and interval '31 days'
    and eb-sb between interval '20 hours' and interval '31 days',false) then
    return sa>=eb or sb>=ea;
  end if;
  -- Separate dated performances must not be rescued by the legacy 48h venue arm.
  if sa<>sb and ((sa at time zone 'UTC')::date<>(sb at time zone 'UTC')::date
    or ((sa at time zone 'UTC')::time<>time '00:00:00' and (sb at time zone 'UTC')::time<>time '00:00:00')) then return true; end if;
  return false;
end $function$
;
CREATE OR REPLACE FUNCTION api_private.run_dedup_truth_sweep(p_type text, p_mode text DEFAULT 'queue_only'::text, p_merge_cap integer DEFAULT 300)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  r record;
  v_sql text;
  v_keep uuid; v_drop uuid; v_keep_t text; v_drop_t text;
  v_result jsonb; v_audit uuid; v_ins int;
  v_cluster jsonb;
  v_merged int := 0; v_queued int := 0; v_skipped int := 0; v_capped int := 0;
  v_would_merge int := 0; v_would_queue int := 0;
  v_first_error text := null; v_chained int := 0;
  v_queue_cap constant int := 200;
begin
  perform public.assert_admin_or_internal();
  if p_mode not in ('dry_run','queue_only','full') then
    raise exception 'unknown mode %', p_mode;
  end if;

  -- Common candidate shape: a_id, b_id, a_title, b_title, is_auto, conf,
  -- reason, dm (distance), aq/af/ac + bq/bf/bc (canonical ranking inputs).
  v_sql := case p_type
  -- See the migration header for how every rung below was derived and which of
  -- the 106 hand-read pairs it accounts for. Three rules are load-bearing and
  -- easy to undo by accident:
  --   * distance is DISPLAY ONLY. It gates nothing and vetoes nothing.
  --   * rung 3 (>= 2 core tokens) sits above every corroborator rung, so all of
  --     them are implicitly >= 2-token. Moving it down re-opens Jessheim Pride.
  --   * rung 5 (cross-city) sits above domain / phone / shell, so a pair that
  --     crosses a city boundary can only auto-merge on an ADDRESS or a place id.
  --     Moving it down lets a chain auto-merge on its shared domain.
  when 'venue' then $q$
    with live as (
      select v.id, v.name, v.latitude lat, v.longitude lng, v.city, v.city_id, v.country_id,
             ik.name_key dsp,
             ik.core_tokens core,
             v.website_domain dom,
             nullif(btrim(v.phone_e164),'') ph,
             nullif(v.platform_ids->>'google','') gid,
             ik.house_number hn,
             ik.street_key st,
             -- "substance": how much of a record this row actually is. A shell is
             -- a row with none of it. Counted, not scored, so the rung is a plain
             -- least(a,b) = 0 rather than a threshold anyone can drift.
             ((coalesce(nullif(btrim(v.address),''),'') <> '')::int
            + (v.website is not null and v.website <> '')::int
            + (coalesce(length(v.description),0) > 60)::int
            + (v.phone is not null and v.phone <> '')::int) subst,
             v.quality_score::numeric q, v.is_featured::boolean f, v.created_at::timestamptz c
      from public.venues v join api_private.content_identity_cache ik on ik.entity_type='venue' and ik.entity_id=v.id
      where v.duplicate_of_id is null and v.closed_at is null
        and v.review_status is distinct from 'archived'
        and v.data_source is distinct from 'refuge-restrooms'
        and v.name_normalized is not null and length(v.name_normalized) >= 3),
    keys as (
      select a.id a_id, b.id b_id, false cross_city, false weak_name
      from live a join live b on a.city_id = b.city_id and a.id <> b.id and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null or a.id=any(current_setting('app.dedup_anchor_ids',true)::uuid[])) and a.dsp = b.dsp
      where length(a.dsp) >= 4
      union all
      select a.id, b.id, false, cardinality(a.core) < 2
      from live a join live b on a.city_id = b.city_id and a.id <> b.id and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null or a.id=any(current_setting('app.dedup_anchor_ids',true)::uuid[]))
        and a.core = b.core and a.dsp <> b.dsp
      where cardinality(a.core) >= 1
      union all
      select a.id, b.id, true, false
      from live a join live b on a.country_id = b.country_id and a.id <> b.id and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null or a.id=any(current_setting('app.dedup_anchor_ids',true)::uuid[]))
        and a.dsp = b.dsp and not coalesce(a.city_id = b.city_id, false)
      where length(a.dsp) >= 4 and a.country_id is not null),
    pairs as (
      select k.a_id, k.b_id, a.name a_title, b.name b_title,
             coalesce(k.cross_city, false) cross_city,
             coalesce(k.weak_name, false) weak_name,
             coalesce(a.gid is not null and a.gid = b.gid, false) gid_agree,
             -- The leading number is often a postcode, not a house number. That is
             -- safe ONLY because containment is also required: two venues sharing a
             -- postcode have street keys that neither contains the other.
             coalesce(a.hn is not null and b.hn is not null and a.hn = b.hn
                      and length(a.st) >= 6 and length(b.st) >= 6
                      and (position(a.st in b.st) > 0 or position(b.st in a.st) > 0), false) addr_agree,
             coalesce(a.dom is not null and a.dom = b.dom, false) dom_agree,
             coalesce(a.ph is not null and a.ph = b.ph, false) ph_agree,
             coalesce(least(a.subst, b.subst) = 0, false) shell,
             coalesce(a.hn is not null and b.hn is not null and a.hn <> b.hn, false) addr_conflict,
             coalesce(a.dom is not null and b.dom is not null and a.dom <> b.dom, false) dom_conflict,
             coalesce(a.ph is not null and b.ph is not null and a.ph <> b.ph, false) ph_conflict,
             coalesce(a.gid is not null and b.gid is not null and a.gid <> b.gid, false) gid_conflict,
             public.haversine_m(a.lat,a.lng,b.lat,b.lng) dm,
             a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
      from keys k join live a on a.id = k.a_id join live b on b.id = k.b_id),
    armed as (
      select a_id, b_id, a_title, b_title, dm, aq, af, ac, bq, bf, bc,
             case when gid_agree                            then 'google_place_id'
                  when addr_conflict or dom_conflict
                    or ph_conflict or gid_conflict           then 'identity_conflict'
                  when weak_name                             then 'single_token_core'
                  when addr_agree                            then 'same_street_address'
                  when cross_city                            then 'cross_city_name_only'
                  when dom_agree                             then 'same_domain'
                  when ph_agree                              then 'same_phone'
                  when shell                                 then 'shell_absorbed'
                  else 'name_key_uncorroborated' end arm
      from pairs)
    select a_id, b_id, a_title, b_title,
           api_private.venue_pair_auto_eligible(a_id,b_id,arm) is_auto,
           case arm when 'google_place_id'     then 0.99
                    when 'same_street_address' then 0.97
                    when 'same_domain'         then 0.95
                    when 'same_phone'          then 0.94
                    when 'shell_absorbed'      then 0.93
                    when 'name_key_uncorroborated' then 0.80
                    else 0.70 end::numeric conf,
           arm reason, dm, aq, af, ac, bq, bf, bc
    from armed
    order by is_auto desc, conf desc limit 1200 $q$
  -- Blocking key: same calendar day, and either an identical despaced title or one
  -- title containing the other (>= 8 chars a side). Containment restores the rule
  -- 20260510110000 added and 20260522000000 reverted while calling itself a no-op --
  -- but only as a CANDIDATE generator, and only when the pair also agrees on the
  -- exact instant and city, because hand-reading the cohort shows its failure mode is
  -- sub-events, not duplicates ("Muscle Classic V Pre-Party" vs "Muscle Classic V",
  -- "Video Lounge at the Original GLBT Expo" vs "The Original GLBT Expo"). Those are
  -- programme relationships -- exactly what _event_merge_core's umbrella guard
  -- refuses -- so containment never reaches is_auto.
  --
  -- That is why `not same_title` is the FIRST rung of the ladder rather than a late
  -- one. Widening the blocking key silently widened the two pre-existing venue arms,
  -- which were written for an exact-title key and merge at 0.97/0.96: measured, 10
  -- containment pairs reached them. All 10 happen to be true duplicates ("Explicit"
  -- vs "EXPLICIT - Nov 13th" at Kauz), but arm_venue_id accepts a +/-48h spread at one
  -- venue, so "Muscle Classic V Pre-Party" and "Muscle Classic V" at the same venue
  -- two hours apart would have auto-merged a sub-event into its parent. Putting the
  -- containment rung first makes every later rung implicitly same_title, so the
  -- invariant this comment states is the one the code enforces.
  --
  -- The new auto arm is exact_instant_same_city, and it comes from the reviewers.
  -- All 50 event pairs a human has ever rejected carry the same note, "separate
  -- showtimes of one production", and EVERY one of them has a different start_date.
  -- Meanwhile 66 pairs sat open with an identical start_date. Two events at the same
  -- instant in the same city under the same title are not two showings of anything.
  --
  -- Two vetoes, both found by reading rows rather than by reasoning:
  --   * DIFFERENT CITY IS ABSOLUTE. "Dining out for Life" runs the same day in
  --     Asheville, Seattle and Minneapolis; "Transgender Day of Remembrance" in
  --     Charlotte and New York. `is not distinct from` is NOT the test -- two NULL
  --     city_ids satisfy it, and 2 live pairs are exactly that. A null city is not
  --     evidence of a shared city.
  --   * MIDNIGHT IS A PLACEHOLDER, NOT A MEASUREMENT. Two rows both stamped 00:00
  --     agree only on the date, which is already the blocking key, so they add no
  --     evidence and drop to review.
  -- A venue-name disagreement also drops to review: same title, same instant, same
  -- city but two different named venues is ambiguous, not identical.
  --
  -- ONE LADDER. `arm` is chosen once, and is_auto/conf/reason are all read off it.
  -- Writing the reason and the confidence as two parallel CASE expressions is what
  -- let them disagree in an earlier draft of this branch -- measured, it produced
  -- 'exact_instant_midnight' at both 0.85 and 0.80, the 0.80 rows being pairs that
  -- did not share an instant at all. A single ladder makes that unspellable.
  --
  -- Every arm predicate is coalesced to false. `a.vn = b.vn` is NULL when one side
  -- has no venue name, which made arm_venue_name -- and therefore is_auto -- NULL on
  -- live rows. NULL was treated as not-auto downstream, so this preserves behaviour
  -- while removing a null that would otherwise reach the reviewer as
  -- `auto_eligible: null`.
  when 'event' then $q$ select * from api_private.event_identity_pairs() $q$
  when 'marketplace' then $q$
    with live as (
      select id, title, merchant_domain,
             public.dedup_despace(title) dsp, public.dedup_core_tokens(title, null) core,
             quality_score::numeric q, featured::boolean f, created_at::timestamptz c
      from public.marketplace_listings
      where duplicate_of_id is null and status = 'active' and merchant_domain is not null
        and title_normalized is not null and length(title_normalized) >= 3)
    select * from (
      select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
             true is_auto, 0.97::numeric conf, 'same_merchant_key' reason,
             null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
      from live a join live b on a.merchant_domain = b.merchant_domain
        and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 4
    ) u order by is_auto desc limit 800 $q$
  when 'city' then $q$
    with live as (
      select c.id, c.name, c.country_id, c.region_name,
             c.latitude lat, c.longitude lng, c.wikidata_qid qid,
             public.dedup_despace(c.name) dsp,
             public.dedup_despace(regexp_replace(c.name, '\s*,\s*[^,]+$', '')) base,
             btrim(substring(c.name from ',\s*([^,]+)$')) tail,
             co.name cname, co.code ccode,
             c.completeness_score::numeric q, c.is_capital::boolean f,
             c.created_at::timestamptz c_at
      from public.cities c
      left join public.countries co on co.id = c.country_id
      where c.duplicate_of_id is null and c.shell_status is distinct from 'merged')
    select * from (
      -- qid_exact: one Wikidata item is one place. A real gazetteer identifier,
      -- so it holds across spellings, scripts and exonyms.
      select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
             true is_auto, 0.99::numeric conf, 'qid_exact' reason,
             public.haversine_m(a.lat,a.lng,b.lat,b.lng) dm,
             a.q aq, a.f af, a.c_at ac, b.q bq, b.f bf, b.c_at bc
      from live a join live b on a.id < b.id
      where a.qid is not null and a.qid = b.qid
      union all
      -- name_exact: identical name key in one country. A disagreeing Wikidata id
      -- or region vetoes it -- two real cities of one name in one country.
      select a.id, b.id, a.name, b.name,
             coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 10000, false),
             case when coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 10000, false)
                  then 0.97 else 0.85::numeric end,
             case when coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 10000, false)
                  then 'name_exact_geo' else 'name_exact_no_geo' end,
             public.haversine_m(a.lat,a.lng,b.lat,b.lng),
             a.q, a.f, a.c_at, b.q, b.f, b.c_at
      from live a join live b on a.country_id = b.country_id and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 4
        and not (a.qid is not null and b.qid is not null and a.qid <> b.qid)
        and not coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) > 50000, false)
        and not (a.region_name is not null and b.region_name is not null
                 and public.dedup_despace(a.region_name) <> public.dedup_despace(b.region_name))
      union all
      -- name_qualifier: "X, <own country or region>" is the name X with a
      -- qualifier. The base row must carry a gazetteer id, so the claim never
      -- rests on the name alone.
      -- Orientation is PINNED, not scored. The caller's canonical pick is
      -- quality->featured->oldest, and for this arm that is the wrong question:
      -- which row survives is decided by which one carries the qualifier, never
      -- by which one happens to score higher. Today all 25 pairs would orient
      -- correctly under scoring anyway -- a shell with a higher completeness
      -- score would silently rename Berlin to "Berlin, Germany", so the constants
      -- below remove that possibility instead of relying on it not happening.
      select a.id, b.id, a.name, b.name,
             true, 0.95::numeric, 'name_qualifier',
             public.haversine_m(a.lat,a.lng,b.lat,b.lng),
             1::numeric, true, a.c_at, 0::numeric, false, b.c_at
      from live a join live b
        on a.country_id = b.country_id and a.id <> b.id
       and b.base = a.dsp and b.base <> b.dsp
      where length(a.dsp) >= 3
        and a.qid is not null and b.qid is null
        and public.dedup_despace(b.tail) in (
              public.dedup_despace(a.cname), lower(a.ccode), public.dedup_despace(a.region_name))
        and coalesce(public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 25000, true)
    ) u order by is_auto desc, conf desc limit 800 $q$
  when 'personality' then $q$
    with live as (
      select id, name, wikidata_qid, birth_date, public.dedup_despace(name) dsp,
             quality_score::numeric q, is_featured::boolean f, created_at::timestamptz c
      from public.personalities
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           ((a.wikidata_qid is not null and a.wikidata_qid = b.wikidata_qid)
            or (a.birth_date is not null and a.birth_date = b.birth_date)) is_auto,
           case when (a.wikidata_qid is not null and a.wikidata_qid = b.wikidata_qid)
                  or (a.birth_date is not null and a.birth_date = b.birth_date)
                then 0.97 else 0.75::numeric end conf,
           case when (a.wikidata_qid is not null and a.wikidata_qid = b.wikidata_qid)
                  or (a.birth_date is not null and a.birth_date = b.birth_date)
                then 'despace_corroborated' else 'despace_namesake' end reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'hotel' then $q$
    with live as (
      select id, name, city_id, latitude::numeric lat, longitude::numeric lng,
             public.dedup_despace(name) dsp,
             null::numeric q, featured::boolean f, created_at::timestamptz c
      from public.hotels
      where duplicate_of_id is null and city_id is not null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           (a.lat is not null and b.lat is not null
            and public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 150) is_auto,
           case when a.lat is not null and b.lat is not null
                 and public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 150
                then 0.96 else 0.80::numeric end conf,
           case when a.lat is not null and b.lat is not null
                 and public.haversine_m(a.lat,a.lng,b.lat,b.lng) < 150
                then 'despace_geo' else 'despace_no_geo' end reason,
           public.haversine_m(a.lat,a.lng,b.lat,b.lng) dm,
           a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.city_id = b.city_id and a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'queer_village' then $q$
    with live as (
      select id, name, city_id, public.dedup_despace(name) dsp,
             completeness_score::numeric q, featured::boolean f, created_at::timestamptz c
      from public.queer_villages
      where duplicate_of_id is null and city_id is not null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           true is_auto, 0.96::numeric conf, 'despace_same_city' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.city_id = b.city_id and a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    limit 800 $q$
  when 'organization' then $q$
    with live as (
      select id, name, city_id, website_domain, public.dedup_despace(name) dsp,
             completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.organizations
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           (a.website_domain is not null and a.website_domain = b.website_domain) is_auto,
           case when a.website_domain is not null and a.website_domain = b.website_domain
                then 0.96 else 0.80::numeric end conf,
           case when a.website_domain is not null and a.website_domain = b.website_domain
                then 'despace_domain' else 'despace_same_city' end reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
      and ((a.website_domain is not null and a.website_domain = b.website_domain)
           or (a.city_id is not null and a.city_id = b.city_id))
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'group' then $q$
    with live as (
      select id, name, nullif(lower(btrim(coalesce(city,''))),'') cty,
             public.dedup_despace(name) dsp,
             member_count::numeric q, featured::boolean f, created_at::timestamptz c
      from public.community_groups
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           (a.cty is not null and a.cty = b.cty) is_auto,
           case when a.cty is not null and a.cty = b.cty then 0.95 else 0.70::numeric end conf,
           case when a.cty is not null and a.cty = b.cty
                then 'despace_same_city' else 'despace_only' end reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
    order by is_auto desc limit 800 $q$
  when 'milestone' then $q$
    with live as (
      select id, title, extract(year from date) yr, public.dedup_despace(title) dsp,
             (status = 'published')::int::numeric q, false::boolean f, created_at::timestamptz c
      from public.milestones
      where duplicate_of_id is null and date is not null)
    select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
           true is_auto, 0.95::numeric conf, 'title_year' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.yr = b.yr and a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 6
    limit 800 $q$
  -- news: same feed, same day, same despaced title AND a byte-identical body.
  -- A shared headline alone is multi-outlet coverage -- a news_stories concern
  -- that must never merge -- so the identity has to come from the article
  -- itself. is_auto is unconditionally true here: the join IS the auto gate,
  -- and a news pair that does not clear it is dropped rather than queued (see
  -- the guards in the loop below).
  --
  -- Only two arms, both measured on the live corpus:
  --   content        17 pairs. Byte-identical bodies behind the same headline
  --                  on the same day from the same feed. Spot-checked: they are
  --                  Google-News re-ingests of one article under different
  --                  opaque token URLs ("Senegal's Prime Minister Pushes for
  --                  Anti-LGBT Law" x4, "Turkey puts 11 on trial" x4).
  --   canonical_url   0 pairs today, but it is a URL identity and cannot be
  --                  wrong -- only 4 canonical_urls in the whole table are
  --                  shared at all, max 2 rows each.
  --
  -- image_hash and excerpt were tried and REJECTED as arms. They are not
  -- identities, they are reuse: 5,120 rows share an image_hash with some other
  -- row, one image is reused across 104 articles, and 83 hashes recur 10+
  -- times (outlets reuse a section/stock image). Between them those two arms
  -- contributed 19 of the 36 pairs the wider gate produced, including its only
  -- live candidate -- "Summer Travel and LGBTQ Music", which matched on image
  -- alone while its body and excerpt both differed, i.e. not a duplicate.
  --
  -- No 90-day window. Every one of the 17 real duplicates was published
  -- Feb-Apr 2026; a 90-day cutoff (which the other types use to bound a fuzzy
  -- join) would have made a rule that is exact hide every case it exists for.
  -- length(content) >= 32 keeps a trivially short shared stub from ever
  -- standing in as an identity.
  when 'news' then $q$
    with live as (
      select id, title, canonical_url, content,
             source_id, published_at::date pday, public.dedup_despace(title) dsp,
             quality_score::numeric q, is_featured::boolean f, created_at::timestamptz c
      from public.news_articles
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.title a_title, b.title b_title,
           true is_auto, 0.99::numeric conf, 'same_source_identical_body' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b
      on a.source_id = b.source_id and a.pday = b.pday and a.id < b.id and a.dsp = b.dsp
     and ( (a.content is not null and length(a.content) >= 32 and a.content = b.content)
        or (a.canonical_url is not null and a.canonical_url <> '' and a.canonical_url = b.canonical_url) )
    where length(a.dsp) >= 6
    limit 800 $q$
  when 'country' then $q$
    with live as (
      select id, name, code, public.dedup_despace(name) dsp,
             content_completeness_score::numeric q, false::boolean f, created_at::timestamptz c
      from public.countries
      where duplicate_of_id is null)
    select a.id a_id, b.id b_id, a.name a_title, b.name b_title,
           true is_auto, 0.95::numeric conf, 'name_exact_iso' reason,
           null::double precision dm, a.q aq, a.f af, a.c ac, b.q bq, b.f bf, b.c bc
    from live a join live b on a.id < b.id and a.dsp = b.dsp
    where length(a.dsp) >= 4
      and not (a.code is not null and b.code is not null and upper(a.code) <> upper(b.code))
    limit 800 $q$
  else null end;

  if v_sql is null then raise exception 'unsupported type %', p_type; end if;

  for r in execute v_sql loop
    -- rejection memory: an admin already said "not a duplicate"
    if (case when p_mode='dry_run' then exists (select 1 from public.dedup_review_queue q where q.entity_type=p_type and q.status='rejected' and least(q.keep_id,q.drop_id)=least(r.a_id,r.b_id) and greatest(q.keep_id,q.drop_id)=greatest(r.a_id,r.b_id) and (p_type not in ('event','venue') or q.decision_kind='human_distinct' or q.evidence_fingerprint is not distinct from api_private.dedup_pair_fingerprint(p_type,r.a_id,r.b_id))) else api_private.dedup_pair_blocked(p_type,r.a_id,r.b_id) end) then v_skipped := v_skipped + 1; continue; end if;

    -- News is fully automatic: auto-merge or drop, never a human. Dormant with
    -- the current gate (is_auto is always true) but it keeps the promise if the
    -- gate ever grows a non-auto arm again.
    if p_type = 'news' and not r.is_auto then
      v_skipped := v_skipped + 1; continue;
    end if;

    -- canonical pick: quality desc -> featured -> oldest
    if (coalesce(r.aq,-1) >  coalesce(r.bq,-1))
       or (coalesce(r.aq,-1) = coalesce(r.bq,-1) and coalesce(r.af,false) and not coalesce(r.bf,false))
       or (coalesce(r.aq,-1) = coalesce(r.bq,-1) and coalesce(r.af,false) = coalesce(r.bf,false) and r.ac <= r.bc)
    then v_keep := r.a_id; v_drop := r.b_id; v_keep_t := r.a_title; v_drop_t := r.b_title;
    else v_keep := r.b_id; v_drop := r.a_id; v_keep_t := r.b_title; v_drop_t := r.a_title; end if;

    if p_mode = 'dry_run' then
      if r.is_auto then v_would_merge := v_would_merge + 1;
      else v_would_queue := v_would_queue + 1; end if;
      continue;
    end if;

    if r.is_auto and p_mode = 'full' then
      if v_merged >= p_merge_cap then v_capped := v_capped + 1; continue; end if;
      begin
        if p_type = 'venue' then v_result := public.merge_venues(v_keep, v_drop);
        elsif p_type = 'city' then v_result := public.merge_cities(v_keep, v_drop);
        else v_result := public.merge_entities(p_type => p_type, p_keep_id => v_keep, p_drop_id => v_drop);
        end if;
        v_audit := (v_result->>'audit_id')::uuid;
        v_merged := v_merged + 1;
        update public.dedup_review_queue
           set status = 'superseded', reviewed_at = now()
         where status = 'open' and entity_type = p_type
           and (keep_id = v_drop or drop_id = v_drop);
        perform public._dedup_write_corroboration_signal(p_type, v_keep, v_drop, v_audit, r.reason);
      exception when others then
        -- The counter alone made a THROWING merge indistinguishable from a
        -- skipped candidate: both land in v_skipped and the summary reports a
        -- number with no cause. Keep the count, surface the first reason.
        --
        -- But NOT every throw here is a fault. When one venue exists in three
        -- copies -- "Boys Sauna" in Gijon and "Boys-Sauna" twice in Oviedo, all
        -- at C/. Luis Braille 1 -- the run generates all three pairs, and the
        -- first merge repoints the third row via the dup_children update inside
        -- _venue_merge_core. The remaining pair then hits that function's own
        -- guards ('drop venue already merged' / 'keep venue is itself a
        -- duplicate') and raises. That is the chain collapsing CORRECTLY, and
        -- reporting it as a merge failure would cry wolf on the most ordinary
        -- multi-copy case there is.
        --
        -- Classified by STATE, not by matching the message text: the guard
        -- wording lives in another function and a reworded raise would silently
        -- turn every chain collision back into a false alarm.
        --
        -- Scoped to venue rather than made generic. Every merge core raises on an
        -- already-merged row, so the other 11 types have the same latent case, but
        -- a generic check means a dynamic lookup across 12 tables inside an
        -- exception handler. Venue is what this migration measured and what the
        -- capped first pass in 20330101100400 asserts on; the rest keep their
        -- existing behaviour (counted as a skip, reported as merge_error) rather
        -- than getting an untested change smuggled in here.
        v_skipped := v_skipped + 1;
        if p_type = 'venue' and exists (
             select 1 from public.venues
              where id in (v_keep, v_drop) and duplicate_of_id is not null) then
          v_chained := v_chained + 1;
        elsif p_type = 'event' and exists (select 1 from public.events where id in (v_keep,v_drop) and duplicate_of_id is not null) then
          v_chained := v_chained + 1;
        elsif v_first_error is null then
          v_first_error := left(sqlerrm, 300);
        end if;
      end;
    else
      -- The load-bearing half of the promise. This branch is reached by an
      -- auto-eligible pair whenever mode <> 'full', so gating on is_auto above
      -- is not enough -- a flip of admin_automations.conditions.mode back to
      -- queue_only would otherwise put news in front of a human again.
      if p_type = 'news' then v_skipped := v_skipped + 1; continue; end if;
      if v_queued >= v_queue_cap then v_capped := v_capped + 1; continue; end if;
      -- Events carry the fields the decision actually turns on. Every one of the 50
      -- event pairs rejected to date hinged on the start time, and the old payload
      -- (two titles, a null distance and a match_type) did not carry it -- so the
      -- reviewer had to leave the inbox to tell a duplicate from a second showtime.
      if p_type = 'event' then
        v_cluster := jsonb_build_object(
          'keep', public._dedup_event_cluster_side(v_keep),
          'drop', public._dedup_event_cluster_side(v_drop),
          'distance_m', r.dm, 'match_type', r.reason, 'auto_eligible', r.is_auto);
      -- Venues have the same problem events had: all 4 pairs a human ever rejected
      -- turned on the street address, and the generic payload below does not carry
      -- it. See 20330101100050.
      elsif p_type = 'venue' then
        v_cluster := jsonb_build_object(
          'keep', public._dedup_venue_cluster_side(v_keep),
          'drop', public._dedup_venue_cluster_side(v_drop),
          'distance_m', r.dm, 'match_type', r.reason, 'auto_eligible', r.is_auto);
      else
        v_cluster := jsonb_build_object(
          'keep', jsonb_build_object('id', v_keep, 'title', v_keep_t),
          'drop', jsonb_build_object('id', v_drop, 'title', v_drop_t),
          'distance_m', r.dm, 'match_type', r.reason, 'auto_eligible', r.is_auto);
      end if;
      insert into public.dedup_review_queue
        (entity_type, keep_id, drop_id, cluster, confidence, reason, source)
      values (p_type, v_keep, v_drop, v_cluster, r.conf, r.reason, 'sweep')
      on conflict do nothing;
      get diagnostics v_ins = row_count;
      if v_ins > 0 then
        v_queued := v_queued + 1;
        perform public._dedup_set_needs_attention(p_type, v_keep, true);
        perform public._dedup_set_needs_attention(p_type, v_drop, true);
      end if;
    end if;
  end loop;

  if p_mode = 'full' and v_merged > 0 then
    perform public.collapse_entity_dup_chains(p_type);
  end if;

  return jsonb_build_object('type', p_type, 'mode', p_mode,
    'auto_merged', v_merged, 'queued', v_queued, 'skipped', v_skipped, 'capped', v_capped,
    'would_merge', v_would_merge, 'would_queue', v_would_queue,
    'chain_skipped', v_chained, 'merge_error', v_first_error,
    'scope',case when p_type='event' or nullif(current_setting('app.dedup_anchor_ids',true),'') is not null then 'bounded_batch' else 'full' end);
end; $function$
;

CREATE OR REPLACE FUNCTION public.run_dedup_review_autoapprove(p_min_confidence numeric DEFAULT 0.80, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_automation_id uuid; v_run_id bigint; v_enabled boolean;
  v_started_at timestamptz := now();
  r record;
  v_keep uuid; v_hops int;
  v_dup uuid;
  v_approved int := 0; v_resolved_stale int := 0; v_skipped int := 0;
  v_tbl text;
BEGIN
  PERFORM public.assert_admin_or_internal();
  SELECT id, enabled INTO v_automation_id, v_enabled
  FROM public.admin_automations WHERE slug = 'dedup_review_autoapprove';

  INSERT INTO public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  VALUES (v_automation_id, 'dedup_review_autoapprove', v_started_at, 'success', 0, 0)
  RETURNING id INTO v_run_id;

  IF v_automation_id IS NOT NULL AND v_enabled IS DISTINCT FROM true THEN
    UPDATE public.admin_automation_runs
       SET finished_at = now(), summary = jsonb_build_object('skipped', true, 'reason', 'paused')
     WHERE id = v_run_id;
    UPDATE public.admin_automations SET last_run_at = v_started_at, last_run_status = 'paused'
     WHERE id = v_automation_id;
    RETURN jsonb_build_object('skipped', true, 'reason', 'paused');
  END IF;

  FOR r IN
    SELECT q.id, q.entity_type, q.keep_id, q.drop_id
    FROM public.dedup_review_queue q
    WHERE q.status = 'open'
      AND q.confidence >= p_min_confidence
      AND q.entity_type <> 'personality'
      AND (q.entity_type not in ('event','venue') or (
        coalesce((q.cluster->>'auto_eligible')::boolean,false)
        and case q.entity_type when 'venue' then api_private.venue_pair_auto_eligible(q.keep_id,q.drop_id,q.reason)
        else (select api_private.event_identity_reason(a.document,b.document) in ('event_identity_instant','festival_identity_range','event_verified_alias')
          from api_private.content_identity_cache a join api_private.content_identity_cache b on b.entity_type='event' and b.entity_id=q.drop_id
          where a.entity_type='event' and a.entity_id=q.keep_id) end))
      AND NOT (q.entity_type = 'city' AND q.confidence < 0.95)
      AND coalesce(q.reason, '') NOT IN ('umbrella_overlap_containment', 'umbrella_nested_duplicate')
    ORDER BY q.created_at
    LIMIT greatest(p_limit, 0)
  LOOP
    BEGIN
      v_tbl := CASE r.entity_type
        WHEN 'marketplace' THEN 'marketplace_listings'
        WHEN 'news' THEN 'news_articles'
        WHEN 'city' THEN 'cities'
        WHEN 'country' THEN 'countries'
        WHEN 'venue' THEN 'venues'
        WHEN 'hotel' THEN 'venues'
        WHEN 'event' THEN 'events'
        WHEN 'organization' THEN 'organizations'
        WHEN 'milestone' THEN 'milestones'
        WHEN 'queer_village' THEN 'queer_villages'
        WHEN 'group' THEN 'community_groups'
        ELSE NULL
      END;
      IF v_tbl IS NULL THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      EXECUTE format('SELECT duplicate_of_id FROM public.%I WHERE id = $1', v_tbl)
        INTO v_dup USING r.drop_id;
      IF v_dup IS NOT NULL THEN
        UPDATE public.dedup_review_queue
           SET status = 'superseded', reviewed_at = now(),
               reviewer_note = 'auto: drop side already merged (stale pair)'
         WHERE id = r.id;
        v_resolved_stale := v_resolved_stale + 1;
        CONTINUE;
      END IF;

      v_keep := r.keep_id; v_hops := 0;
      LOOP
        EXECUTE format('SELECT duplicate_of_id FROM public.%I WHERE id = $1', v_tbl)
          INTO v_dup USING v_keep;
        EXIT WHEN v_dup IS NULL OR v_hops >= 8;
        v_keep := v_dup; v_hops := v_hops + 1;
      END LOOP;

      IF v_keep = r.drop_id THEN
        UPDATE public.dedup_review_queue
           SET status = 'superseded', reviewed_at = now(),
               reviewer_note = 'auto: already merged in reverse direction (stale pair)'
         WHERE id = r.id;
        v_resolved_stale := v_resolved_stale + 1;
        CONTINUE;
      END IF;

      IF v_keep = r.keep_id THEN
        PERFORM public.approve_dedup_review(r.id);
      ELSE
        PERFORM public.approve_dedup_review(r.id, v_keep);
      END IF;
      v_approved := v_approved + 1;
    EXCEPTION WHEN OTHERS THEN
      v_skipped := v_skipped + 1;
    END;
  END LOOP;

  UPDATE public.admin_automation_runs
     SET finished_at = now(),
         items_changed = v_approved + v_resolved_stale,
         summary = jsonb_build_object('approved', v_approved,
           'resolved_stale', v_resolved_stale, 'skipped', v_skipped,
           'min_confidence', p_min_confidence, 'limit', p_limit)
   WHERE id = v_run_id;
  UPDATE public.admin_automations SET last_run_at = v_started_at, last_run_status = 'success'
   WHERE id = v_automation_id;

  RETURN jsonb_build_object('approved', v_approved,
    'resolved_stale', v_resolved_stale, 'skipped', v_skipped);
END $function$
;


