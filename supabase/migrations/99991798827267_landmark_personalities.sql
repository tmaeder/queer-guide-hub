-- Memorials that remember a person link to that person's page.
--
-- One row per (landmark, personality). Matched by Wikidata QID, never by name:
-- a name-only match is how a namesake ends up on a memorial. Daniel Zamudio's
-- row has no QID and is matched by slug plus his date of death.
-- Left out on purpose: people with no personality row (Alexander Wood, Jim
-- Deva, Penny Campbell, Richard Schlegel, Sònia Rescalvo, Diot and Lenoir,
-- Talín Ramos), and John Fryer, whose row carries a birth date that is not his.
-- The page shows only public, non-merged personalities; drafts appear once
-- they are published.

create table if not exists public.landmark_personalities (
  place_id uuid not null references public.geo_places(id) on delete cascade,
  personality_id uuid not null references public.personalities(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (place_id, personality_id)
);

create index if not exists landmark_personalities_personality_idx
  on public.landmark_personalities (personality_id);

alter table public.landmark_personalities enable row level security;

-- A direct query of the junction must not reveal draft IDs or hidden places.
create policy landmark_personalities_public_read on public.landmark_personalities
  for select to anon, authenticated using (
    exists (
      select 1 from public.personalities p
      where p.id = landmark_personalities.personality_id
        and p.visibility = 'public' and p.duplicate_of_id is null
    ) and exists (
      select 1 from public.geo_places g
      join public.geo_landmark_profiles l on l.place_id = g.id
      where g.id = landmark_personalities.place_id and g.place_type = 'landmark'
        and g.duplicate_of_id is null and not l.needs_review
    )
  );

revoke all on public.landmark_personalities from anon, authenticated;
grant select on public.landmark_personalities to anon, authenticated;

do $link$
declare v_n int; v_places int;
begin
  insert into public.landmark_personalities (place_id, personality_id)
  select g.id, p.id
    from (values
      ('a-conversation-with-oscar-wilde', 'Q30875'),
      ('oscar-wilde-memorial-sculpture', 'Q30875'),
      ('a-love-letter-to-marsha', 'Q6773400'),
      ('marsha-p-johnson-state-park', 'Q6773400'),
      ('alan-turing-blue-plaque-warrington-crescent', 'Q7251'),
      ('alan-turing-memorial', 'Q7251'),
      ('bletchley-park-alan-turing', 'Q7251'),
      ('statue-of-alan-turing-university-of-surrey', 'Q7251'),
      ('anne-lister-blue-plaque', 'Q2745195'),
      ('dr-franklin-e-kameny-house', 'Q1396975'),
      ('edie-windsor-historic-marker', 'Q15516012'),
      ('federico-garcia-lorca-garden-jardin-federico-garcia-lorca', 'Q41408'),
      ('gertrude-stein-monument', 'Q188385'),
      ('gloria-casarez-historical-marker', 'Q18328171'),
      ('harvey-milk-plaza', 'Q17141'),
      ('place-harvey-milk', 'Q17141'),
      ('matthew-shepard-human-rights-triangle', 'Q313244'),
      ('natalie-clifford-barney-historical-marker', 'Q34782'),
      ('pier-paolo-pasolini-memorial-ostia', 'Q25120'),
      ('plaza-de-pedro-zerolo', 'Q3111575'),
      ('radclyffe-hall-blue-plaque', 'Q237639'),
      ('willem-arondeus-memorial', 'Q323985')
    ) as m(place_slug, qid)
    join public.geo_places g on g.slug = m.place_slug and g.place_type = 'landmark'
    join public.personalities p on p.wikidata_qid = m.qid and p.duplicate_of_id is null
  on conflict do nothing;

  insert into public.landmark_personalities (place_id, personality_id)
  select g.id, p.id
    from public.geo_places g
    join public.personalities p
      on p.slug = 'daniel-zamudio' and p.death_date = date '2012-03-27' and p.duplicate_of_id is null
   where g.slug = 'daniel-zamudio-memorial' and g.place_type = 'landmark'
  on conflict do nothing;

  -- Postcondition: on a database that holds these landmarks (not the empty CI
  -- rebuild), each QID resolves to exactly one person, so every landmark that
  -- exists got its link.
  select count(*) into v_places from public.geo_places
   where place_type = 'landmark' and slug = 'alan-turing-memorial';
  if v_places > 0 then
    select count(*) into v_n from public.landmark_personalities;
    if v_n < 23 then
      raise exception 'P1 failed: expected 23 landmark-person links, got %', v_n;
    end if;
  end if;
end $link$;
