-- Saved translations identify the same canonical city, without changing any
-- event, captured programme content, publication decision or hold.
set local lock_timeout='5s';
do $city_labels$
declare d text; anchor text:=$a$and public.city_canonical_key(s.normalized_data#>>'{location,city}')=public.city_canonical_key(ci.name)$a$;
 lock_anchor text:='for share of e skip locked';
begin
 d:=regexp_replace(pg_get_functiondef('api_private.reconcile_festival_occurrence_duplicates(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
  or (length(d)-length(replace(d,lock_anchor,'')))/length(lock_anchor)<>1
 then raise exception 'Festival duplicate city contract changed';end if;
 d:=replace(d,anchor,$a$and (public.city_canonical_key(s.normalized_data#>>'{location,city}')=public.city_canonical_key(ci.name)
    or exists(select 1 from jsonb_each(case when jsonb_typeof(ci.name_i18n)='object' then ci.name_i18n else '{}'::jsonb end) localized
     where jsonb_typeof(localized.value)='string' and length(btrim(localized.value#>>'{}'))>=2
      and lower(btrim(s.normalized_data#>>'{location,city}'))=lower(btrim(localized.value#>>'{}'))))$a$);
 execute replace(d,lock_anchor,'for share of e,ci skip locked');
end $city_labels$;
