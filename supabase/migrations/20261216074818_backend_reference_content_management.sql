-- Shared CMS editors for the competition detail spine. Preserve public reads;
-- writes require the same staff roles as the existing competition editor.
DO $migration$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'competition_editions', 'competition_entrants',
    'competition_episodes', 'competition_episode_results'
  ] LOOP
    EXECUTE format('GRANT INSERT, UPDATE ON public.%I TO authenticated', table_name);
    EXECUTE format('CREATE POLICY cms_staff_insert ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT api_private.has_any_role_jwt(ARRAY[''admin'',''moderator'']::public.app_role[])))', table_name);
    EXECUTE format('CREATE POLICY cms_staff_update ON public.%I FOR UPDATE TO authenticated USING ((SELECT api_private.has_any_role_jwt(ARRAY[''admin'',''moderator'']::public.app_role[]))) WITH CHECK ((SELECT api_private.has_any_role_jwt(ARRAY[''admin'',''moderator'']::public.app_role[])))', table_name);
  END LOOP;
END;
$migration$;
