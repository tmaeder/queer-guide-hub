-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-04. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "palm-springs",
    "id": "82b9cb3e-0058-4156-9068-8b9f530aae07",
    "old_hash": "dc48f77023a6729f2a4d8a67f23568d7",
    "hook": "Explore LGBTQ+ Palm Springs around the Arenas District, with downtown nightlife, cultural stops, published venue details and dated events.",
    "description": "The Arenas District gives LGBTQ+ Palm Springs a compact downtown starting point. Visit Greater Palm Springs places this concentration of bars, restaurants and shops just off Indian Canyon Drive. A cabaret performance, a casual drink and a daytime shopping visit offer different ways to experience the area, even when their addresses sit close together.\n\nCompare individual venue locations before extending an evening beyond Arenas Road. The wider Greater Palm Springs destination includes other communities and resort areas, so a regional listing does not necessarily belong to the downtown cluster. Choose a particular show through the operator's current program and confirm any admission arrangements. Dated events help plan a specific stay, while the United States guide provides context for a longer trip.",
    "sources": [
      "https://www.visitgreaterpalmsprings.com/lgbtq/nightlife-and-dining/arenas-district/"
    ],
    "old_hook": null,
    "old_description": "Palm Springs is a vibrant and inclusive oasis in the California desert, offering a wide range of LGBTQ+-friendly accommodations, restaurants, and activities. The city has a long history of embracing diversity and hosts various events and festivals throughout the year, including the Greater Palm Springs Pride parade and festival. With its warm and welcoming atmosphere, Palm Springs is an ideal destination for LGBTQ+ travelers looking to relax, have fun, and connect with the community."
  },
  {
    "slug": "san-diego",
    "id": "91f121c3-d0f3-4845-ada9-319b4404780e",
    "old_hash": "990752ffd3a45325b6ab993a8a5b53a3",
    "hook": "Explore LGBTQ+ San Diego through Hillcrest and North Park, with neighborhood guides, cafés, nightlife, published venue details and dated events.",
    "description": "Hillcrest is a useful starting point for LGBTQ+ San Diego. San Diego's tourism board describes this neighborhood north of downtown through its LGBTQ+ community, cafés, independent shops, restaurants and nightlife. A daytime visit can follow a different route from an evening built around a drag performance or a particular club night.\n\nOpen the Hillcrest guide to compare local places, and use the North Park guide for another neighborhood perspective. Check individual addresses before combining these areas with downtown or the coast; the city directory covers more than one walkable cluster. Consult current operator programs for performances and admission arrangements. For Pride or another gathering, confirm announced dates separately from the year-round listings. The United States guide helps connect San Diego with other destinations.",
    "sources": [
      "https://www.sandiego.org/beaches-neighborhoods/uptown-san-diego/hillcrest"
    ],
    "old_hook": null,
    "old_description": "San Diego is a welcoming destination for LGBTQ+ travelers, offering a thriving community with a variety of queer-friendly bars, clubs, and events. The city's Hillcrest neighborhood is particularly notable for its rich LGBTQ+ history and culture, featuring a range of shops, restaurants, and nightlife options that cater to the community. With its year-round mild climate and stunning natural beauty, San Diego is an ideal destination for LGBTQ+ travelers looking to relax, explore, and connect with like-minded individuals."
  },
  {
    "slug": "denver",
    "id": "a11395e4-ee56-4141-bbae-8f62eecb7ed8",
    "old_hash": "ca58d744e354930f05924b882bffeb20",
    "hook": "Explore LGBTQ+ Denver through Capitol Hill, Colfax and queer history, with neighborhood guides, published venue details and dated events.",
    "description": "Capitol Hill and Colfax provide useful orientation for LGBTQ+ Denver. Visit Denver connects these areas with the city's queer history, including Cheesman Park and a self-guided history tour developed with community partners. That cultural context can shape a daytime walk as well as an evening out, without making every nearby business an LGBTQ+ venue.\n\nStart with the Capitol Hill guide, then compare individual addresses and current programs across Denver. A history stop, a café visit and a ticketed performance need different timing. Use the tour organizer's current information before depending on a particular route or access arrangement. For Pride or another scheduled gathering, check announced dates separately from the directory. The United States guide provides a route into other destinations on a longer trip.",
    "sources": [
      "https://visitdenver.com/about-denver/lgbtq/"
    ],
    "old_hook": null,
    "old_description": "Denver is a welcoming city for LGBTQ+ travelers, with a thriving queer community and a variety of bars, clubs, and events catering to diverse interests. The city hosts an annual PrideFest celebration, one of the largest in the US, and is home to the Center on Colfax, a prominent LGBTQ+ community center offering resources and support. From queer-owned businesses to inclusive neighborhoods like Capitol Hill, Denver offers a warm and inclusive environment for LGBTQ+ visitors to explore and express themselves."
  },
  {
    "slug": "hamburg",
    "id": "a22dc107-45cc-491e-af45-d91ebc1eda3c",
    "old_hash": "e44603c46f05ff2e8d34dc747e21c862",
    "hook": "Explore LGBTQ+ Hamburg around St Georg and Lange Reihe, with neighborhood guides, café culture, nightlife, published venues and dated events.",
    "description": "St Georg offers a clear starting point for LGBTQ+ Hamburg. Hamburg's tourism board highlights cafés and bars around Lange Reihe, close to the main railway station. St Pauli provides a different nightlife setting elsewhere in the city, so these areas work better as distinct planning choices than as one continuous neighborhood.\n\nOpen the St Georg guide to compare local places, then check individual venue addresses before adding other Hamburg stops. A daytime café visit, a drag performance and a club night call for different programs and admission arrangements. Choose a specific evening through the operator's current announcements. For Hamburg Pride, Winter Pride or another scheduled gathering, use the organizer's published dates separately from the year-round directory. The Germany guide helps extend the trip beyond Hamburg.",
    "sources": [
      "https://www.hamburg-travel.com/discover-hamburg/hamburg-for/lgbtq/"
    ],
    "old_hook": null,
    "old_description": "Hamburg, Germany is a welcoming destination for LGBTQ+ travelers, with a thriving queer scene and a long history of tolerance and acceptance. The city's St. Georg neighborhood is particularly popular with the LGBTQ+ community, offering a variety of bars, clubs, and cafes that cater to diverse tastes and preferences. From its annual Pride parade to its numerous queer-friendly events and venues, Hamburg is a city that proudly celebrates diversity and inclusivity."
  },
  {
    "slug": "phoenix",
    "id": "98b4b94d-e155-4062-a83b-f0a76eadf8a8",
    "old_hash": "cf0838a35246be1bc72c50447df621ad",
    "hook": "Explore LGBTQ+ Phoenix with Melrose, Encanto and Alhambra context, neighborhood guides, published venue details, arts and dated events.",
    "description": "The Melrose District offers one starting point for LGBTQ+ Phoenix. Visit Phoenix describes a stretch of Seventh Avenue between Indian School Road and Camelback Road where LGBTQ+ bars sit alongside vintage shops, public art and places to eat. Those different uses support a daytime visit as well as an evening centered on a specific venue.\n\nCompare individual addresses before building a route across the city. The Encanto and Alhambra guides provide broader neighborhood context rather than a promise that every listing sits on the Melrose strip. Check current operator announcements for a performance, club night or admission arrangement. For Pride or another scheduled gathering, use announced dates separately from the directory. The United States guide helps connect Phoenix with other destinations on a longer trip.",
    "sources": [
      "https://www.visitphoenix.com/lgbtq/melrose-district/"
    ],
    "old_hook": "Vibrant LGBTQ+ scene in the desert",
    "old_description": "Phoenix is a vibrant and inclusive destination that offers a wide range of LGBTQ+-friendly attractions, events, and activities. The city is home to the Melrose District, a popular LGBTQ+ neighborhood with numerous bars, clubs, and restaurants, as well as the annual Phoenix Pride festival, which celebrates diversity and promotes unity. With its warm desert climate and welcoming atmosphere, Phoenix is an ideal destination for LGBTQ+ travelers looking to explore the American Southwest."
  },
  {
    "slug": "torremolinos",
    "id": "1a768093-d477-447e-8499-4cda3087850a",
    "old_hash": "b200823de887112c7cdc27b7d039f6fb",
    "hook": "Explore LGBTQ+ Torremolinos around La Nogalera, with a district guide, central nightlife, published venue details and dated events.",
    "description": "La Nogalera gives LGBTQ+ Torremolinos a central point of orientation. The municipal tourism guide describes its pedestrian square and nightlife venues, while nearby Pueblo Blanco offers another setting for bars and restaurants. Compare the two areas and their individual addresses rather than assuming every Torremolinos listing belongs to the same square.\n\nOpen the La Nogalera guide to explore published local venues, then choose a particular performance or club night through the operator's current program. A daytime coastal visit and a late-night event may need separate plans, including transport between stops. For Pride or another scheduled gathering, confirm announced dates and admission arrangements directly. The Spain guide and other destination links provide wider context when combining Torremolinos with a longer trip.",
    "sources": [
      "https://turismotorremolinos.es/en/what-to-do/lgtbi-gay-friendly-torremolinos/",
      "https://turismotorremolinos.es/en/what-to-do/night-life/"
    ],
    "old_hook": null,
    "old_description": "Torremolinos, a coastal town in southern Spain, has a long history of welcoming LGBTQ+ travelers and offers a vibrant and inclusive atmosphere. The town's La Nogalera neighborhood is particularly popular with the LGBTQ+ community, featuring a variety of gay-friendly bars, restaurants, and beaches. With its warm climate, beautiful beaches, and lively nightlife, Torremolinos is an ideal destination for LGBTQ+ travelers looking for a fun and relaxing vacation in a welcoming and accepting environment."
  },
  {
    "slug": "lyon",
    "id": "0218d34e-8b6b-47d6-9f7e-9871065d8c19",
    "old_hash": "31acb18a2671b7ce3c711813dbbc3d5c",
    "hook": "Explore LGBTQ+ Lyon through queer cinema, drag and nightlife, with published venue details, cultural context and dated events for planning.",
    "description": "Lyon's LGBTQ+ visitor guide offers several ways to approach an evening, from bars and drag performances to music-led events. The tourism board also documents Écrans Mixtes, an LGBTQI+ film festival with programming across Lyon and its surrounding area. A cinema visit and a club night provide different cultural starting points rather than interchangeable attractions.\n\nCompare individual venue locations before connecting stops in one itinerary. A promoter may use several performance spaces, so check the address attached to the particular event rather than only the organizer's regular contact details. Consult current announcements for screening times, tickets and admission arrangements; an archived festival edition is not a current schedule. The France guide and other destination links help place a Lyon stay within a wider trip.",
    "sources": [
      "https://en.visiterlyon.com/discover/lyon-the-way-you-like-it/lyon-a-lgbtq-city/our-favourite-lgbtq-addresses-for-going-out",
      "https://en.visiterlyon.com/out-and-about/what-s-on/festivals/festival-ecrans-mixtes"
    ],
    "old_hook": null,
    "old_description": "Lyon, France is a welcoming city for LGBTQ+ travelers, with a thriving queer community and a variety of gay-friendly bars, clubs, and events. The city hosts several annual LGBTQ+ festivals and pride celebrations, including the Lyon Pride march, which takes place in June. Lyon's inclusive atmosphere and rich cultural heritage make it an excellent destination for LGBTQ+ travelers looking to explore a new city."
  },
  {
    "slug": "montreal",
    "id": "bc31cd2e-3e5e-44c9-be72-a3a2e89b28d7",
    "old_hash": "4164bb1a44c62c0fc70686157d410804",
    "hook": "Explore LGBTQ+ Montréal through the Village and city culture, with neighborhood guides, published venue details, seasonal streets and dated events.",
    "description": "Montréal's Village offers a starting point around Sainte-Catherine Street East. Tourisme Montréal describes terraces, performance spaces and Place du Village, with pedestrianization shaping the street during the summer season. That seasonal arrangement should not be assumed for a winter visit; check current city announcements before planning around a traffic-free route.\n\nOpen the Village guide to compare local venues, or explore Mile End, Shaughnessy Village and Stanley Street through their separate guides. These areas give different perspectives on Montréal rather than one continuous nightlife strip. Choose a particular performance or gathering through the operator's current program, including admission arrangements. Dated events help with a specific stay, while the Canada guide provides context when extending the trip to other destinations.",
    "sources": [
      "https://www.mtl.org/en/experience/summer-village"
    ],
    "old_hook": "Vibrant cultural hub",
    "old_description": "Montreal is a welcoming destination for LGBTQ+ travelers, boasting a thriving queer community and a plethora of gay-friendly bars, clubs, and events. The city's Gay Village, located in the heart of downtown, is a must-visit destination, featuring a lively atmosphere, colorful street art, and a variety of queer-owned businesses. With its rich history of LGBTQ+ activism and its annual Pride celebrations, Montreal is an ideal destination for queer travelers looking for a fun, inclusive, and culturally rich experience."
  },
  {
    "slug": "munich",
    "id": "fb46a103-3465-4112-ae6f-e999722f70fb",
    "old_hash": "f4704ace3c326aa876760836c94ecbf9",
    "hook": "Explore LGBTQ+ Munich through Glockenbach, Gärtnerplatz and queer history, with neighborhood guides, published venue details and dated events.",
    "description": "Glockenbach and the area around Gärtnerplatz provide useful orientation for LGBTQ+ Munich. Munich's tourism board connects these streets with queer history, community meeting places and café culture. Its cultural walking tours offer another perspective on the neighborhood beyond an evening focused on bars or clubs.\n\nStart with the Glockenbachviertel guide, then compare individual venue addresses and current programs before adding other Munich stops. A community café, a history walk and a ticketed performance have different visiting arrangements. Check directly before planning around a particular tour or show, and distinguish a public event from an organization's regular office hours. For Pride or another scheduled gathering, use announced dates separately from the directory. The Germany guide helps connect Munich with other destinations.",
    "sources": [
      "https://www.munich.travel/artikel/muenchen-tipps-fuer/die-besten-tipps-fuer-lgbtiq"
    ],
    "old_hook": null,
    "old_description": "Munich, Germany is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a variety of gay-friendly bars, clubs, and events. The city hosts several popular LGBTQ+ festivals and events throughout the year, including the Munich Pride parade, which celebrates diversity and inclusivity. Munich's open-minded and tolerant atmosphere makes it an excellent choice for LGBTQ+ travelers looking to explore a new city with confidence and comfort."
  },
  {
    "slug": "taipei",
    "id": "879b89dd-5baf-49af-a2a8-c01ee2f1d706",
    "old_hash": "44e9868558d301fc8dfa629c911cfb28",
    "hook": "Explore LGBTQ+ Taipei through Ximending, the Red House and queer cultural landmarks, with published venue details and dated events.",
    "description": "Ximending offers a starting point for LGBTQ+ Taipei around the Red House. Taipei's tourism board describes this historic building through its creative and cultural uses, with nearby gay bars forming another part of the visitor experience. Its rainbow-themed city route also includes landmarks such as 228 Peace Park, giving a broader perspective than nightlife alone.\n\nCompare individual addresses before connecting cultural stops with an evening out. A market visit, a performance inside a cultural venue and a nearby bar may have different opening and admission arrangements. Choose particular programs through current operator announcements rather than assuming that every space around the Red House follows the same schedule. Dated events help plan a specific stay, while the Taiwan guide provides wider destination context.",
    "sources": [
      "https://www.travel.taipei/en/must-visit/rainbow",
      "https://www.travel.taipei/en/attraction/details/503"
    ],
    "old_hook": "Vibrant queer scene",
    "old_description": "Taipei, Taiwan is a welcoming destination for LGBTQ+ travelers, with a thriving queer scene and a strong reputation for inclusivity. As the first country in Asia to legalize same-sex marriage, Taiwan offers a unique and accepting environment for LGBTQ+ visitors to explore and express themselves. From the city's lively gay bars and clubs to its annual Pride parade, Taipei is a must-visit destination for LGBTQ+ travelers looking to experience a blend of traditional culture and modern queer culture."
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
