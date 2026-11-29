-- Recurrence labels are not activity categories. Use the captured occurrence's
-- explicit format through the existing guarded, audited category repair.
SET LOCAL lock_timeout='5s';
DO $patch$
DECLARE
 definition text:=pg_get_functiondef('api_private.reconcile_source_event_formats(integer,boolean)'::regprocedure);
 sources_anchor constant text:=$anchor$s.source_slug in('qcal','ticketmaster','lgbtnetwork')$anchor$;
 branch_anchor constant text:=$anchor$  or s.source_slug='ticketmaster'$anchor$;
 outxout_branch constant text:=$outxout$  or s.source_slug='outxout'
   and s.source_entity_id='event/'||(s.payload#>>'{raw,event_slug}')
   and s.payload#>>'{raw,event_slug}'~'^[a-z0-9][a-z0-9-]+$'
   and s.source_url='https://outxout.com/'||s.source_entity_id
   and s.payload#>>'{normalized,metadata,url}'=s.source_url
   and s.payload#>>'{normalized,metadata,source}'='outxout'
   and s.payload#>>'{normalized,metadata,source_native_id}'=s.payload#>>'{raw,event_id}'
   and pg_input_is_valid(s.payload#>>'{raw,event_id}','uuid')
   and s.payload#>>'{raw,event_display_name}'=e.title
   and case when pg_input_is_valid(s.payload#>>'{raw,start_date}','timestamptz')
    then (s.payload#>>'{raw,start_date}')::timestamptz=e.start_date else false end
   and case when pg_input_is_valid(s.payload#>>'{raw,end_date}','timestamptz')
    then (s.payload#>>'{raw,end_date}')::timestamptz=e.end_date else false end
   and not exists(select 1 from public.event_sources peer where peer.event_id=e.id and peer.id<>s.id)
  or s.source_slug='ticketmaster'$outxout$;
BEGIN
 IF (length(definition)-length(replace(definition,sources_anchor,'')))/length(sources_anchor)<>1
  OR (length(definition)-length(replace(definition,branch_anchor,'')))/length(branch_anchor)<>1 THEN
  RAISE EXCEPTION 'Publisher format repair contract changed';
 END IF;
 definition:=replace(definition,sources_anchor,$sources$s.source_slug in('qcal','ticketmaster','lgbtnetwork','outxout')$sources$);
 EXECUTE replace(definition,branch_anchor,outxout_branch);
END $patch$;

-- Happy-hour mentions before another programme do not establish its category.
DO $patch$
DECLARE
 definition text:=pg_get_functiondef('api_private.source_explicit_event_format(text)'::regprocedure);
 anchor constant text:=$old$p_title ~* '\mhappy[ -]+hours?\M.*\mand\M'$old$;
 replacement constant text:=$new$p_title ~* '\mhappy[ -]+hours?\M.*(\mand\M|[+&])'$new$;
BEGIN
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Compound publisher format guard changed';
 END IF;
 EXECUTE replace(definition,anchor,replacement);
END $patch$;
