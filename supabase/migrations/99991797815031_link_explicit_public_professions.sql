-- Link explicit occupation labels through the shared profession vocabulary.
with reviewed(slug, spellings) as (values
  ('activist',array['LGBTIQ activist']),
  ('artist',array['Multimedia Artist','Textile Artist']),
  ('athlete',array['Artistic Gymnast','Canoeist','Freestyle skier','Ice Dancer','Racing driver','Skateboarder','Table Tennis Player','Triathlete','Wheelchair Racer']),
  ('businessperson',array['Industrialist']),
  ('director',array['Television Director']),
  ('journalist',array['Freelance Journalist']),
  ('military',array['Navy']),
  ('musician',array['Vibraphonist']),
  ('producer',array['Radio Producer']),
  ('religious-leader',array['Anglican priest','Prelate']),
  ('teacher',array['Environmental educator','University professor','Yoga teacher']),
  ('writer',array['Autobiographer','Children''s author'])
), additions as (
  select target.id,array_agg(candidate.spelling order by candidate.position) as aliases
  from reviewed r
  join public.professions target on target.slug=r.slug and target.is_active
  cross join lateral unnest(r.spellings) with ordinality candidate(spelling,position)
  where not exists (
    select 1 from public.professions existing
    cross join lateral unnest(array[existing.name,existing.slug]||coalesce(existing.aliases,'{}')) label
    where lower(btrim(label))=lower(candidate.spelling)
  )
  group by target.id
)
update public.professions p
set aliases=coalesce(p.aliases,'{}')||a.aliases
from additions a where a.id=p.id;

-- The public biographies establish competitive diving for these two people.
-- Keep their precise displayed occupation and link the verified athletic role.
update public.personalities p
set roles=coalesce(p.roles,'{}')||array['athlete']
where p.slug in ('greg-louganis','matthew-mitcham')
  and p.visibility='public' and p.profession='Diver' and p.bio ~* '\molympic\M'
  and not ('athlete'=any(coalesce(p.roles,'{}')));
