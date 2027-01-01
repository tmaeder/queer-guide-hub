-- Six people remembered by memorials (landmark_personalities) are drafts:
-- Anne Lister, Edie Windsor, Federico García Lorca, Natalie Clifford Barney,
-- Pedro Zerolo, Pier Paolo Pasolini. This file makes them ready for an admin
-- to publish; it does NOT publish them.
--
-- The publication gate (api_private.personality_editorial_publication_guard)
-- needs a 120-240 character summary, a community explanation, a connection
-- category and VERIFIED evidence for each field. Evidence written by a
-- machine may only be PENDING; it becomes verified when an admin approves the
-- person in the inbox (api_private.freigabe_personality promotes claims marked
-- 'machine:personality-source-verify'). That human step is kept on purpose.
--
-- What is written, per person:
--   * description and lgbti_details, drafted from the person's English
--     Wikipedia article (facts checked against the article text),
--     lgbti_connection, and a corrected profession where the stored one was
--     wrong (Barney and Pasolini were filed as "Actor"),
--   * Lorca's bio is cleared: it held a German fragment ("Lyriker und
--     Dramatiker ..."), and a non-empty bio needs its own evidence,
--   * image_url from the Commons file the Wikipedia article uses (Lorca
--     already has one),
--   * the English Wikipedia article as the source, with the markers the claim
--     guard reads, and one pending claim per field,
--   * needs_attention = true, which puts the person in the
--     personality-publication queue.
-- Every update is guarded on the person's Wikidata QID and on still being a
-- draft, so a person published or changed in between is left alone.

do $prep$
declare
  c_marker constant text := 'machine:personality-source-verify';
  rec record;
  r public.personalities%rowtype;
  v_src public.personality_sources%rowtype;
  v_basis text;
  f text;
  v_n int := 0;
begin
  perform set_config('app.actor', 'migration:99991798829309_memorial_people_ready_for_approval', true);

  for rec in
    select * from (values
      ('anne-lister', 'Q2745195', 'https://en.wikipedia.org/wiki/Anne_Lister', 'Anne Lister',
       'English diarist and landowner of Shibden Hall whose partly coded diaries record her love affairs with women; she has been called "the first modern lesbian".',
       'Lister had several lesbian love affairs from her schooldays onward. On Easter Sunday 1834 she and Ann Walker took communion together in Holy Trinity Church, Goodramgate, York, and thereafter considered themselves married.',
       'community_member', null::text, false,
       'https://commons.wikimedia.org/wiki/Special:FilePath/Lister_anne.jpg'),
      ('edie-windsor', 'Q15516012', 'https://en.wikipedia.org/wiki/Edith_Windsor', 'Edith Windsor',
       'American LGBT rights activist and IBM technology manager whose Supreme Court case, United States v. Windsor (2013), struck down Section 3 of the Defense of Marriage Act.',
       'After her wife Thea Spyer died, Windsor had to pay $363,053 in federal estate tax because federal law did not recognise their marriage. Her lawsuit led the Supreme Court to overturn Section 3 of the Defense of Marriage Act in 2013.',
       'activist', null, false,
       'https://commons.wikimedia.org/wiki/Special:FilePath/Edie_Windsor_DC_Pride_2017.jpg'),
      ('federico-garcia-lorca', 'Q41408', 'https://en.wikipedia.org/wiki/Federico_Garc%C3%ADa_Lorca', 'Federico García Lorca',
       'Spanish poet, playwright and theatre director of the Generation of ''27, author of Blood Wedding and Yerma, killed by Nationalist forces in 1936.',
       'García Lorca was homosexual. His last poetic work, the Sonnets of Dark Love (1936), was long thought to have been inspired by his passion for the actor Rafael Rodríguez Rapún.',
       'community_member', null, true,
       null),
      ('natalie-clifford-barney', 'Q34782', 'https://en.wikipedia.org/wiki/Natalie_Clifford_Barney', 'Natalie Clifford Barney',
       'American writer who hosted a literary salon in Paris for more than sixty years; her poetry, plays and epigrams were often tied to her lesbianism and feminism.',
       'Inspired by Sappho, Barney published love poems to women under her own name from 1900. Her Paris salon, with its Temple of Friendship, brought together writers, among them many lesbian and bisexual women.',
       'community_member', 'Writer', false,
       'https://commons.wikimedia.org/wiki/Special:FilePath/1898_original_portrait_by_Huges.jpg'),
      ('pedro-zerolo', 'Q3111575', 'https://en.wikipedia.org/wiki/Pedro_Zerolo', 'Pedro Zerolo',
       'Spanish-Venezuelan lawyer and Madrid city councillor for the PSOE, and one of the best-known campaigners for same-sex marriage in Spain, legalised in 2005.',
       'Zerolo presided over the Colectivo Gay de Madrid (COGAM) and from 1998 the National Federation of Lesbians, Gays, Transsexuals and Bisexuals (FELGTB). He married his partner of ten years, Jesús Santos, in 2005.',
       'activist', null, false,
       'https://commons.wikimedia.org/wiki/Special:FilePath/Pedro_Zerolo_en_la_rueda_de_prensa_previa_al_pleno_de_septiembre_de_2013.jpg'),
      ('pier-paolo-pasolini', 'Q25120', 'https://en.wikipedia.org/wiki/Pier_Paolo_Pasolini', 'Pier Paolo Pasolini',
       'Italian poet, writer and film director of The Gospel According to St. Matthew and Salò, a defining public intellectual of 20th-century Italy, murdered at Ostia in 1975.',
       'Pasolini was gay, and his poetry often dealt with his gay love interests. His companion Ninetto Davoli acted in several of his films, among them The Hawks and the Sparrows.',
       'community_member', 'Director', false,
       'https://commons.wikimedia.org/wiki/Special:FilePath/PierPaoloPasolini_%28crop%29.jpg')
    ) as t(slug, qid, url, title, description, details, connection, profession, clear_bio, image_url)
  loop
    select * into r from public.personalities
     where slug = rec.slug and wikidata_qid = rec.qid and duplicate_of_id is null
       and coalesce(visibility, '') <> 'public'
     for update;
    continue when not found;

    update public.personalities set
      description      = rec.description,
      lgbti_details    = rec.details,
      lgbti_connection = rec.connection,
      profession       = coalesce(rec.profession, profession),
      bio              = case when rec.clear_bio then null else bio end,
      image_url        = coalesce(image_url, rec.image_url),
      needs_attention  = true
    where id = r.id
    returning * into r;

    v_basis := case rec.connection when 'community_member' then 'identity'
                                   when 'activist' then 'activism' end;

    -- The English Wikipedia article is the source. Reuse the person's own
    -- Wikipedia row (four of them were stored without a URL).
    select * into v_src from public.personality_sources
     where personality_id = r.id and source_slug = 'wikipedia'
     order by (source_url = rec.url) desc nulls last, first_seen_at
     limit 1;
    if found then
      update public.personality_sources set
        source_url = rec.url,
        raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object(
          'identity_match', 'exact',
          'source_title', rec.title || ' — Wikipedia',
          'reviewed_basis', 'Summary and community explanation drafted from the English Wikipedia article and checked against its text; verified when an admin approves the publication.',
          'connection_basis', v_basis)
      where id = v_src.id
      returning * into v_src;
    else
      insert into public.personality_sources (personality_id, source_slug, source_entity_id, source_url, raw, confidence, is_primary)
      values (r.id, 'wikipedia', rec.url, rec.url, jsonb_build_object(
          'identity_match', 'exact',
          'source_title', rec.title || ' — Wikipedia',
          'reviewed_basis', 'Summary and community explanation drafted from the English Wikipedia article and checked against its text; verified when an admin approves the publication.',
          'connection_basis', v_basis), 0.9, false)
      returning * into v_src;
    end if;

    foreach f in array array['description','lgbti_details','lgbti_connection','profession','bio'] loop
      continue when nullif(btrim(to_jsonb(r)->>f), '') is null;
      insert into public.personality_claim_sources (personality_id, field_name, source_id, confidence,
        verification_status, checked_at, verified_value, verified_identity, verified_source_url,
        verified_language, reviewed_by)
      values (r.id, f, v_src.id, 0.9, 'pending', now(), to_jsonb(r)->>f,
        api_private.personality_editorial_identity(to_jsonb(r)), v_src.source_url,
        case when f in ('description','lgbti_details','bio') then 'en' end, c_marker)
      on conflict (personality_id, field_name, source_id) do update set
        confidence = excluded.confidence, checked_at = excluded.checked_at,
        verified_value = excluded.verified_value, verified_identity = excluded.verified_identity,
        verified_source_url = excluded.verified_source_url, verified_language = excluded.verified_language,
        reviewed_by = excluded.reviewed_by
      where public.personality_claim_sources.verification_status = 'pending';
    end loop;

    v_n := v_n + 1;
  end loop;

  raise notice 'prepared % people for publication review', v_n;

  -- Postcondition: every prepared person has a pending claim matching each
  -- non-empty gated field, so an admin approval can publish them.
  if exists (
    select 1
      from public.personalities p
      cross join unnest(array['description','lgbti_details','lgbti_connection','profession','bio']) as u(fld)
     where p.slug in ('anne-lister','edie-windsor','federico-garcia-lorca','natalie-clifford-barney','pedro-zerolo','pier-paolo-pasolini')
       and p.needs_attention and coalesce(p.visibility,'') <> 'public' and p.duplicate_of_id is null
       and nullif(btrim(to_jsonb(p)->>u.fld), '') is not null
       and not exists (
         select 1 from public.personality_claim_sources c
          where c.personality_id = p.id and c.field_name = u.fld
            and c.verified_value is not distinct from to_jsonb(p)->>u.fld
            and c.verification_status in ('pending','verified'))
  ) then
    raise exception 'P1 failed: a prepared person lacks evidence for a gated field';
  end if;
end $prep$;
