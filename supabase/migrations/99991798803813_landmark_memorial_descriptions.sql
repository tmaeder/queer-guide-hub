-- Descriptions for landmarks moved from venues by 99991798799706 that arrived
-- with no text (or boilerplate that was dropped).
--
-- 16 moved landmarks had no description; all 16 are written here, limited to
-- facts that are well documented about the site. The last three were sourced
-- individually:
--   Paris   — Ville de Paris, paris.fr/pages/aux-oubliees-et-oublies-...-30854
--   Hamburg — hamburg.de, Behörde für Kultur und Medien, "Für Capri und Roxi"
--             project page and unveiling press release (11 October 2026)
--   Sitges  — Ajuntament de Sitges, Pla Local LGTBI (pp. 58-59); PinkNews,
--             11 October 2006
-- Two further rows (the Lorca plaque and the Santo Domingo monument) could not
-- be confirmed and were left out of the move in 99991798799706.
--
-- Fill-if-empty: a description written by anyone in between is kept.

do $desc$
declare v_n int;
begin
  perform set_config('app.actor', 'migration:99991798803813_landmark_memorial_descriptions', true);

  update public.geo_places g
     set description = d.body
    from (values
      ('alan-turing-blue-plaque-warrington-crescent',
       'Blue plaque on the house in Maida Vale where Alan Turing, the mathematician and wartime codebreaker, was born in 1912. Turing was convicted in 1952 for a relationship with a man and received a posthumous royal pardon in 2013.'),
      ('anne-lister-blue-plaque',
       'Plaque at Holy Trinity Church, Goodramgate, where the diarist Anne Lister and Ann Walker took communion together in 1834, a ceremony widely regarded as the first recorded lesbian marriage in England. After protests, the wording was changed in 2019 to describe Lister as a lesbian.'),
      ('dachau-memorial-pink-triangle-commemoration',
       'The Dachau Concentration Camp Memorial Site. Men persecuted under Paragraph 175 were imprisoned here and marked with a pink triangle; a memorial stone for the homosexual victims was placed at the site in 1995.'),
      ('daniel-zamudio-memorial',
       'Memorial in Parque San Borja to Daniel Zamudio, a 24-year-old gay man who was attacked in the park in March 2012 and died of his injuries. His death led Chile to pass its anti-discrimination law, known as the Zamudio Law, the same year.'),
      ('der-kreis-memorial-panels',
       'Panels in the Niederdorf recalling Der Kreis, the Zurich gay organisation and magazine published in German, French and English from 1943 to 1967. It was one of the few homophile publications in Europe that continued through the Second World War.'),
      ('homomonument',
       'Three triangles of pink granite on the Westermarkt, beside the Westerkerk, designed by Karin Daan and unveiled in 1987. It was the first monument in the world to gay men and lesbians persecuted for their sexuality. One triangle steps down to the Keizersgracht, where flowers are left.'),
      ('legacy-of-love-monument',
       'Monument at Cedar Springs Road and Oak Lawn Avenue, marking the entrance to the Cedar Springs gay district in Oak Lawn. It honours the LGBTQ+ community of Dallas and the people lost to AIDS.'),
      ('memorial-to-lgbt-victims-of-nazi-persecution-gan-meir',
       'Pink triangle memorial in Gan Meir, unveiled in 2014 as the first memorial in Israel to people persecuted by the Nazis for their sexuality. Gan Meir is also home to the Tel Aviv LGBT Centre.'),
      ('nyc-aids-memorial-park-at-st-vincent-s-triangle',
       'Memorial park opened in 2016 on the triangle opposite the former St. Vincent''s Hospital, which ran one of the first and largest AIDS wards in New York. Lines from Walt Whitman''s Song of Myself are set into the granite under a white steel canopy.'),
      ('orlando-health-pulse-memorial-paver-garden',
       'Memorial garden at Orlando Regional Medical Center, the trauma hospital that treated most of the wounded from the Pulse nightclub shooting on 12 June 2016.'),
      ('pier-paolo-pasolini-memorial-ostia',
       'Memorial at the Idroscalo in Ostia, where the poet and film director Pier Paolo Pasolini was murdered on 2 November 1975.'),
      ('sachsenhausen-memorial-pink-triangle-prisoners',
       'The Sachsenhausen concentration camp memorial. Men persecuted as homosexuals were imprisoned here under the pink triangle, and many died in the camp''s punishment units. A memorial to them stands at the site.'),
      ('memorial-to-lgbtqia-victims-of-persecution',
       'Aux oubliées et oubliés !, a steel sculpture by Jean-Luc Verna on the quay of the Jardin du Port-de-l''Arsenal, unveiled on 17 May 2025, the International Day Against Homophobia, Transphobia and Biphobia. It honours the homosexual victims of deportation and all LGBTQIA+ people persecuted throughout history. The work is a two-sided magic wand topped with a star, 5 by 7 metres, matte black on one face and mirror-polished on the other.'),
      ('fuer-capri-und-roxi-queer-memorial',
       'Sculpture by Hannah Rath and Franziska Opel on Enckeplatz, unveiled on 11 October 2026, Coming Out Day. Shaped like an oversized twisted gift ribbon in lacquered steel, it remembers the ban on men dancing together that Hamburg imposed on gay bars from 1960, among them the Capri-Bar, which stood a few metres away, and the Roxi. It faces the former Hütten police prison, from which people persecuted under the Nazis were sent to concentration camps.'),
      ('pink-triangle-monument-against-homophobia',
       'Pink inverted triangle on the Passeig Marítim, put up in 2006 with the inscription "Sitges contra la homofòbia / Mai Més / 5 octubre 1996-2006". It marks 5 October 1996, when LGBTI people returning to Sitges from a rights demonstration in Barcelona were harassed and attacked, and police had to escort them. It first stood on a pier and was later moved to the promenade.'),
      ('willem-arondeus-memorial',
       'Memorial near the site of the Amsterdam population registry, which a resistance group led by the gay artist and writer Willem Arondeus set on fire on 27 March 1943 to destroy records used to identify Jews. Arondeus was executed on 1 July 1943.')
    ) as d(slug, body)
   where g.slug = d.slug
     and g.place_type = 'landmark'
     and nullif(btrim(g.description), '') is null;

  get diagnostics v_n = row_count;
  raise notice 'described % landmarks', v_n;

  -- Postcondition: every listed landmark that exists now has a description,
  -- ours or someone else's.
  select count(*) into v_n
    from public.geo_places g
   where g.place_type = 'landmark'
     and g.slug in ('alan-turing-blue-plaque-warrington-crescent','anne-lister-blue-plaque',
       'dachau-memorial-pink-triangle-commemoration','daniel-zamudio-memorial','der-kreis-memorial-panels',
       'homomonument','legacy-of-love-monument','memorial-to-lgbt-victims-of-nazi-persecution-gan-meir',
       'nyc-aids-memorial-park-at-st-vincent-s-triangle','orlando-health-pulse-memorial-paver-garden',
       'pier-paolo-pasolini-memorial-ostia','sachsenhausen-memorial-pink-triangle-prisoners',
       'willem-arondeus-memorial','memorial-to-lgbtqia-victims-of-persecution',
       'fuer-capri-und-roxi-queer-memorial','pink-triangle-monument-against-homophobia')
     and nullif(btrim(g.description), '') is null;
  if v_n <> 0 then
    raise exception 'P1 failed: % listed landmarks still have no description', v_n;
  end if;
end $desc$;
