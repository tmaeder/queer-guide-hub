-- Source-only private cruising directories cannot attest the imported tags
-- independently. Avoid producing new unsupported machine proposals; do not
-- modify existing suggestions, reviewed assignments, receipts or privacy gates.
-- The city-only location trigger runs AFTER the tag trigger on INSERT, so use
-- the already-established safety_gated flag and the exact directory identity.
create or replace function api_private.skip_gated_directory_import_tag(
 p_type text,p_id uuid,p_category text,p_gated boolean,p_source text,p_website text,p_evidence_url text
) returns boolean language sql stable set search_path='' as $fn$
 select coalesce(
   p_type='venue' and p_category='cruising' and p_gated is true
   and p_source='gays-cruising' and nullif(btrim(p_website),'') is null
   and auth.uid() is null and coalesce(current_setting('app.entity_tag_mode',true),'') <> 'review'
   and (nullif(btrim(p_evidence_url),'') is null or public.url_host(p_evidence_url)='gays-cruising.com')
   and not exists(select 1 from public.venue_sources s where s.venue_id=p_id
     and (s.source_slug is distinct from 'gays-cruising'
       or (nullif(btrim(s.source_url),'') is not null and public.url_host(s.source_url) is distinct from 'gays-cruising.com'))),
 false)
$fn$;
revoke all on function api_private.skip_gated_directory_import_tag(text,uuid,text,boolean,text,text,text)
 from public,anon,authenticated;

-- Alter exactly the two imported-tag producer call sites. Unlike an early
-- return from the entity trigger this leaves reviewed tags, editor removals,
-- mapped fields and all other source/evidence decisions on their native path.
do $migration$
declare
 d text:=pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure);
 a text:=$anchor$PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,v_slug,
       jsonb_build_object('raw_label',v_tag,'source_url',v_url,'origin','imported-tag',
         'fingerprint',md5(coalesce(v_url,'')||'|'||v_tag),
         'review_requirement','explicit-provider-or-programme-evidence'));$anchor$;
 b text:=$anchor$PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,coalesce(v_slug,btrim(v_tag)),
       jsonb_build_object('raw_label',v_tag,'source_url',v_url,'origin','imported-tag','fingerprint',md5(coalesce(v_url,'')||'|'||v_tag)));$anchor$;
 g text:=$guard$IF NOT api_private.skip_gated_directory_import_tag(v_type,NEW.id,v_row->>'category',
       (v_row->>'safety_gated')::boolean,v_row->>'data_source',v_row->>'website',v_url) THEN
       $guard$;
begin
 if d is null then raise exception 'entity tag producer missing'; end if;
 if (length(d)-length(replace(d,g,'')))/length(g)=2 then return; end if;
 if position(g in d)>0 or (length(d)-length(replace(d,a,'')))/length(a)<>1
    or (length(d)-length(replace(d,b,'')))/length(b)<>1 then
   raise exception 'private directory tag guard: producer anchors changed';
 end if;
 execute replace(replace(d,a,g||a||E'\n     END IF;'),b,g||b||E'\n     END IF;');
end;
$migration$;
