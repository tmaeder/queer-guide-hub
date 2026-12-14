-- Reviewed utility vocabulary for explicit directory provider fields.
-- These terms add no text-matching or global alias rules.
WITH definitions(slug,name,description,facet,category,source_url) AS (VALUES
('hepatitis-testing','Hepatitis Testing','Testing for viral hepatitis. Available tests and eligibility depend on the provider.','service','Sexual Health','https://www.who.int/teams/global-hiv-hepatitis-and-stis-programmes/hepatitis/testing-and-diagnostics'),
('no-referral-needed','No Referral Needed','Provider lists access without a referral. Check service-specific requirements.','feature','Venue Features & Policies','https://www.testfinder.info/'),
('walk-in','Walk-In Access','Provider offers some services without an appointment. Hours and service restrictions may apply.','feature','Venue Features & Policies','https://www.testfinder.info/'),
('rapid-test','Rapid HIV Testing','Provider offers on-site rapid HIV testing. Availability and booking vary.','service','Sexual Health','https://www.testfinder.info/'),
('prevention-referral','Prevention Referrals','Provider offers referrals for prevention services. Referral does not imply on-site treatment.','service','Health','https://www.testfinder.info/'),
('interpreter-available','Interpreter on Request','Provider lists interpreter access on request. Arrange availability with the provider.','feature','Venue Features & Policies','https://aids.ch/'),
('free-testing','Free Testing Options','Some tests may be free for eligible people. Test type, eligibility and funding conditions vary.','feature','Venue Features & Policies','https://www.testfinder.info/'),
('appointment-required','Appointment Required','Provider lists access by appointment only. Confirm booking requirements before visiting.','feature','Venue Features & Policies','https://www.testfinder.info/'),
('self-test','HIV Self-Testing','Provider offers HIV self-tests. Self-sampling alone does not qualify for this label.','service','Sexual Health','https://www.testfinder.info/'),
('tuberculosis-services','Tuberculosis Services','Provider lists tuberculosis-related services. Check which services are offered.','service','Health','https://www.testfinder.info/'),
('abortion-care','Abortion Care','Provider lists medical or surgical abortion services. Confirm availability directly.','service','Body & Reproductive Health','https://aids.ch/')
)
INSERT INTO public.unified_tags(slug,name,description,short_description,category,entity_kind,
 publication_role,publication_role_reviewed_at,publication_role_review_note,seo_indexable,seo_deindex_reason,
 source_required,source_review_status,source_reviewed_at,source_review_note,ontology_review_status,ontology_reviewed_at,
 human_reviewed,verification_status,enrichment_status)
SELECT slug,name,description,description,category,'descriptor',
 'utility',now(),'Codex: reviewed directory service/access vocabulary; no clinical advice.',false,'Directory utility filter, not a glossary article.',
 false,'general_reference',now(),'Source: provider-supplied Test Finder / aids.ch service fields; eligibility and booking restrictions retained in assignment evidence.',
 'reviewed',now(),false,'auto',jsonb_build_object('directory_facet',facet,'directory_review',jsonb_build_object('actor','codex','date','2026-12-14','source_url',source_url))
FROM definitions
WHERE NOT EXISTS(SELECT 1 FROM public.unified_tags t WHERE t.slug=definitions.slug);

INSERT INTO public.tag_sources(tag_id,source_type,source_url,claim_summary)
SELECT t.id,'manual',t.enrichment_status#>>'{directory_review,source_url}',
 'Directory utility vocabulary reviewed against explicit provider-supplied service/access fields. Provider records support individual assignments; this reference is not a verification of every provider.'
FROM public.unified_tags t WHERE t.slug IN ('hepatitis-testing','no-referral-needed','walk-in','rapid-test','prevention-referral','interpreter-available','free-testing','appointment-required','self-test','tuberculosis-services','abortion-care')
 AND t.enrichment_status#>>'{directory_review,actor}'='codex'
 AND NOT EXISTS(SELECT 1 FROM public.tag_sources s WHERE s.tag_id=t.id AND s.source_type='manual' AND s.source_url=t.enrichment_status#>>'{directory_review,source_url}');

DO $verify$ BEGIN
 IF (SELECT count(*) FROM public.unified_tags t WHERE t.slug IN ('hepatitis-testing','no-referral-needed','walk-in','rapid-test','prevention-referral','interpreter-available','free-testing','appointment-required','self-test','tuberculosis-services','abortion-care') AND t.status='active' AND t.merged_into_id IS NULL AND t.publication_role='utility' AND NOT t.seo_indexable AND public.resolve_entity_tag(t.slug)=t.id AND public.entity_tag_facet(t.id)=t.enrichment_status->>'directory_facet')<>11 THEN
  RAISE EXCEPTION 'reviewed directory utility vocabulary verification failed';
 END IF;
END $verify$;


