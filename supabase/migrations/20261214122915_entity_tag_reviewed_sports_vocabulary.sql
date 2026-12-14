-- Explicit organization activities, without automatic ordinary-word aliases.
-- The old venue-only sweep incorrectly retired Bowling despite live sports leagues.
UPDATE public.unified_tags SET status='active',deprecated_at=NULL,
 enrichment_status=coalesce(enrichment_status,'{}')||jsonb_build_object('directory_facet','activity','directory_review',jsonb_build_object('actor','codex','date','2026-12-14','previous_status',status,'previous_deprecation_reason',deprecation_reason,'source_url','https://www.chicagopridebowling.com/')),
 deprecation_reason=NULL,publication_role='utility',publication_role_reviewed_at=now(),publication_role_review_note='Reviewed live sports leagues corroborate bowling activity; venue-only sweep was inapplicable to organizations.',
 seo_indexable=false,seo_deindex_reason='Directory activity utility, not a glossary article.',source_required=false,source_review_status='general_reference',source_reviewed_at=now(),source_review_note='Live primary sports-league pages confirm activity; individual assignments require own programme evidence.',human_reviewed=false
WHERE slug='bowling' AND status='deprecated' AND deprecation_reason='venue menu/scrape residue: rejected by the venue vocabulary and present on no live venue';
WITH definitions(slug,name,description,source_url) AS (VALUES
('bowling','Bowling','Organised bowling games, leagues or social play.','https://www.bigapplerecsports.com/'),
('pickleball','Pickleball','Pickleball games, leagues or social play.','https://queerpickleball.org/'),
('volleyball','Volleyball','Volleyball games, leagues or social play.','https://cgva.leagueapps.com/'),
('softball','Softball','Softball games, leagues or social play.','https://beantownsoftball.com/'),
('kickball','Kickball','Kickball games, leagues or social play.','https://www.bigapplerecsports.com/'),
('dodgeball','Dodgeball','Dodgeball games, leagues or social play.','https://www.bigapplerecsports.com/'),
('flag-football','Flag Football','Flag football games, leagues or social play.','https://www.nffla.com/')
)
INSERT INTO public.unified_tags(slug,name,description,short_description,category,entity_kind,publication_role,publication_role_reviewed_at,publication_role_review_note,seo_indexable,seo_deindex_reason,source_required,source_review_status,source_reviewed_at,source_review_note,ontology_review_status,ontology_reviewed_at,human_reviewed,verification_status,enrichment_status)
SELECT slug,name,description,description,'Sports & Recreation','descriptor','utility',now(),'Reviewed sports activity vocabulary; no text-matching or alias rule.',false,'Directory activity utility, not a glossary article.',false,'general_reference',now(),'Primary league programme referenced in directory_review; per-entity evidence required for assignments.','reviewed',now(),false,'auto',jsonb_build_object('directory_facet','activity','directory_review',jsonb_build_object('actor','codex','date','2026-12-14','source_url',source_url))
FROM definitions WHERE NOT EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.slug=definitions.slug);
INSERT INTO public.tag_sources(tag_id,source_type,source_url,claim_summary)
SELECT t.id,'manual',t.enrichment_status#>>'{directory_review,source_url}','Primary sports league programme corroborates directory activity label; this source does not verify other organizations.'
FROM public.unified_tags t WHERE t.slug IN ('bowling','pickleball','volleyball','softball','kickball','dodgeball','flag-football') AND NOT EXISTS(SELECT 1 FROM public.tag_sources s WHERE s.tag_id=t.id AND s.source_type='manual' AND s.source_url=t.enrichment_status#>>'{directory_review,source_url}');
DO $verify$ BEGIN
 IF (SELECT count(*) FROM public.unified_tags t WHERE t.slug IN ('bowling','pickleball','volleyball','softball','kickball','dodgeball','flag-football') AND t.status='active' AND t.merged_into_id IS NULL AND public.resolve_entity_tag(t.slug)=t.id AND public.entity_tag_facet(t.id)='activity' AND t.publication_role='utility' AND NOT t.seo_indexable)<>7 THEN RAISE EXCEPTION 'sports utility vocabulary verification failed';END IF;
END $verify$;


