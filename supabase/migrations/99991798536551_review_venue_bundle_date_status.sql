-- Date-only event starts are UTC calendar sentinels, not prior-day local
-- instants. Supply only the per-bound precision metadata needed by the
-- grouped venue editor. Keep unconfirmed/postponed members visible for
-- research, but prevent venue batch decisions on inactive occurrences.
-- No content rows, reviews, schedules, grants or worklist membership change.
do $patch$
declare
  p record;
  v_oid oid;
  v_src text;
  v_code text;
  v_meta jsonb;
  v_before text;
  n integer;
begin
  for p in select * from (values
    ('public.get_admin_review_venue_bundle(text,uuid,text)',
     $old$'start_date',m.start_date,
   'timezone',m.timezone$old$,
     $new$'start_date',m.start_date,'end_date',ed.end_date,
   'start_date_precision',ed.field_provenance#>>'{start_date,precision}',
   'end_date_precision',ed.field_provenance#>>'{end_date,precision}',
   'event_status',ed.status,'date_status',ed.date_status,
   'timezone',m.timezone$new$),
    ('public.get_admin_review_venue_bundle(text,uuid,text)',
     $old$where name_key=p_name_key and city_id=p_city_id order by start_date,event_id limit 1000) m
 left join lateral$old$,
     $new$where name_key=p_name_key and city_id=p_city_id order by start_date,event_id limit 1000) m
 join public.events ed on ed.id=m.event_id
 left join lateral$new$),
    ('public.decide_admin_review_venue_bundle(uuid,text,uuid,uuid,jsonb)',
     $old$   select * into strict prev from public.events where id=m.event_id;$old$,
     $new$   select * into strict prev from public.events where id=m.event_id for update;
   if prev.status is distinct from 'active' then
     raise exception 'Review the occurrence status before linking this venue';end if;$new$)
  ) parts(signature,old_text,new_text)
  loop
    v_oid:=to_regprocedure(p.signature);
    if v_oid is null then raise exception 'Review venue bundle function missing: %',p.signature; end if;
    select pg_get_functiondef(v_oid),regexp_replace(pg_get_functiondef(v_oid), '--[^' || chr(10) || ']*', '', 'g'),
      to_jsonb(proc)-'prosrc'-'prosqlbody'
      into v_src,v_code,v_meta from pg_proc proc where oid=v_oid;
    n:=(length(v_code)-length(replace(v_code,p.old_text,'')))/length(p.old_text);
    if (length(v_code)-length(replace(v_code,p.new_text,'')))/length(p.new_text)=1 and n=0 then
      continue;
    end if;
    if n<>1 or (length(v_src)-length(replace(v_src,p.old_text,'')))/length(p.old_text)<>1
       or position(p.new_text in v_code)>0 then
      raise exception 'Venue bundle anchor changed: %',p.signature;
    end if;
    v_before:=v_src;
    execute replace(v_before,p.old_text,p.new_text);
    if v_meta is distinct from (
      select to_jsonb(proc)-'prosrc'-'prosqlbody' from pg_proc proc where oid=v_oid
    ) then raise exception 'Venue bundle function metadata changed'; end if;
  end loop;
end
$patch$;
