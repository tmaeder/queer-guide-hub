begin;
set local lock_timeout = '5s';
-- CMS edits to source copy must not leave the previous translation on screen.
create function public.sync_tour_source_copy()
returns trigger language plpgsql set search_path = '' as $copy$
begin
 new.description := concat_ws(E'\n\n',nullif(btrim(new.summary),''),nullif(btrim(new.schedule_note),''));
 if tg_op='UPDATE' then
  if new.description is distinct from old.description then new.description_i18n := '{}'::jsonb; end if;
  if new.title is distinct from old.title then new.title_i18n := '{}'::jsonb; end if;
 end if;
 return new;
end;
$copy$;
create trigger tour_source_copy before insert or update of title,summary,schedule_note on public.tour_departures
for each row execute function public.sync_tour_source_copy();
-- Search translated display text without matching JSON locale keys.
CREATE OR REPLACE FUNCTION public.list_tours(p_filters jsonb DEFAULT '{}'::jsonb, p_today date DEFAULT CURRENT_DATE, p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
with base as materialized (
  select t.*, e.slug as event_slug from public.tour_departures t
  left join public.events e on e.id=t.event_id
  where t.published and (t.event_id is null or (e.id is not null and e.duplicate_of_id is null
    and e.is_public and e.review_status in ('approved','auto') and coalesce(e.status,'active') <> 'cancelled'))
), filtered as materialized (
  select b.* from base b where
    case when p_filters->>'when' = 'past' then coalesce(b.ends_on,b.starts_on) < p_today
    else coalesce(b.ends_on,b.starts_on,(b.announced_month || '-01')::date + interval '1 month' - interval '1 day',p_today::timestamp) >= p_today end
    and (coalesce(p_filters->>'q','') = '' or concat_ws(' ',b.title,coalesce((select string_agg(value,' ') from jsonb_each_text(b.title_i18n)), ''),b.source_name,b.summary,array_to_string(b.destinations,' ')) ilike '%' || left(p_filters->>'q',160) || '%')
    and (coalesce(p_filters->>'month','') = '' or coalesce(to_char(b.starts_on,'YYYY-MM'),b.announced_month) = p_filters->>'month')
    and (coalesce(p_filters->>'operator','') = '' or b.source_name = p_filters->>'operator')
    and (coalesce(p_filters->>'destination','') = '' or p_filters->>'destination' = any(b.destinations))
    and (coalesce(p_filters->>'type','') = '' or b.tour_type = p_filters->>'type')
    and (coalesce(p_filters->>'audience','') = '' or b.audience = p_filters->>'audience')
    and (coalesce(p_filters->>'length','') = ''
      or (p_filters->>'length' = 'short' and b.duration_days between 1 and 7)
      or (p_filters->>'length' = 'week' and b.duration_days between 8 and 14)
      or (p_filters->>'length' = 'long' and b.duration_days >= 15))
    and (coalesce(p_filters->>'available','false') <> 'true' or p_filters->>'when' = 'past' or b.booking_status = 'on_sale')
), page as (
  select * from filtered order by
    case when p_filters->>'when' = 'past' then starts_on end desc nulls last,
    case when coalesce(p_filters->>'when','') <> 'past' then coalesce(starts_on,(announced_month || '-01')::date) end asc nulls last,
    title,id
  limit least(greatest(coalesce(p_limit,12),1),50) offset greatest(coalesce(p_offset,0),0)
)
select jsonb_build_object(
  'total',(select count(*) from filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(p)) from page p),'[]'::jsonb),
  'destination_risks',public.tour_destination_risks(array(select distinct unnest(country_codes) from page)),
  'operators',(select coalesce(jsonb_agg(x.source_name order by x.source_name),'[]'::jsonb) from (select distinct source_name from base) x),
  'destinations',(select coalesce(jsonb_agg(x.name order by x.name),'[]'::jsonb) from (select distinct unnest(destinations) as name from base) x)
);
$function$;
-- Extend the current guarded application path; retain source locks and editorial protections.
do $tour_translation_application$
declare definition text; anchor text := '(''news_articles'',''title'')';
begin
 definition := regexp_replace(pg_get_functiondef('public.auto_apply_ai_translation(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
 if position('(''tour_departures'',''title'')' in definition)>0
  and position('(''tour_departures'',''description'')' in definition)>0 then return; end if;
 if position(anchor in definition)=0 then raise exception 'Translation application allowlist contract changed'; end if;
 execute replace(definition,anchor,'(''tour_departures'',''title''),(''tour_departures'',''description''),' || anchor);
end;
$tour_translation_application$;
commit;
