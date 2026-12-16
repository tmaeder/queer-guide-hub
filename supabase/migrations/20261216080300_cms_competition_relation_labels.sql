CREATE VIEW public.cms_competition_entrants WITH (security_invoker = true) AS
SELECT entrant.id,
  concat_ws(' · ', competition.name, edition.title, entrant.stage_name) AS display_label
FROM public.competition_entrants entrant
JOIN public.competition_editions edition ON edition.id = entrant.edition_id
JOIN public.competitions competition ON competition.id = edition.competition_id;

CREATE VIEW public.cms_competition_episodes WITH (security_invoker = true) AS
SELECT episode.id,
  concat_ws(' · ', competition.name, edition.title,
    'Episode ' || episode.episode_number::text, nullif(episode.title, '')) AS display_label
FROM public.competition_episodes episode
JOIN public.competition_editions edition ON edition.id = episode.edition_id
JOIN public.competitions competition ON competition.id = edition.competition_id;

REVOKE ALL ON public.cms_competition_entrants, public.cms_competition_episodes FROM anon, authenticated;
GRANT SELECT ON public.cms_competition_entrants, public.cms_competition_episodes TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
