-- STI guide: six documented transmission routes the chart was missing, each
-- credited to the source that documents it.
--
-- An empty cell renders as "no documented route", so a cell is only filled
-- where a reliable source names the route. Every quote below was read on the
-- live page.
--
--   mpox x cunnilingus (medium)          CDC: oral sex, and contact with fluids or
--                                        lesions around the vagina
--   hepatitis-a x sexual-caress (low)    PHE leaflet: spread through contact with
--                                        faeces during sex; gloves for fingering
--   hepatitis-a x syringe-sharing (low)  NHS: "sharing needles to take drugs"
--   chlamydia x sexual-caress (low)      NHS: "vaginal fluid or semen that gets
--   chlamydia x mutual-masturbation (low)      onto sex toys and your hands"
--   syphilis x sexual-caress (low)       Cleveland Clinic: spreads "even if there's no
--                                        penetration"; any body part touching the sore
--
-- Considered and left empty: HPV x kissing (one study found an association
-- with oral HPV, not documented transmission); HIV x kissing (NHS: cannot);
-- gonorrhoea x fingering (NHS names no hand route); every other gap had no
-- source.
--
-- Until now the whole chart was credited to Depistage.be. These rows are not
-- Depistage's, so each row can now carry its own source; NULL means Depistage.

alter table public.sti_transmission_risks
  add column if not exists source text,
  add column if not exists source_url text;

alter table public.sti_transmission_risks
  drop constraint if exists sti_transmission_risks_source_pair;
alter table public.sti_transmission_risks
  add constraint sti_transmission_risks_source_pair
  check ((source is null) = (source_url is null));

create or replace function api_private.sti_transmission_matrix()
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  with stis as (
    select t.id, t.slug, t.name, p.pathogen
      from public.sti_profiles p
      join public.unified_tags t on t.id = p.tag_id
     where t.status = 'active'
  ),
  cells as (
    select tr.*,
           coalesce(tr.source, 'Depistage.be') as cell_source,
           coalesce(tr.source_url, 'https://depistage.be/') as cell_source_url
      from public.sti_transmission_risks tr
      join stis s on s.id = tr.tag_id
  )
  select jsonb_build_object(
    'stis', coalesce((select jsonb_agg(jsonb_build_object(
              'id', id, 'slug', slug, 'name', name, 'pathogen', pathogen)
              order by pathogen, name) from stis), '[]'::jsonb),
    'practices', coalesce((select jsonb_agg(jsonb_build_object(
              'slug', slug, 'label', label, 'group', practice_group)
              order by sort) from public.sti_practices), '[]'::jsonb),
    'cells', coalesce((select jsonb_agg(jsonb_build_object(
              'tag', c.tag_id, 'practice', c.practice_slug, 'risk', c.risk,
              'severity', public.sti_risk_rank(c.risk), 'blood', c.blood_involved,
              'source', c.cell_source, 'source_url', c.cell_source_url))
              from cells c), '[]'::jsonb),
    -- Every source that rated at least one visible cell, Depistage first.
    'sources', coalesce((select jsonb_agg(jsonb_build_object('name', s, 'url', u)
              order by (s <> 'Depistage.be'), s)
              from (select cell_source s, min(cell_source_url) u from cells group by 1) q), '[]'::jsonb),
    'source', 'Depistage.be for Kink Responsibly, Darklands',
    'source_url', 'https://depistage.be/'
  );
$function$;

insert into public.sti_transmission_risks (tag_id, practice_slug, risk, blood_involved, source, source_url)
select t.id, v.practice, v.risk, v.blood, v.source, v.url
  from (values
    ('mpox',        'cunnilingus',         'medium', false, 'CDC',
       'https://www.cdc.gov/monkeypox/causes/index.html'),
    ('hepatitis-a', 'sexual-caress',       'low',    false, 'UKHSA (PHE)',
       'https://assets.publishing.service.gov.uk/media/5b57032c40f0b6338e4178c3/PHE_2018_Hepatitis_A_leaflet_.pdf'),
    ('hepatitis-a', 'syringe-sharing',     'low',    true,  'NHS',
       'https://www.nhs.uk/conditions/hepatitis-a/'),
    ('chlamydia',   'sexual-caress',       'low',    false, 'NHS',
       'https://www.nhs.uk/conditions/chlamydia/'),
    ('chlamydia',   'mutual-masturbation', 'low',    false, 'NHS',
       'https://www.nhs.uk/conditions/chlamydia/'),
    ('syphilis',    'sexual-caress',       'low',    false, 'Cleveland Clinic',
       'https://my.clevelandclinic.org/health/diseases/4622-syphilis')
  ) v(slug, practice, risk, blood, source, url)
  join public.unified_tags t on t.slug = v.slug
  join public.sti_profiles p on p.tag_id = t.id
on conflict (tag_id, practice_slug) do nothing;

do $verify$
declare
  v_filled int;
  v_sources int;
begin
  select count(*) into v_filled
    from public.sti_transmission_risks tr
    join public.unified_tags t on t.id = tr.tag_id
   where (t.slug, tr.practice_slug) in (
     ('mpox','cunnilingus'), ('hepatitis-a','sexual-caress'), ('hepatitis-a','syringe-sharing'),
     ('chlamydia','sexual-caress'), ('chlamydia','mutual-masturbation'), ('syphilis','sexual-caress'));
  if v_filled <> 6 then
    raise exception 'sti fills: expected 6 cells, found %', v_filled;
  end if;

  select jsonb_array_length(public.sti_transmission_matrix()->'sources') into v_sources;
  if v_sources < 2 then
    raise exception 'sti matrix: sources list has % entries', v_sources;
  end if;

  if (public.sti_transmission_matrix()->'sources'->0->>'name') is distinct from 'Depistage.be' then
    raise exception 'sti matrix: Depistage.be is not credited first';
  end if;
end
$verify$;
