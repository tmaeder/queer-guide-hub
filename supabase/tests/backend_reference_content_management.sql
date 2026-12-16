BEGIN;
SET LOCAL request.jwt.claims = '{"role":"authenticated","user_role":"moderator","sub":"00000000-0000-0000-0000-000000000001"}';
SET LOCAL ROLE authenticated;
INSERT INTO public.competition_editions (id, competition_id, title, slug, status, seo_indexable)
SELECT '11111111-1111-4111-8111-111111111111', id, 'CMS verification', 'cms-reference-management-probe', 'announced', false
FROM public.competitions ORDER BY id LIMIT 1;
INSERT INTO public.competition_entrants (id, edition_id, stage_name)
VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'CMS verification');
INSERT INTO public.competition_episodes (id, edition_id, episode_number, title)
VALUES ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 1, 'CMS verification');
INSERT INTO public.competition_episode_results (id, entrant_id, episode_id, outcome)
VALUES ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'safe');
UPDATE public.competition_editions SET title = 'CMS updated' WHERE id = '11111111-1111-4111-8111-111111111111';
UPDATE public.competition_entrants SET stage_name = 'CMS updated' WHERE id = '22222222-2222-4222-8222-222222222222';
UPDATE public.competition_episodes SET title = 'CMS updated' WHERE id = '33333333-3333-4333-8333-333333333333';
UPDATE public.competition_episode_results SET outcome = 'high' WHERE id = '44444444-4444-4444-8444-444444444444';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.competition_episode_results WHERE id = '44444444-4444-4444-8444-444444444444' AND outcome = 'high')
    OR NOT EXISTS (SELECT 1 FROM public.competition_editions WHERE id = '11111111-1111-4111-8111-111111111111' AND title = 'CMS updated')
    OR NOT EXISTS (SELECT 1 FROM public.competition_entrants WHERE id = '22222222-2222-4222-8222-222222222222' AND stage_name = 'CMS updated')
    OR NOT EXISTS (SELECT 1 FROM public.competition_episodes WHERE id = '33333333-3333-4333-8333-333333333333' AND title = 'CMS updated')
  THEN RAISE EXCEPTION 'Staff CMS write failed'; END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cms_competition_entrants WHERE id='22222222-2222-4222-8222-222222222222' AND display_label LIKE '%CMS updated%')
    OR NOT EXISTS (SELECT 1 FROM public.cms_competition_episodes WHERE id='33333333-3333-4333-8333-333333333333' AND display_label LIKE '%Episode 1%')
  THEN RAISE EXCEPTION 'Competition choices lack season or episode labels'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(DISTINCT source_table) FROM public.content_revisions WHERE source_id IN ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444')) <> 4 THEN
    RAISE EXCEPTION 'Competition edits were not captured in revision history';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"role":"authenticated","user_role":"editor","sub":"00000000-0000-0000-0000-000000000002"}';
DO $$
DECLARE changed integer;
BEGIN
  UPDATE public.competition_episode_results SET outcome = 'elim' WHERE id = '44444444-4444-4444-8444-444444444444';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'Editor changed a staff-only result'; END IF;
  BEGIN
    INSERT INTO public.competition_episodes (edition_id, episode_number) VALUES ('11111111-1111-4111-8111-111111111111', 2);
    RAISE EXCEPTION 'Editor created a staff-only episode';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    INSERT INTO public.competition_episodes (edition_id, episode_number) VALUES ('11111111-1111-4111-8111-111111111111', 3);
    RAISE EXCEPTION 'Anonymous write allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

RESET ROLE;
SET LOCAL request.jwt.claims = '{"role":"authenticated","user_role":"admin","sub":"00000000-0000-0000-0000-000000000001"}';
SET LOCAL ROLE authenticated;
INSERT INTO public.cultural_sources(id,slug,title,source_kind) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','cms-management-probe','CMS probe','internal_reference');
INSERT INTO public.cultural_nodes(id,slug,node_kind,artifact_kind,name,status) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','cms-management-probe-one','artifact','flag','CMS probe one','draft'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','cms-management-probe-two','artifact','flag','CMS probe two','draft');
INSERT INTO public.cultural_variants(id,node_id,source_id,slug,label) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','cms-management-probe','CMS probe');
INSERT INTO public.cultural_claims(id,subject_node_id,source_id,predicate,value_text) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','cms_probe','CMS probe');
INSERT INTO public.cultural_edges(id,source_node_id,target_node_id,relationship) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3','associated_with');
INSERT INTO public.cultural_assignments(id,node_id,entity_type,entity_id,placement,rationale) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','guide','00000000-0000-4000-8000-000000000001','inline','CMS verification fixture');
INSERT INTO public.news_sources(id,name,url,slug,feed_type,is_active) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8','CMS probe','https://example.org/cms-management-probe.xml','cms-management-probe','podcast',false);
UPDATE public.cultural_sources SET title='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
UPDATE public.cultural_nodes SET name='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
UPDATE public.cultural_variants SET label='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
UPDATE public.cultural_claims SET value_text='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
UPDATE public.cultural_edges SET rationale='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6';
UPDATE public.cultural_assignments SET rationale='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7';
UPDATE public.news_sources SET description='CMS updated' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8';
UPDATE public.news_sources SET last_fetched_at=now() WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8';
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(DISTINCT source_table) FROM public.content_revisions WHERE op='U' AND source_id IN ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8')) <> 7 THEN
    RAISE EXCEPTION 'Cultural and publisher edits were not captured in revision history';
  END IF;
  IF (SELECT count(*) FROM public.content_revisions WHERE source_table='news_sources' AND source_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8') <> 2 THEN
    RAISE EXCEPTION 'Source polling created editorial revision noise';
  END IF;
END $$;


SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"role":"authenticated","user_role":"moderator","sub":"00000000-0000-0000-0000-000000000002"}';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.content_revisions WHERE source_id IN ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8')) THEN
    RAISE EXCEPTION 'Moderator can read admin-only cultural or publisher history';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.content_revisions WHERE source_table='competition_entrants' AND source_id='22222222-2222-4222-8222-222222222222') THEN
    RAISE EXCEPTION 'Moderator lost competition history access';
  END IF;
END $$;
SET LOCAL request.jwt.claims = '{"role":"authenticated","user_role":"admin","sub":"00000000-0000-0000-0000-000000000001"}';
DO $$ BEGIN
  IF (SELECT count(*) FROM public.content_revisions WHERE source_table='cultural_nodes' AND source_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2') <> 2 THEN
    RAISE EXCEPTION 'Admin cannot read cultural revision history';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
