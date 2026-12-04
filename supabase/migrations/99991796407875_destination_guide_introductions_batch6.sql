-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-04. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "tel-aviv",
    "id": "423dda6a-9073-4498-87f2-52e425790e03",
    "old_hash": "9dbabd64087d6515c0c04874e1b01c01",
    "hook": "Explore LGBTQ+ Tel Aviv through queer cinema and Hilton Beach context, with published venue details, cultural sources and dated events.",
    "description": "Queer cinema offers a cultural starting point for LGBTQ+ Tel Aviv. TLVFest documents its beginnings in a record store and its subsequent home at the Tel Aviv Cinematheque, connecting the city with international LGBTQ+ filmmaking. The local tourism guide also identifies the central section of Hilton Beach as an LGBTQ+ meeting place, giving a different perspective on the city's coastal geography.\n\nCompare individual venue addresses before connecting cultural spaces, nightlife and the waterfront. A film screening, a public gathering and a beach visit need different access arrangements. Use current operator information for opening, admission and program details, and confirm the location attached to a particular event. Festival archives provide historical context; announced dates are needed for planning around a specific screening or gathering.",
    "sources": [
      "https://www.tlvfest.com/en/about/",
      "https://www.visit-tel-aviv.com/en/tel-avivs-beaches"
    ],
    "old_hook": null,
    "old_description": "Tel Aviv is a welcoming destination for LGBTQ+ travelers, known for its thriving gay scene and annual Pride parade, which attracts hundreds of thousands of participants. The city boasts a wide range of LGBTQ+-friendly bars, clubs, and beaches, making it an ideal spot for queer travelers to relax and express themselves. With its progressive attitude and inclusive atmosphere, Tel Aviv is a must-visit destination for anyone looking for a fun and accepting LGBTQ+ travel experience."
  },
  {
    "slug": "maspalomas",
    "id": "db82c006-b555-4ce7-ab79-c205342680b2",
    "old_hash": "bc34e25aabfa4fc25475eb6753286fd4",
    "hook": "Explore LGBTQ+ Maspalomas and Playa del Inglés around the Yumbo Centre, with cabaret, coastal context, published venue details and dated events.",
    "description": "The Yumbo Centre in Playa del Inglés provides a focal point for LGBTQ+ nightlife in the wider Maspalomas destination. Gran Canaria's tourism board describes its changing rhythm from daytime shopping to evening terraces, bars and clubs. The resort's coastal setting offers another part of a stay, with the beach and the Yumbo serving different purposes in an itinerary.\n\nCompare individual addresses before combining accommodation, a cabaret performance and a coastal visit. The island-wide directory can also include Las Palmas de Gran Canaria, a separate destination rather than another part of the same nightlife complex. Choose a particular show through the operator's current program. For Pride, carnival or another scheduled gathering, use announced dates and admission arrangements separately from the year-round venue listings.",
    "sources": [
      "https://www.grancanaria.com/turismo/en/gay-friendly/leisure/?MP=250-3327"
    ],
    "old_hook": null,
    "old_description": "Maspalomas, located in the southern part of Gran Canaria, is a popular destination for LGBTQ+ travelers, offering a vibrant and inclusive atmosphere. The area is home to the famous Maspalomas Dunes, a stunning natural wonder, and features a variety of LGBTQ+-friendly bars, restaurants, and accommodations. With its beautiful beaches, lively nightlife, and welcoming community, Maspalomas is an ideal spot for LGBTQ+ travelers looking to relax, have fun, and be themselves."
  },
  {
    "slug": "portland",
    "id": "9132a8ab-1245-4607-848d-4374e157d7a0",
    "old_hash": "b0d9b26c1fa3b86301b672a05a131f13",
    "hook": "Explore LGBTQ+ Portland, Oregon through queer arts, drag and city history, with published venue details, local sources and dated events.",
    "description": "Portland, Oregon's queer culture reaches beyond a single nightlife district. Travel Portland documents the historic Pink Triangle, drag performance, queer-owned shops and public art, including the Never Look Away mural in the Pearl District. These offer different starting points for a visit: a history walk, an arts-focused afternoon or an evening built around a specific performance.\n\nCompare individual addresses across the river and between neighborhoods before combining stops. A familiar business name may appear in older guides at a previous location, so use current operator details for the place you intend to visit. Choose a drag show, comedy night or community event through its announced program. The United States guide helps connect Portland with other destinations while keeping Oregon distinct from namesake cities.",
    "sources": [
      "https://www.travelportland.com/culture/gay-portland/"
    ],
    "old_hook": null,
    "old_description": "Portland is a welcoming destination for LGBTQ+ travelers, boasting a thriving queer community and a variety of gay-friendly bars, clubs, and events. The city is home to a number of LGBTQ+-owned businesses and organizations, and hosts several annual Pride celebrations and festivals, including the Portland Pride Waterfront Festival and Parade. With its inclusive atmosphere and abundance of queer-friendly attractions, Portland is an ideal destination for LGBTQ+ travelers looking to explore a new city."
  },
  {
    "slug": "marseille",
    "id": "2b2f1c9b-91c7-45ad-a7a3-cb06bcf4e63e",
    "old_hash": "5bac85683a561c6b631bb297fe679ad9",
    "hook": "Explore LGBTQ+ Marseille through Cours Julien, queer performance and community culture, with published venue details and dated events.",
    "description": "Cours Julien gives LGBTQ+ Marseille a useful point of orientation through street art, bars and performance spaces. Marseille's tourism board highlights queer programming at venues such as Boum and Le Pulse, while its wider guide also includes the LGBTQIA+ centre on rue Chevalier Roze and cultural spaces elsewhere in the city. These places serve different audiences and purposes across several neighborhoods.\n\nCompare individual addresses before connecting the Cours Julien area with the Vieux-Port or another Marseille stop. Choose a drag performance, concert or club night through the operator's current program. Community resources can have different visiting arrangements from public entertainment venues, so confirm access directly. For Pride or another gathering, use announced dates separately from the directory and consult the France guide for wider trip context.",
    "sources": [
      "https://www.marseille-tourisme.com/vivez-marseille-blog/le-blog-marseille-a-la-carte/guide-des-lieux-lgbtqia-et-gay-friendly-a-marseille/"
    ],
    "old_hook": null,
    "old_description": "Marseille, France is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a variety of gay-friendly bars, clubs, and events. The city hosts several LGBTQ+ festivals and events throughout the year, including the Marseille Pride march, which celebrates diversity and inclusivity. Marseille's eclectic neighborhoods, such as the Canebière and the Vieux-Port, offer a unique blend of history, culture, and nightlife that is sure to appeal to LGBTQ+ visitors."
  },
  {
    "slug": "melbourne",
    "id": "3ace7275-9350-4204-8e7a-c0acf8821c23",
    "old_hash": "ad113412763182ad059630f1e3c6e8bf",
    "hook": "Explore LGBTQ+ Melbourne through Fitzroy, Collingwood and St Kilda, with neighborhood guides, queer arts, published venues and dated events.",
    "description": "Melbourne's LGBTQ+ geography spans several neighborhoods. Visit Melbourne highlights Fitzroy and St Kilda alongside entertainment around South Yarra and Windsor, while the Victorian Pride Centre in St Kilda combines community resources with a bookshop, gallery and public programming. Queer film and the Midsumma arts festival offer further cultural perspectives on the city.\n\nUse the Fitzroy, Collingwood, Prahran, Brunswick and St Kilda guides to compare local places before connecting stops across Melbourne. A gallery visit, a community program and a late-night performance may call for different opening and admission arrangements. Check the location attached to a particular event, especially when a promoter uses several venues. Festival archives describe past editions; current organizer announcements provide the dates and program needed for a specific stay.",
    "sources": [
      "https://www.visitmelbourne.com/regions/melbourne/see-and-do/lgbtqia"
    ],
    "old_hook": "Vibrant cultural hub",
    "old_description": "Melbourne is a vibrant and inclusive city that warmly welcomes LGBTQ+ travelers, offering a thriving queer scene with numerous bars, clubs, and events. The city is home to the famous Midsumma Festival, a celebration of LGBTQ+ arts and culture, and hosts various other queer-friendly events throughout the year. With its progressive attitude and diverse community, Melbourne is an ideal destination for LGBTQ+ travelers looking for a safe and exciting experience."
  },
  {
    "slug": "nice",
    "id": "08685e84-d1a7-46c3-bf4e-6aa8b009de4a",
    "old_hash": "758d9fd24ec188aa23c1fa86d6ea0218",
    "hook": "Explore LGBTQ+ Nice through queer cinema, cabaret and Riviera culture, with published venue details, tourism sources and dated events.",
    "description": "Nice's LGBTQ+ cultural calendar offers more than an evening at the beach or a bar. The tourism board highlights the IN&OUT film festival, Pink Parade and Dolly Party, and publishes a separate calendar covering screenings, cabaret and other gatherings. Its Nice Rainbow Côte d'Azur initiative identifies participating businesses through a visitor-welcome framework developed with local associations.\n\nCompare individual addresses when combining the waterfront, city sightseeing and a particular performance. A wider Côte d'Azur listing may refer to another municipality, so check where an event actually takes place before arranging transport. Use current organizer announcements for tickets, dates and access arrangements, including seasonal programs. The France guide and other destination links help place a Nice stay within a longer itinerary along the coast or beyond.",
    "sources": [
      "https://www.explorenicecotedazur.com/en/your-stay/your-gay-friendly-holiday/"
    ],
    "old_hook": null,
    "old_description": "Nice, France is a popular destination for LGBTQ+ travelers, offering a vibrant and inclusive atmosphere with a variety of queer-friendly bars, clubs, and events. The city's famous Promenade des Anglais and historic Old Town are must-visit spots, and the nearby French Riviera provides stunning beaches and scenery. With its relaxed and welcoming vibe, Nice is an ideal destination for LGBTQ+ travelers looking to soak up the sun and enjoy the city's joie de vivre."
  },
  {
    "slug": "provincetown",
    "id": "83260a6c-a483-4847-a7fd-9ee6186ff4be",
    "old_hash": "2c390a1f6e7c66241186453c68342690",
    "hook": "Explore LGBTQ+ Provincetown through Commercial Street and Cape Cod culture, with published venue details, seasonal programs and dated events.",
    "description": "Commercial Street provides a point of orientation for LGBTQ+ Provincetown at the tip of Cape Cod. The town's tourism guide connects this setting with community celebrations such as Carnival, TransWeek and Holly Folly, showing how different seasons can shape a visit. A summer parade, an autumn gathering and a winter performance each bring their own program and atmosphere.\n\nChoose the focus of a stay before combining accommodation, cultural stops and nightlife. Compare individual venue addresses and consult operators for the opening pattern during your intended season. A place appearing in the year-round directory may run a different program in winter. Use current organizer announcements for specific event dates, tickets and access arrangements. The United States guide provides context when extending the trip beyond Provincetown.",
    "sources": [
      "https://ptowntourism.com/lgbtq/"
    ],
    "old_hook": null,
    "old_description": "Provincetown is a welcoming destination for LGBTQ+ travelers, offering a rich history of queer culture and a thriving community that celebrates diversity and inclusivity. Located at the tip of Cape Cod, this charming coastal town is home to a variety of LGBTQ+-friendly accommodations, restaurants, and entertainment venues, making it an ideal getaway for queer travelers. With its annual Pride celebrations and numerous LGBTQ+ events throughout the year, Provincetown is a must-visit destination for anyone looking for a fun and inclusive vacation experience."
  },
  {
    "slug": "basel",
    "id": "a0c1349b-da8a-43c4-9a64-39b6f0193fbf",
    "old_hash": "54a6b4b6c9c8792b5d53513467f5867b",
    "hook": "Explore LGBTQ+ Basel through queer cinema, Kaserne meeting places and cultural programs, with published venue details and dated events.",
    "description": "Basel's tourism guide connects LGBTQ+ culture with several kinds of public gathering. It highlights Zischbar at the KaBar in Kaserne Basel, queer film programming at kult.kino camera and parties organized across different clubs. The guide also describes Basel tickt bunt, whose program includes a Pride Walk alongside other cultural events. A film screening, an informal meeting and a festival walk each offer a different perspective on local queer culture.\n\nCompare individual addresses and the host venue named for each event. A recurring party or screening series still needs a current program before you plan around it. Choose between a film, a community gathering and a club night using operator information about admission and access. The Switzerland guide helps connect Basel with other destinations on a longer trip.",
    "sources": [
      "https://www.basel.com/en/basel-inspires/lgbtqia-guide"
    ],
    "old_hook": null,
    "old_description": "Basel, Switzerland is a welcoming destination for LGBTQ+ travelers, offering a unique blend of cultural attractions, historic landmarks, and a thriving queer community. The city hosts several LGBTQ+-friendly events and festivals throughout the year, including the Basel Pride parade, which celebrates diversity and inclusivity. With its tolerant and open-minded atmosphere, Basel is an excellent choice for LGBTQ+ travelers looking to explore a new and exciting destination in Europe."
  },
  {
    "slug": "seoul",
    "id": "66d9c8e6-8f4d-411b-9e22-773c4f3ae521",
    "old_hash": "1e61181ba29f638f13cf27df63061157",
    "hook": "Explore LGBTQ+ Seoul through queer film culture and Itaewon context, with published venue details, organizer sources and dated events.",
    "description": "Seoul's queer cultural programming offers a starting point beyond nightlife. The Korea Queer Film Festival publishes Korean and international film selections, while the Seoul Queer Culture Festival documents its broader program of public cultural events. Seoul's tourism board describes Itaewon through its international restaurants, shops and visitor facilities, providing geographic context for exploring another part of the city.\n\nCompare individual venue addresses rather than treating Seoul's different neighborhoods as one continuous evening route. A screening may use a different space from an organizer's contact address, so check the location attached to the specific program. Consult current announcements for dates, subtitles, tickets and entry arrangements; archived festival editions describe earlier events. The South Korea guide provides wider context when connecting Seoul with other destinations.",
    "sources": [
      "https://www.kqff.co.kr/english",
      "https://www.sqcf.org/english",
      "https://english.visitseoul.net/yongsan%26yeouido-area/Itaewon/ENP002077"
    ],
    "old_hook": "Vibrant queer culture in Seoul",
    "old_description": "Seoul, South Korea is a bustling city that offers a unique blend of traditional and modern culture, with a growing LGBTQ+ community and scene. While same-sex relationships are not as openly accepted as in some Western countries, Seoul has a thriving queer culture, with popular LGBTQ+ neighborhoods like Itaewon and Hongdae featuring bars, clubs, and events. LGBTQ+ travelers can find a welcoming atmosphere in these areas, with many locals and expats alike embracing diversity and inclusivity."
  },
  {
    "slug": "boston",
    "id": "532fb175-9e8f-4655-9a24-93d23e88734b",
    "old_hash": "1f980aec883efdd4060d8629b9e02a42",
    "hook": "Explore LGBTQ+ Boston through the South End and Jamaica Plain, with neighborhood guides, cabaret, published venue details and dated events.",
    "description": "The South End and Jamaica Plain offer different starting points for LGBTQ+ Boston. Meet Boston highlights neighborhood pubs and lounges in both areas, with cabaret and piano-bar programming at Club Cafe in the South End and live entertainment at the Midway Cafe in Jamaica Plain. Its guide also identifies queer venues in Back Bay and other parts of the city.\n\nOpen the South End or Jamaica Plain guide to compare local places, then check individual addresses before connecting neighborhoods. A meal with cabaret, a concert and a club night may have different seating and admission arrangements. Choose a particular performance through the operator's current program. For Pride or another scheduled gathering, use announced dates separately from the directory; the United States guide helps extend a Boston stay.",
    "sources": [
      "https://www.meetboston.com/explore/lgbtq-boston/"
    ],
    "old_hook": null,
    "old_description": "Boston is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a rich history of activism and advocacy. The city is home to many LGBTQ+-friendly neighborhoods, bars, and restaurants, including the popular Fenway and Jamaica Plain areas, which offer a variety of entertainment and nightlife options. From the annual Boston Pride parade to the many queer-owned businesses and organizations, Boston is a city that proudly celebrates diversity and inclusivity."
  }
]$guides$::jsonb)
    as s(slug text,id uuid,old_hash text,hook text,description text,sources jsonb,old_hook text)
)
update public.cities c
set description=s.description,
    editorial_hook=s.hook,
    description_i18n=case when coalesce(c.description_i18n,'{}'::jsonb) ? 'en'
      then jsonb_set(c.description_i18n,'{en}',to_jsonb(s.description))
      else c.description_i18n end,
    field_provenance=coalesce(c.field_provenance,'{}'::jsonb) || jsonb_build_object(
      'description',jsonb_build_object(
        'value',s.description,'source','editorial-primary-sources',
        'sources',s.sources,'source_urls',s.sources,'verified_at','2026-12-04',
        'previous',jsonb_build_object('value',c.description,'provenance',c.field_provenance->'description')),
      'editorial_hook',jsonb_build_object('value',s.hook,'source','editorial-primary-sources',
        'sources',s.sources,'source_urls',s.sources,'verified_at','2026-12-04','previous',jsonb_build_object('value',c.editorial_hook,'provenance',c.field_provenance->'editorial_hook'))),
    updated_at=now()
from seed s
where c.id=s.id and c.slug=s.slug
  and md5(coalesce(c.description,''))=s.old_hash
  and c.editorial_hook is not distinct from s.old_hook
  and c.seo_indexable=true and c.duplicate_of_id is null
  and c.shell_status not in ('ghost','merged');
