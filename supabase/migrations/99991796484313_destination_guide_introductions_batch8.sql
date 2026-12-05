-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-05. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "cape-town",
    "id": "07b56e5c-11bb-440d-85f1-0a4a93e41561",
    "old_hash": "a83dc7d511c069fe5da3e0db233da766",
    "hook": "Explore LGBTQ+ Cape Town through De Waterkant, Green Point and local arts, with neighborhood guides, published venues and dated events.",
    "description": "De Waterkant provides a cultural starting point for LGBTQ+ Cape Town through its cafés, galleries and neighborhood nightlife. Cape Town Tourism places the area between the city centre, Green Point and the V&A Waterfront, and highlights queer gathering places alongside independent shopping. These settings offer different ways to shape a visit, from a daytime arts stop to an evening performance.\n\nUse the De Waterkant and Green Point guides to compare published places before connecting neighborhoods. Check individual addresses and arrange transport for the stops you choose; a city-wide listing does not establish a continuous walking route. Consult current operators for opening, tickets and admission arrangements. For Pride or another scheduled gathering, use organizer announcements for dates and host venues, and the South Africa guide for wider trip context.",
    "sources": [
      "https://www.capetown.travel/your-neighbourhood-guide-to-de-waterkant/"
    ],
    "old_hook": "Vibrant city at the Cape",
    "old_description": "Cape Town, South Africa is a welcoming destination for LGBTQ+ travelers, offering a thriving queer scene with numerous gay-friendly bars, clubs, and events. South Africa was the first country in Africa to legalize same-sex marriage and has a constitution that protects the rights of LGBTQ+ individuals, making it a relatively safe and inclusive place to visit. From the stunning natural beauty of Table Mountain to the lively nightlife of De Waterkant, Cape Town has something to offer every kind of LGBTQ+ traveler."
  },
  {
    "slug": "pattaya",
    "id": "f5fa9b4c-2430-427b-9204-42d112fa233c",
    "old_hash": "08059c12fee2001682e7a8f6d3f9c460",
    "hook": "Explore LGBTQ+ Pattaya through Boyztown, Jomtien and performance culture, with neighborhood guides, published venue details and dated events.",
    "description": "Performance culture offers one starting point for LGBTQ+ Pattaya. The Tourism Authority of Thailand's directory includes Tiffany's Show, known for productions featuring transgender performers, while the Boyztown and Jomtien Complex guides help compare published nightlife places in different parts of the destination. A cabaret performance and an evening in a neighborhood bar need different planning.\n\nCheck individual venue addresses before connecting central Pattaya with Jomtien. Ko Samet is a separate island destination in Rayong, rather than another Pattaya neighborhood; an island beach or bar listing should not determine a route through Boyztown. Use current operator information for show programs, seating, opening and admission arrangements. For a particular event, confirm its announced host venue and date separately from the year-round directory.",
    "sources": [
      "https://trustedthailand.tourismthailand.org/en/establishments/detail/0650",
      "https://www.tourismthailand.org/Destinations/Provinces/Ko-Samet/468"
    ],
    "old_hook": null,
    "old_description": "Pattaya, Thailand is a vibrant and inclusive destination that has long been a popular spot for LGBTQ+ travelers, offering a wide range of bars, clubs, and entertainment venues catering to the community. The city's famous Boyztown and Sunee Plaza areas are hubs for LGBTQ+ nightlife and socializing, with many establishments welcoming visitors from around the world. With its tropical climate, beautiful beaches, and lively atmosphere, Pattaya is an attractive destination for LGBTQ+ travelers looking for a fun and accepting vacation spot."
  },
  {
    "slug": "austin",
    "id": "5ce12b6f-8221-4982-b2c3-d32ee0d96047",
    "old_hash": "4596a72a6eca1779ccb9786da54103f6",
    "hook": "Explore LGBTQ+ Austin through Fourth Street, live performance and neighborhood culture, with published venue details, local sources and dated events.",
    "description": "Fourth Street in the Warehouse District gives LGBTQ+ Austin a nightlife starting point. Visit Austin highlights the area's clubs, patio bars and performance programming, placing queer entertainment within a wider downtown setting of restaurants and live music. The Travis Heights guide covers a different part of Austin, offering another way to compare published local places before planning a stay.\n\nCheck each address before combining a downtown performance with stops south of the river. A ticketed concert, a drag show and an informal bar visit can involve different seating and admission arrangements. Choose a particular night through the operator's current program rather than assuming a recurring listing runs on every visit. For Pride or another gathering, use organizer dates separately from the directory and consult the United States guide for wider trip context.",
    "sources": [
      "https://www.austintexas.org/explore/lgbtq/downtown-warehouse-district/"
    ],
    "old_hook": null,
    "old_description": "Austin is a welcoming city for LGBTQ+ travelers, boasting a thriving queer community and a variety of inclusive bars, clubs, and events. The city hosts several popular LGBTQ+ festivals and events throughout the year, including the Austin Pride Festival and Parade, which celebrates diversity and promotes equality. With its eclectic atmosphere and open-minded spirit, Austin is an ideal destination for LGBTQ+ travelers looking for a fun and accepting getaway."
  },
  {
    "slug": "minneapolis",
    "id": "3feccd0b-9df4-4ce7-aef2-a1d4ad7f42b2",
    "old_hash": "5ca89675d0157d2b787f2c30e94479e8",
    "hook": "Explore LGBTQ+ Minneapolis through Loring Park, queer-owned businesses and neighborhood culture, with published venue details and dated events.",
    "description": "Loring Park offers one point of orientation for LGBTQ+ Minneapolis, alongside nightlife and community-owned businesses highlighted by Meet Minneapolis. Its LGBTQ+ visitor resources connect an evening out with places to shop, eat and explore during the day. The Loring Park, Lowry Hill East, North Loop and Northeast guides provide different neighborhood views of the published directory.\n\nCompare individual addresses before combining these areas into an itinerary. Minneapolis and Saint Paul are separate cities within the Twin Cities region, so check the actual host location of a regional event. A community gathering, a club night and a cultural stop may have different opening and admission arrangements. Use current operator programs and organizer announcements for specific dates; the United States guide helps place a Minneapolis stay within a longer trip.",
    "sources": [
      "https://www.minneapolis.org/things-to-do/itineraries/lgbtq/",
      "https://www.minneapolis.org/lgbtq-community/businesses/"
    ],
    "old_hook": null,
    "old_description": "Minneapolis is a welcoming city for LGBTQ+ travelers, boasting a thriving queer community and a variety of inclusive bars, clubs, and events. The city is home to the renowned Twin Cities Pride festival, which celebrates diversity and promotes equality, and also features several LGBTQ+-friendly neighborhoods, including Loring Park and Uptown. With its rich history of LGBTQ+ activism and its modern-day commitment to inclusivity, Minneapolis is an exciting and accepting destination for queer travelers."
  },
  {
    "slug": "budapest",
    "id": "152ab419-133b-4caa-8443-ade4372a1a9e",
    "old_hash": "fe8f64d1e31c64dc7d90b8083169fcb6",
    "hook": "Explore LGBTQ+ Budapest through queer cinema, ballroom culture and community programs, with published venue details, organizer sources and dated events.",
    "description": "Queer cinema and community programming offer a cultural starting point for LGBTQ+ Budapest. Budapest Pride's archive records documentary screenings and ballroom culture through collaborations such as KineDok's presentation of Grand Prize, a Croatian film exploring relationships within the Zagreb ballroom scene. These programs show one way local organizers connect Budapest audiences with international queer filmmaking.\n\nAn archived screening documents a past event, rather than confirming a current program or host venue. Compare the address attached to each published place before planning an evening, and use current organizer announcements for subtitles, admission and access arrangements. A recurring event name can appear at different locations. Keep Budapest distinct from other Hungarian cities when reading older venue imports, and consult the Hungary guide for wider destination context.",
    "sources": [
      "https://budapestpride.hu/en/esemeny/anybody-walking-x-kinedok/"
    ],
    "old_hook": null,
    "old_description": "Budapest, Hungary is a historic city that offers a unique blend of cultural experiences and nightlife, with a growing LGBTQ+ community and scene. While Hungary has faced challenges related to LGBTQ+ rights in recent years, Budapest remains a relatively welcoming and accepting destination, with many LGBTQ+-friendly bars, clubs, and events to explore. LGBTQ+ travelers can find a range of resources and support in the city, including the annual Budapest Pride festival, which celebrates diversity and promotes equality."
  },
  {
    "slug": "bordeaux-france",
    "id": "c118881b-5586-40ae-9fe0-89cbc44cacd3",
    "old_hash": "1f8dbacec7e7e4a742c4bbe6f23193e3",
    "hook": "Explore LGBTQ+ Bordeaux through queer nightlife and community culture, with published venue details, local tourism sources and dated events.",
    "description": "Bordeaux's LGBTQ+ visitor resources combine nightlife with community culture. The tourism board's queer bar guide describes different kinds of evening venues, while its listing for Le Girofard adds the perspective of a local LGBTQI+ community centre. A bar visit, a cultural program and a community gathering offer different ways to approach the city rather than one interchangeable nightlife route.\n\nCompare individual addresses before combining stops across Bordeaux, and check the arrangements for the specific place you intend to visit. A community resource can have different public visiting hours from an entertainment venue. Choose a concert, discussion or performance through its current organizer announcement, including admission details. Festival archives describe past editions; current dates and host venues are needed for a particular stay. The France guide provides wider trip context.",
    "sources": [
      "https://www.bordeaux-tourism.co.uk/bordeaux-night/bordeauxs-gay-and-lgbtq-bars",
      "https://congress.bordeaux-tourism.co.uk/girofard"
    ],
    "old_hook": null,
    "old_description": "Bordeaux is a city on the river Garonne in the Gironde department, southwestern France. A port city, it is the capital of the Nouvelle-Aquitaine region, as well as the prefecture of the Gironde department. Its inhabitants are called \"Bordelais\" (masculine) or \"Bordelaises\" (feminine). The term \"Bordelais\" may also refer to the city and its surrounding region."
  },
  {
    "slug": "columbus",
    "id": "a69d9858-b297-4d15-b1aa-4c5cfdeb4d9c",
    "old_hash": "fa0690588e3edd9dc34e88ade90e97c1",
    "hook": "Explore LGBTQ+ Columbus through Short North arts and neighborhood culture, with local guides, published venue details and dated events.",
    "description": "The Short North Arts District gives LGBTQ+ Columbus an arts-focused starting point through galleries, shops and nightlife. Experience Columbus highlights the Short North alongside German Village in its LGBTQ+ visitor resources, offering different neighborhood settings for a stay. The German Village, Italian Village, Olde Towne East, Short North and Victorian Village guides help compare published local places across the city.\n\nChoose between an arts afternoon, a neighborhood meal and a particular performance before connecting stops. Check individual addresses rather than treating all five areas as one entertainment complex. Use current operators for opening, seating and admission arrangements, and the host venue named in each event announcement. Pride and other scheduled gatherings need confirmed organizer dates separately from the directory. The United States guide helps extend a Columbus itinerary.",
    "sources": [
      "https://www.experiencecolumbus.com/lgbtq/",
      "https://www.experiencecolumbus.com/meetings-blog/post/lgbt-friendly-columbus/"
    ],
    "old_hook": null,
    "old_description": "Columbus is a vibrant and inclusive city that offers a warm welcome to LGBTQ+ travelers, with a thriving arts and culture scene and a variety of queer-friendly bars, clubs, and restaurants. The city is home to the Short North neighborhood, a popular hub for LGBTQ+ nightlife and entertainment, and hosts several annual Pride events and festivals. From its lively neighborhoods to its scenic parks and gardens, Columbus provides a unique and exciting experience for LGBTQ+ visitors."
  },
  {
    "slug": "san-bartolome-de-tirajana-es-dmlkn",
    "id": "64eea9ec-89f9-4b58-8435-cf7fc150056b",
    "old_hash": "1d6cf9a896e05b2a84d3684747674cac",
    "hook": "Explore LGBTQ+ San Bartolomé de Tirajana through coastal resorts and inland Tunte, with published venue details, tourism sources and dated events.",
    "description": "San Bartolomé de Tirajana brings different parts of southern Gran Canaria under one municipal name. The island tourism board describes inland Tunte alongside coastal resorts such as Playa del Inglés, Maspalomas and Meloneras, while its gay-friendly leisure guide highlights entertainment around the Yumbo Centre. This distinction matters when comparing a mountain village visit with LGBTQ+ nightlife near the coast.\n\nCheck the locality and address attached to each published place before arranging transport. A listing under the municipality does not mean every venue stands in Tunte or beside the Yumbo Centre. Choose accommodation, a cultural stop and a specific performance according to their actual locations. Use current operators for seasonal opening and admission arrangements, and organizer announcements for festival dates. The Spain guide provides wider context for travel beyond Gran Canaria.",
    "sources": [
      "https://www.grancanaria.com/turismo/pt/rotas/percurso-sul-oeste/san-bartolome-de-tirajana/",
      "https://www.grancanaria.com/turismo/en/gay-friendly/leisure/?MP=250-3327"
    ],
    "old_hook": null,
    "old_description": "San Bartolomé de Tirajana is a village and a Spanish municipality in the south-western part of the island of Gran Canaria in the Las Palmas province in the Canary Islands. With an area of 333.13 km2 (128.62 sq mi), San Bartolomé de Tirajana is the largest municipality in area on the island as well as the Canary Islands. The population is 56,698 (2013)."
  },
  {
    "slug": "montpellier-france",
    "id": "3d7d0448-7c9f-477e-aa8f-b9f6906db578",
    "old_hash": "755a2d067ec66b9106ac8c7f55528714",
    "hook": "Explore LGBTQ+ Montpellier through café culture, the Peyrou and community celebrations, with published venue details and dated events.",
    "description": "Montpellier's café terraces and public gathering places offer different starting points for an LGBTQ+ visit. The tourism board highlights Café de la Mer on Place du Marché aux Fleurs as a gay-friendly meeting place, while its Pride guide connects the celebration with the Peyrou promenade and the city centre. An afternoon terrace visit and a public event involve different settings and arrangements.\n\nCompare individual venue addresses before connecting central Montpellier with a performance elsewhere in the city. A tourism festival page may describe a general format or a past edition; consult the organizer's current announcement for the actual route, date and program. Check operators for opening, booking and admission details before planning around a particular night. The France guide helps connect Montpellier with other destinations on a longer trip.",
    "sources": [
      "https://www.montpellier-france.com/discover/festive/celebrate-and-have-a-good-time/terraces/",
      "https://www.montpellier-france.com/discover/festive/artistic-and-cultural-events/pride/"
    ],
    "old_hook": null,
    "old_description": "Montpellier is a city in southern France near the Mediterranean Sea. One of the largest urban centres in the region of Occitania, Montpellier is the prefecture of the department of Hérault. As of 2023, 310,240 people live in the city proper, while its metropolitan area has a population of 813,272 as of 2020. Montpellier is the third-largest French city near the Mediterranean coast, behind Marseille and Nice, and the seventh-largest city of France overall. The inhabitants are called Montpelliérains and Montpelliéraines."
  },
  {
    "slug": "philadelphia",
    "id": "bbcc18d2-ebd5-47b3-94ea-f7f3e40970b6",
    "old_hash": "1eb0ef7c47b44b773d7d85a08ebd1b73",
    "hook": "Explore LGBTQ+ Philadelphia through the Gayborhood, queer history and local culture, with neighborhood guides, published venues and dated events.",
    "description": "Philadelphia's Gayborhood offers a starting point for LGBTQ+ history, public art and nightlife. Visit Philadelphia describes its rainbow street markers, queer history tours and independent shops as parts of a wider cultural landscape. The Washington Square West guide helps compare published places around this central area, while East Passyunk Crossing and Mount Airy provide views of other Philadelphia neighborhoods.\n\nCheck individual addresses before connecting these parts of the city. A history walk, a cabaret performance and a visit to a community resource can have different booking and access arrangements. Choose a particular event through its current operator or organizer program, including the actual host venue. For Pride or another gathering, consult announced dates separately from the directory. The United States guide helps place Philadelphia within a wider itinerary.",
    "sources": [
      "https://www.visitphilly.com/articles/philadelphia/essential-lgbt-sites-things-to-do-philadelphia/"
    ],
    "old_hook": "City of Brotherly Love",
    "old_description": "Philadelphia is a welcoming destination for LGBTQ+ travelers, with a rich history of LGBTQ+ activism and a thriving queer community. The city is home to a variety of LGBTQ+-friendly bars, clubs, and restaurants, particularly in the Gayborhood neighborhood, which is a hub of queer culture and nightlife. From annual events like Philly Pride to the many LGBTQ+-owned businesses and organizations, Philadelphia offers a warm and inclusive environment for LGBTQ+ visitors to explore and express themselves."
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
        'sources',s.sources,'source_urls',s.sources,'verified_at','2026-12-05',
        'previous',jsonb_build_object('value',c.description,'provenance',c.field_provenance->'description')),
      'editorial_hook',jsonb_build_object('value',s.hook,'source','editorial-primary-sources',
        'sources',s.sources,'source_urls',s.sources,'verified_at','2026-12-05','previous',jsonb_build_object('value',c.editorial_hook,'provenance',c.field_provenance->'editorial_hook'))),
    updated_at=now()
from seed s
where c.id=s.id and c.slug=s.slug
  and md5(coalesce(c.description,''))=s.old_hash
  and c.editorial_hook is not distinct from s.old_hook
  and c.seo_indexable=true and c.duplicate_of_id is null
  and c.shell_status not in ('ghost','merged');
