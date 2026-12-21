-- 99991797808326_strengthen_catalogue_body_evidence
--
-- Check complete catalogue bodies and recognize explicit programme evidence.

-- Lock the progress rows before view changes, in the order used by the scanner.
update api_private.catalogue_tag_progress set cursor=null,last_batch_at=null,sweep_completed_at=null;

create function api_private.catalogue_hotel_amenity_slug(p_value text)
returns text language sql immutable parallel safe set search_path='' as $fn$
  select case p_value
    when 'clothing-optional-accepted' then 'clothing-optional'
    when 'clothing optional accepted' then 'clothing-optional'
    when 'wi-fi' then 'wifi'
    when 'free wifi' then 'wifi'
    else p_value end
$fn$;
revoke all on function api_private.catalogue_hotel_amenity_slug(text) from public,anon,authenticated;

do $sources$
declare
  search_definition text:=pg_get_viewdef('api_private.catalogue_search_tag_documents'::regclass,true);
  catalogue_definition text:=pg_get_viewdef('api_private.catalogue_tag_documents'::regclass,true);
  search_anchor constant text:='d.description, g.intro_md, g.route_notes_md, t.long_description';
  labels_anchor constant text:='END AS labels';
  search_body constant text:=$body$d.description, g.intro_md, g.route_notes_md, t.long_description,
    case d.entity_type
      when 'city' then (select concat_ws(E'\n\n',c.description,c.editorial_hook,c.best_time_to_visit,c.local_customs,
        api_private.catalogue_tag_translations(c.description_i18n)) from public.cities c where c.id=d.entity_id)
      when 'country' then (select concat_ws(E'\n\n',c.description,c.editorial_hook,c.editorial_long,
        api_private.catalogue_tag_translations(c.description_i18n)) from public.countries c where c.id=d.entity_id)
      when 'cultural_node' then (select concat_ws(E'\n\n',c.description,
        api_private.catalogue_tag_translations(c.description_i18n)) from public.cultural_nodes c where c.id=d.entity_id)
      when 'festival' then (select f.description from public.festivals f where f.id=d.entity_id)
      when 'group' then (select concat_ws(E'\n\n',c.description,c.rules) from public.community_groups c where c.id=d.entity_id)
      when 'guide' then g.dek
      when 'hotel' then (select concat_ws(E'\n\n',h.description,h.queer_safety_notes,h.accessibility_notes,
        api_private.catalogue_tag_translations(h.description_i18n)) from public.hotels h where h.id=d.entity_id)
      when 'landmark' then (select concat_ws(E'\n\n',p.description,
        api_private.catalogue_tag_translations(p.description_i18n)) from public.geo_places p where p.id=d.entity_id)
      when 'marketplace' then (select concat_ws(E'\n\n',m.description,
        api_private.catalogue_tag_translations(m.description_i18n)) from public.marketplace_listings m where m.id=d.entity_id)
      when 'milestone' then (select concat_ws(E'\n\n',m.description,m.what_changed,m.impact)
        from public.milestones m where m.id=d.entity_id)
      when 'organization' then (select concat_ws(E'\n\n',o.description,o.editorial_hook,o.editorial_long,o.eligibility,
        api_private.catalogue_tag_translations(o.description_i18n)) from public.organizations o where o.id=d.entity_id)
      when 'personality' then (select concat_ws(E'\n\n',p.description,p.bio,
        api_private.catalogue_tag_translations(p.description_i18n)) from public.personalities p where p.id=d.entity_id)
      when 'queer_village' then (select concat_ws(E'\n\n',v.description,v.history,v.editorial_hook,v.best_time_to_visit,
        api_private.catalogue_tag_translations(v.description_i18n)) from public.queer_villages v where v.id=d.entity_id)
      when 'venue' then (select concat_ws(E'\n\n',v.description,v.accessibility_notes,
        api_private.catalogue_tag_translations(v.description_i18n)) from public.venues v where v.id=d.entity_id)
    end$body$;
  search_labels constant text:=$labels$END
    || coalesce(to_jsonb(array(
      select attribute from unnest(case d.entity_type
        when 'venue' then (
          select array[v.category,v.accommodation_type]||v.amenities||v.accessibility_attributes||v.target_groups
            ||array(select s.slug from public.venue_services s where s.is_active and s.slug=any(v.services))
          from public.venues v where v.id=d.entity_id)
        when 'hotel' then (
          select array[h.hotel_type]||h.accessibility_attributes
            ||array(select a.slug from public.amenities a where a.is_active and a.slug=any(
              array(select api_private.catalogue_hotel_amenity_slug(value) from unnest(h.amenities) value)))
          from public.hotels h where h.id=d.entity_id)
        when 'organization' then (
          select o.roles||o.target_groups from public.organizations o where o.id=d.entity_id)
        when 'personality' then (
          select array[p.profession] from public.personalities p where p.id=d.entity_id)
        else '{}'::text[]
      end) a(attribute)
      where lower(attribute) not in ('','other','unknown','general','none','n/a')
    )),'[]'::jsonb) AS labels$labels$;
  collection_anchor constant text:='c.subtitle AS body';
  tour_anchor constant text:='t.summary, t.description) AS body';
  place_anchor constant text:='p.description AS body';
  variant_anchor constant text:=E'n.slug,\n    NULL::text AS body';
begin
  if strpos(search_definition,search_anchor)=0 or strpos(search_definition,labels_anchor)=0
    or strpos(catalogue_definition,collection_anchor)=0 or strpos(catalogue_definition,tour_anchor)=0
    or strpos(catalogue_definition,place_anchor)=0 or strpos(catalogue_definition,variant_anchor)=0
  then raise exception 'Catalogue prose source definitions changed'; end if;
  catalogue_definition:=replace(catalogue_definition,collection_anchor,$body$
    concat_ws(E'\n\n',c.subtitle,c.editor_blurb) AS body$body$);
  catalogue_definition:=replace(catalogue_definition,tour_anchor,$body$t.summary,t.description,t.schedule_note,
    api_private.catalogue_tag_translations(t.title_i18n),api_private.catalogue_tag_translations(t.description_i18n)) AS body$body$);
  catalogue_definition:=replace(catalogue_definition,place_anchor,$body$
    concat_ws(E'\n\n',p.description,api_private.catalogue_tag_translations(p.description_i18n)) AS body$body$);
  catalogue_definition:=replace(catalogue_definition,variant_anchor,$body$n.slug,
    api_private.catalogue_tag_translations(v.label_i18n) AS body$body$);
  execute 'create or replace view api_private.catalogue_tag_documents as '||catalogue_definition;
  execute 'create or replace view api_private.catalogue_search_tag_documents as '||
    replace(replace(search_definition,search_anchor,search_body),labels_anchor,search_labels);
end
$sources$;

create or replace view api_private.catalogue_event_tag_documents as
select 'event'::text as content_type,e.id as entity_id,e.title,e.slug,
  concat_ws(E'\n\n',e.description,e.admission_rules,e.dress_code,e.accessibility_notes,
    api_private.catalogue_tag_translations(e.title_i18n),api_private.catalogue_tag_translations(e.description_i18n)) as body,
  to_jsonb(coalesce(e.tags,'{}'::text[])||coalesce(e.target_groups::text[],'{}'::text[])
    ||coalesce(e.pride_subtypes::text[],'{}'::text[])||coalesce(e.accessibility_attributes,'{}'::text[])
    ||case when e.event_type<>'other' then array[e.event_type] else '{}'::text[] end) as labels
from public.events e where e.is_public and not e.safety_gated and e.duplicate_of_id is null
  and e.review_status in ('approved','auto') and e.status in ('active','unconfirmed','completed');

-- Use normalized text for whole phrases. A tsvector limits both the total
-- positions and positions stored per word in a long document.
create function api_private.catalogue_tag_body_text(p_body text)
returns text
language sql immutable parallel safe set search_path='' as $fn$
  select api_private.catalogue_tag_normalize(replace(translate(
    regexp_replace(
      regexp_replace(
        regexp_replace(coalesce(p_body,''),'(?:https?://|www[.])[^[:space:]<>]+',' ','gi'),
        '</(p|li|div|h[1-6])[^>]*>|<br[^>]*>',' | ','gi'),
      '<[^>]+>',' ','g'),
    E'.!?;\n\r','||||||'),'|',' catalogueparagraphboundary '))
$fn$;

revoke all on function api_private.catalogue_tag_body_text(text) from public,anon,authenticated;

create index catalogue_tag_terms_lexical_first_word
  on api_private.catalogue_tag_terms(split_part(term,' ',1));

do $patch$
declare
  definition text:=pg_get_functiondef('api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean)'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean)'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  body_anchor constant text:=$old$
      to_tsvector('pg_catalog.simple',replace(
        translate(replace(normalize(coalesce(s.source_body,'')),'</p>','</p>|'),E'.!?;\n','|||||'),
        '|',' catalogueparagraphboundary ')) as body_vector
$old$;
  words_anchor constant text:='    from tokenized s cross join lateral unnest(tsvector_to_array(s.title_vector||s.body_vector)) w(word)';
  title_vector_anchor constant text:='to_tsvector(''pg_catalog.simple'',s.heading) as title_vector,';
  shortlist_anchor constant text:='v.first_word=w.word';
  match_anchor constant text:='numnode(v.phrase)=1 or s.title_vector @@ v.phrase or s.body_vector @@ v.phrase';
  topic_anchor constant text:=$old$(?:^|[.\n])[[:blank:]]*(?:this (?:guide|article|event|exhibition|course|film) (?:covers|explores|focuses on|is about|is dedicated to)|(?:theme|topic):)$old$;
  topic_replacement constant text:=$new$(?:^|[.!?\r\n>])[[:blank:]]*(?:this (?:guide|article|event|exhibition|course|film|festival|episode|podcast|programme|program|workshop|panel|profile|essay|resource|tour|edition|collection) (?:covers|explores|examines|focuses on|is about|is dedicated to)|(?:theme|topic|focus):|(?:dieser (?:artikel|leitfaden)|diese (?:veranstaltung|folge)) (?:behandelt|handelt von)|(?:cet article|ce guide|cet événement|cet épisode) (?:porte sur|explore|se concentre sur)|(?:este artículo|esta guía|este evento|este episodio) (?:trata sobre|explora|se centra en))$new$;
  topic_start constant text:=$old$    union all
    select s.entity_id,api_private.catalogue_tag_normalize(topic[1])
$old$;
  topic_scope constant text:=$old$
    where progress.content_type in ('cms_page','cultural_node','event','guide','milestone','news','news_story','topic_cluster','topic_hub')
  ), heading_evidence as (
$old$;
  literals constant text:=$new$
  ), topic_evidence as (
    select s.entity_id,v.id,v.unique_non_attribute and v.structured
      and v.headline_eligible and not v.marketplace_attribute as eligible
    from body_topics s join api_private.catalogue_tag_terms v on v.term=s.label
  ), programme_evidence as (
    -- Reuse the existing publisher programme/service rules, including their
    -- negation and venue-context checks. A prose candidate alone is insufficient.
    select distinct e.entity_id,e.id,true as eligible
    from written_evidence e
    join searchable s on s.entity_id=e.entity_id
    join api_private.catalogue_tag_vocabulary t on t.id=e.id
    where not t.is_adult and not t.is_sensitive
      and t.enrichment_status#>>'{directory_review,require_assignment_review}' is distinct from 'true'
      and case progress.content_type
        when 'event' then t.slug in ('drag','karaoke','film','film-festival','sapphic','bdsm','bondage')
        when 'venue' then t.slug in ('live-music-venue','karaoke','counseling','legal-aid')
        when 'organization' then t.slug in ('counseling','legal-aid')
        else false
      end
      and api_private.literal_tag_excerpt(progress.content_type,t.slug,null,s.source_body) is not null
  ), structured_labels as materialized (
$new$;
begin
  if strpos(code_definition,body_anchor)=0 or strpos(code_definition,words_anchor)=0
    or strpos(code_definition,title_vector_anchor)=0 or strpos(code_definition,shortlist_anchor)=0
    or strpos(code_definition,match_anchor)=0 or strpos(code_definition,topic_anchor)=0
    or strpos(code_definition,topic_start)=0 or strpos(code_definition,topic_scope)=0
    or strpos(code_definition,'  ), structured_labels as materialized (')=0
    or strpos(code_definition,'union all select * from identity_evidence')=0
    or strpos(code_definition,'catalogue_tag_checks.rules_version<>2')=0
    or strpos(code_definition,'r.candidates,r.linked_tags,2')=0
  then raise exception 'Catalogue body evidence definition changed'; end if;

  definition:=replace(definition,title_vector_anchor,''' ''||s.heading||'' '' as title_text,');
  definition:=replace(definition,body_anchor,$new$
      ' '||api_private.catalogue_tag_body_text(s.source_body)||' ' as body_text
$new$);
  definition:=replace(definition,words_anchor,$new$    from tokenized s cross join lateral (
      select distinct word from string_to_table(s.title_text||s.body_text,' ') t(word) where word<>''
    ) w$new$);
  definition:=replace(definition,shortlist_anchor,'split_part(v.term,'' '',1)=w.word');
  definition:=replace(definition,match_anchor,$new$strpos(v.term,' ')=0
      or strpos(s.title_text,' '||v.term||' ')>0 or strpos(s.body_text,' '||v.term||' ')>0$new$);
  definition:=replace(definition,topic_anchor,topic_replacement);
  definition:=replace(definition,topic_start,$new$  ), body_topics as materialized (
    select s.entity_id,api_private.catalogue_tag_normalize(topic[1]) as label
$new$);
  definition:=replace(definition,topic_scope,E'\n  ), heading_evidence as (');
  definition:=replace(definition,'  ), structured_labels as materialized (',literals);
  definition:=replace(definition,'union all select * from identity_evidence',
    'union all select * from identity_evidence union all select * from topic_evidence union all select * from programme_evidence');
  definition:=replace(definition,'catalogue_tag_checks.rules_version<>2','catalogue_tag_checks.rules_version<>3');
  definition:=replace(definition,'r.candidates,r.linked_tags,2','r.candidates,r.linked_tags,3');
  execute definition;
end
$patch$;
