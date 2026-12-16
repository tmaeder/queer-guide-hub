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
ROLLBACK;
