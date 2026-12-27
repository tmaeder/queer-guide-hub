-- review_default_deny closes cases the review AI could not verify. For a duplicate pair that is the wrong
-- default: "not sure" was stored as "not a duplicate", both entries stayed public, and the shared-link and
-- title searches never offer a rejected pair again. 169 event pairs were closed this way since 2026-12-18,
-- 161 of them with both events still separate; read by hand, most are the same event.
--
-- 1. Clear pairs are merged automatically (reversible with unmerge_entities).
-- 2. Unclear event pairs stay open for a person.
-- 3. The 161 pairs are reopened.
--
-- "Clear" means: same start time, same city, the same place by link or name, and the same title once case,
-- accents, the year, the venue's own name and a note in brackets on one side are ignored. Checked by hand on
-- the 161: 55 match, all the same event. None of the pairs a person ever called different matches.
create or replace function api_private.event_name_tokens(p text) returns text[] language sql immutable set search_path to '' as $$
 select coalesce(array_agg(distinct t),'{}') from regexp_split_to_table(lower(extensions.unaccent('extensions.unaccent'::regdictionary,
  regexp_replace(regexp_replace(coalesce(p,''),'&rsquo;|&#8217;|&#0?39;|[’''`´]','','g'),'&amp;|&#0?38;|&',' and ','g'))),'[^[:alnum:]]+') t
 where t<>'' and t<>all(array['the','a','an','at','im','in','der','die','das','le','la','les','de','und','and','of'])
$$;
-- "Kino Rex" and "Rex 2" agree, "Rex 1" and "Rex 2" do not. A missing name never agrees.
create or replace function api_private.event_venue_names_agree(a text,b text) returns boolean language sql immutable set search_path to '' as $$
 select case when nullif(btrim(a),'') is null or nullif(btrim(b),'') is null then false else (
  select (array_to_string(d.x,'')=array_to_string(d.y,'') or public.dedup_despace(a)=public.dedup_despace(b)
    or exists(select 1 from unnest(d.x) t where t=any(d.y) and length(t)>=3 and t!~'^\d+$'
      and t<>all(array['bar','club','klub','kino','cafe','pub','sauna','theater','theatre','lounge','queer','gay','hotel','restaurant','haus','city','park','platz','raum']))
    or (length(public.dedup_despace(a))>=6 and position(public.dedup_despace(a) in public.dedup_despace(b))>0)
    or (length(public.dedup_despace(b))>=6 and position(public.dedup_despace(b) in public.dedup_despace(a))>0))
   and not (cardinality(d.nx)>0 and cardinality(d.ny)>0 and d.nx<>d.ny)
  from (select x,y,array(select t from unnest(x) t where t~'^\d+$' order by 1) nx,array(select t from unnest(y) t where t~'^\d+$' order by 1) ny
   from (select api_private.event_name_tokens(a) x,api_private.event_name_tokens(b) y) z) d) end
$$;
create or replace function api_private.event_pair_clearly_same(p_a uuid,p_b uuid) returns boolean language sql stable security definer set search_path to '' as $$
 select coalesce((select a.duplicate_of_id is null and b.duplicate_of_id is null and a.id<>b.id and a.start_date=b.start_date and a.city_id=b.city_id
   and (a.venue_id is null or b.venue_id is null or a.venue_id=b.venue_id)
   and (coalesce(a.venue_id=b.venue_id,false) or api_private.event_venue_names_agree(a.venue_name,b.venue_name))
   and (select (cardinality(ta)>0 and ta=tb) or public.dedup_despace(na)=public.dedup_despace(nb) from (
     select na,nb,array(select t from unnest(api_private.event_name_tokens(na)) t where t<>all(v.w) and t!~'^20\d\d$' order by 1) ta,
      array(select t from unnest(api_private.event_name_tokens(nb)) t where t<>all(v.w) and t!~'^20\d\d$' order by 1) tb
     from (select api_private.event_name_tokens(a.venue_name)||api_private.event_name_tokens(b.venue_name) w) v,
      (select case when a.title~'\(' and b.title~'\(' then a.title else regexp_replace(a.title,'\s*\([^)]*\)','','g') end na,
        case when a.title~'\(' and b.title~'\(' then b.title else regexp_replace(b.title,'\s*\([^)]*\)','','g') end nb) n) x)
  from public.events a,public.events b where a.id=p_a and b.id=p_b),false)
$$;
revoke all on function api_private.event_name_tokens(text),api_private.event_venue_names_agree(text,text),
 api_private.event_pair_clearly_same(uuid,uuid) from public,anon,authenticated;
grant execute on function api_private.event_pair_clearly_same(uuid,uuid) to service_role;

do $patch$
declare r record; v_def text;
begin
 for r in select * from (values
  ('public.run_dedup_review_autoapprove(numeric,integer)',
   $a$or (q.entity_type = 'event' and api_private.same_verified_festival_occurrence(q.keep_id, q.drop_id))$a$,
   $b$or (q.entity_type = 'event' and api_private.same_verified_festival_occurrence(q.keep_id, q.drop_id))
        or (q.entity_type = 'event' and api_private.event_pair_clearly_same(q.keep_id, q.drop_id))$b$),
  ('api_private.run_review_default_deny(integer,boolean)',
   $a$and not (wl.item->>'queue_type' = 'dedup-review' and wl.item#>>'{meta,reason}' = 'google_place_id')$a$,
   $b$and not (wl.item->>'queue_type' = 'dedup-review' and (wl.item#>>'{meta,reason}' = 'google_place_id' or wl.item->>'content_type' in ('event','events')))$b$)
 ) x(fn,a,b) loop
  v_def:=pg_get_functiondef(r.fn::regprocedure);
  if position(r.b in v_def)>0 then continue;end if; -- functiondef-assert-ok: idempotence test on code no comment contains
  if (length(v_def)-length(replace(v_def,r.a,'')))/length(r.a)<>1 then raise exception 'anchor not found exactly once in %',r.fn;end if;
  execute replace(v_def,r.a,r.b);
 end loop;
end $patch$;

update public.dedup_review_queue q set status='open',reviewer_note=null,reviewed_at=null
from public.events a,public.events b
where q.entity_type='event' and q.status='rejected' and q.reviewer_id is null and q.reviewer_note like 'Default deny:%'
 and a.id=q.keep_id and b.id=q.drop_id and a.duplicate_of_id is null and b.duplicate_of_id is null
 and not exists(select 1 from public.dedup_review_queue o where o.entity_type='event' and o.id<>q.id
  and least(o.keep_id,o.drop_id)=least(q.keep_id,q.drop_id) and greatest(o.keep_id,o.drop_id)=greatest(q.keep_id,q.drop_id)
  and (o.status='open' or o.decision_kind='human_distinct' or (o.status='rejected' and o.created_at>q.created_at)));

-- Paused on 2026-12-27 for this fix.
update public.admin_automations set enabled=true where slug='review_default_deny' and not enabled;
select cron.schedule('review_default_deny',a.schedule,a.action->>'command') from public.admin_automations a
where a.slug='review_default_deny' and a.action ? 'command' and not exists(select 1 from cron.job where jobname='review_default_deny');
