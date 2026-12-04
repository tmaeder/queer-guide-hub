-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-04. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "toronto",
    "id": "bee4a7ce-84d0-42c2-8519-7ea16ec085d6",
    "old_hash": "9454503f61afaa0e70225800cbddfb18",
    "hook": "Explore LGBTQ+ Toronto through Church-Wellesley Village, Queer West and film culture, with neighborhood guides, venue details and dated events.",
    "description": "Church-Wellesley Village anchors one part of Toronto's queer geography, with bars, restaurants and performance spaces around Church Street and Wellesley Street East. Destination Toronto also identifies Queer West along Queen Street West, from Trinity Bellwoods Park toward Roncesvalles Avenue. These are distinct areas: choose a neighborhood before assuming that two listings belong to the same walking route.\n\nStart with the Church and Wellesley guide, then compare individual venue pages and their current programs. For a visit centered on cinema, Inside Out's 2SLGBTQ+ film programming offers a different starting point from nightlife. Look up announced screening dates and ticket arrangements directly; the year-round directory and a particular festival schedule answer different planning questions.",
    "sources": [
      "https://www.destinationtoronto.com/leisure-blog/post/lgbtq-culture-in-toronto",
      "https://insideout.ca/"
    ],
    "old_hook": "Diverse metropolis",
    "old_description": "Toronto is a vibrant and inclusive city that proudly celebrates its LGBTQ+ community, with a thriving gay village in the Church and Wellesley neighborhood. LGBTQ+ travelers will find a wide range of welcoming bars, clubs, and restaurants, as well as annual events like Pride Toronto, one of the largest Pride celebrations in North America. From its diverse neighborhoods to its world-class attractions, Toronto offers a warm and welcoming destination for LGBTQ+ visitors from around the globe."
  },
  {
    "slug": "manchester",
    "id": "7c3264e7-875d-4aef-abd1-88dc5d2c5ca7",
    "old_hash": "9eb0c7ba8437291e9c867208c83f0fec",
    "hook": "Explore LGBTQ+ Manchester around Canal Street, with queer heritage, neighborhood context, published venue details and upcoming events.",
    "description": "Manchester's Gay Village centers on Canal Street, but the city's LGBTQ+ history and cultural life extend beyond a single nightlife strip. Visit Manchester's walking trail connects places of queer significance, while its visitor guide highlights the Alan Turing statue and National Transgender Memorial Garden. A daytime heritage walk and a late-night performance offer different ways into the city.\n\nOpen the Canal Street guide to orient yourself, then use individual venue pages to compare programs rather than treating every bar as interchangeable. For clubs or performances elsewhere in Manchester, check the actual address before planning a route from the Village. Choose dated events for a particular visit and confirm admission arrangements with the organizer; heritage landmarks do not establish a venue's current schedule.",
    "sources": [
      "https://www.visitmanchester.com/ideas-and-inspiration/blog/post/visit-manchester-insiders-guide-part-10-lgbtq/",
      "https://www.visitmanchester.com/ideas-and-inspiration/lgbt/everyone-welcome-manchester-lgbtq-walking-trail/"
    ],
    "old_hook": null,
    "old_description": "Manchester is a welcoming city for LGBTQ+ travelers, boasting a thriving gay village with a variety of bars, clubs, and restaurants. The city hosts several popular LGBTQ+ events throughout the year, including Manchester Pride, one of the largest pride celebrations in the UK. With its rich history, cultural attractions, and inclusive atmosphere, Manchester is an excellent destination for LGBTQ+ travelers looking to explore a new city."
  },
  {
    "slug": "cologne",
    "id": "c7198e4f-01d5-4b07-adb0-df41041c2f41",
    "old_hash": "b6224a78de8dd762ec0d9269fe6b0679",
    "hook": "Explore LGBTQ+ Cologne around Schaafenstraße, with street-level nightlife context, published venue details, queer culture and dated events.",
    "description": "Schaafenstraße offers a compact starting point for LGBTQ+ nightlife in Cologne. The city's tourism board describes a concentration of bars, cafés and clubs along this street, with different crowds and programs close together. That concentration helps with orientation, but it does not make every Cologne listing part of the same cluster or every evening the same experience.\n\nUse individual venue addresses to compare a stop on Schaafenstraße with places elsewhere in the city. Look for the current program when choosing between a casual drink, a performance and a club night, and check admission details with the operator. If planning around a festival, use its announced dates separately from this year-round directory. The Germany guide and nearby destination links can help extend a trip beyond Cologne.",
    "sources": [
      "https://www.cologne-tourism.com/arts-culture/sights/detail/schaafenstrasse"
    ],
    "old_hook": null,
    "old_description": "Cologne, Germany is a welcoming destination for LGBTQ+ travelers, with a thriving queer scene and a long history of promoting diversity and inclusivity. The city is home to numerous gay bars, clubs, and events, including the popular Cologne Pride parade, which attracts thousands of visitors each year. With its open-minded atmosphere and rich cultural offerings, Cologne is an ideal destination for LGBTQ+ travelers looking to explore a new city and connect with a community."
  },
  {
    "slug": "puerto-vallarta",
    "id": "0a446701-1f7a-46eb-8c98-d91631e244d1",
    "old_hash": "ad5c02c79207b277654ed1ecfafd507f",
    "hook": "Explore LGBTQ+ Puerto Vallarta around Zona Romántica, with beach-and-city context, published venue details, neighborhood guides and dated events.",
    "description": "Puerto Vallarta's tourism board identifies the Romantic Zone, or Zona Romántica, as a focal point for LGBTQ+ bars, clubs and entertainment. The broader visit can combine that nightlife with the Malecón promenade and the city's cultural attractions. Decide whether you want a neighborhood-based evening or a trip built around beach time before comparing places across the directory.\n\nUse the Zona Romántica guide to narrow the area, then open venue pages for precise locations and current programs. A resort listing, a daytime stop and a late-night show need different arrangements even when all appear under Puerto Vallarta. For Pride or another scheduled gathering, confirm the announced dates and admission directly with the organizer rather than relying on a year-round destination description.",
    "sources": [
      "https://visitpuertovallarta.com/plan-your-trip/lgbt"
    ],
    "old_hook": null,
    "old_description": "Puerto Vallarta is a welcoming destination for LGBTQ+ travelers, offering a thriving gay scene with numerous bars, clubs, and resorts catering specifically to the community. The city's Romantic Zone is a hub for LGBTQ+ nightlife and entertainment, with many establishments proudly flying the rainbow flag. With its stunning beaches, rich culture, and inclusive atmosphere, Puerto Vallarta is an ideal destination for LGBTQ+ travelers looking for a fun and relaxing getaway."
  },
  {
    "slug": "osaka",
    "id": "4b11a2c6-ce7f-4eaa-a6eb-42a8bb738935",
    "old_hash": "63783497d5824dbca0cf8cb67a35d2b7",
    "hook": "Explore LGBTQ+ Osaka around Doyama near Umeda, with neighborhood context, published venue details and event programs for planning a night out.",
    "description": "Doyama in Osaka's Kita district provides a starting point for exploring the city's LGBTQ+ nightlife near the Osaka and Umeda terminal area. Osaka's tourism guide describes a mix of small bars, drag performances and dance venues here. The variety matters: choosing a particular program tells you more about an evening than assuming every place in the neighborhood offers the same experience.\n\nStart with the Doyama guide, then compare individual addresses and operator information. For a show or club night, check the intended audience, admission arrangements and current schedule before setting out. Keep wider Osaka sightseeing separate from those evening plans, and use dated event pages when timing a visit around a specific performance rather than the general nightlife area.",
    "sources": [
      "https://discover.osaka-info.jp/en/articles/doyama-nightlife"
    ],
    "old_hook": null,
    "old_description": "Osaka, Japan is a welcoming city for LGBTQ+ travelers, with a thriving nightlife scene and a variety of bars, clubs, and events catering to the community. While Japan's laws and social norms are still evolving to support LGBTQ+ rights, Osaka is known for its tolerant and accepting atmosphere, making it a great destination to explore. From the lively Doyama neighborhood to the city's many festivals and events, Osaka offers a unique and exciting experience for LGBTQ+ visitors."
  },
  {
    "slug": "milan",
    "id": "347cb4d3-76c1-4258-8ee6-000cccba3e6e",
    "old_hash": "f8e11a5c1a5a1dab7ff649d1047c76ee",
    "hook": "Explore LGBTQ+ Milan around Porta Venezia and Via Lecco, with neighborhood context, published venue details, queer culture and dated events.",
    "description": "Porta Venezia and Via Lecco offer one starting point for LGBTQ+ Milan. YesMilano's neighborhood itineraries also identify queer cultural geography beyond this cluster, including NoLo around Piazza Morbegno and the area near Stazione Centrale. These are useful points of orientation rather than a promise that every venue is within a short walk of the same street.\n\nOpen the Porta Venezia guide to compare local places, then check individual addresses when exploring farther afield. Choose between a café stop, a bar and a particular performance using the operator's current program, not the neighborhood label alone. For Pride or a ticketed night, verify the announced dates and entry arrangements separately from the year-round listings. The Italy guide provides a route into other destinations on the same trip.",
    "sources": [
      "https://www.yesmilano.it/esplora/itinerari/tre-quartieri-conoscere-la-comunita-lgbtqia"
    ],
    "old_hook": "Global fashion capital",
    "old_description": "Milan, Italy is a welcoming destination for LGBTQ+ travelers, offering a thriving gay scene and a variety of queer-friendly bars, clubs, and events. The city hosts an annual Pride parade and festival, and its cosmopolitan atmosphere makes it an inclusive and accepting place to visit. With its rich history, cultural attractions, and fashionable vibe, Milan is a must-visit destination for LGBTQ+ travelers looking to experience the best of Italian style and hospitality."
  },
  {
    "slug": "istanbul",
    "id": "2e980745-b908-46e5-8799-07525c61b3ad",
    "old_hash": "230e3cfd9eef3698ccb37cc662a65ee9",
    "hook": "Explore LGBTQ+ Istanbul with venue locations, cultural context around Beyoğlu and current travel advice to help plan a considered visit.",
    "description": "Plan an Istanbul visit around specific places and current programs rather than treating a broad nightlife area as a guarantee of an LGBTQ+ event. Beyoğlu provides one cultural point of orientation: Pera Museum lists its address in Tepebaşı, with exhibitions and visitor information on its own site. A museum visit and an evening venue serve different purposes, so compare locations before combining them in an itinerary.\n\nUse individual listings to research the venue and organizer directly. For public gatherings, the UK's FCDO notes that Pride events have been banned or dispersed; consult its current travel advice before making plans around an announced march. The Turkey guide offers wider country context, while dated event pages help distinguish a particular program from the general destination directory.",
    "sources": [
      "https://peramuseum.org/Home/Visit",
      "https://www.gov.uk/foreign-travel-advice/turkey/safety-and-security"
    ],
    "old_hook": "Vibrant metropolis on two continents",
    "old_description": "Istanbul, Turkey is a culturally rich destination that offers a unique blend of Eastern and Western influences, although LGBTQ+ travelers should be aware that the country's laws and social attitudes can be complex and challenging. While Istanbul has a long history of LGBTQ+ presence and activism, public displays of affection may be met with disapproval and some LGBTQ+-friendly establishments may be discreet or underground. Despite these considerations, many LGBTQ+ travelers find Istanbul to be a fascinating and rewarding destination, with a thriving queer community and a range of welcoming bars, clubs, and events."
  },
  {
    "slug": "santiago",
    "id": "0c89e7d9-47f7-4170-ad18-5749c06bbc16",
    "old_hash": "e724ec6e647104334fd5d793ad0ff24f",
    "hook": "Explore LGBTQ+ Santiago with Lastarria neighborhood context, city culture, published venue details and dated events for planning a visit.",
    "description": "Santiago's neighborhoods give different contexts to a city visit. Chile Travel describes Bellavista through its nightlife, street art and cultural landmarks, while Barrio Italia has workshops, antiques and cafés. Lastarria provides another area to explore through this directory's district guide. These city neighborhoods are not interchangeable, and a general tourism description does not establish a particular venue's LGBTQ+ program.\n\nStart with the Lastarria guide or compare individual venue addresses across Santiago. Build a daytime cultural route and an evening plan separately, checking where each listing actually sits. For a performance, party or public gathering, use dated event details and the organizer's current information. Confirm entry arrangements directly, then use the Chile guide when connecting Santiago with other stops on a longer trip.",
    "sources": [
      "https://chile.travel/en/attractions/barrio-italia-and-bellavista/",
      "https://chile.travel/en/activities/urban-tourism/nightlife/"
    ],
    "old_hook": "Vibrant LGBTQ+ scene",
    "old_description": "Santiago, Chile is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a growing number of gay-friendly bars, clubs, and events. The city has made significant strides in recent years in terms of LGBTQ+ rights and visibility, making it an exciting and inclusive place to visit. From the trendy bars of the Bellas Artes neighborhood to the annual Santiago Pride parade, there's something for every LGBTQ+ traveler to enjoy in this beautiful and diverse city."
  },
  {
    "slug": "atlanta",
    "id": "2356f3c8-8031-45cf-b778-c3a2eb7b3891",
    "old_hash": "cc4c89d09536795a0ad18bbd9689ffc7",
    "hook": "Explore LGBTQ+ Atlanta through Midtown and neighborhood guides, with queer performance culture, published venue details and upcoming events.",
    "description": "Midtown and Piedmont Park offer starting points for understanding LGBTQ+ Atlanta. Discover Atlanta's visitor guide highlights the rainbow crosswalk at 10th Street and Piedmont Avenue alongside cultural places such as Out Front Theatre, whose work centers LGBTQ+ stories. A park visit, a neighborhood bar and a theater performance give different reasons to explore the city.\n\nCompare the Midtown, Ansley Mall, Cheshire Bridge Road and East Atlanta guides by location rather than assuming their venues form one compact nightlife area. Open individual listings to choose a particular program and check the operator's current details. For a performance or Pride-related visit, confirm announced dates and ticket arrangements separately from the year-round directory. Nearby destination links can help with a wider trip through the United States.",
    "sources": [
      "https://discoveratlanta.com/stories/things-to-do/essential-lgbtq-friendly-places-to-visit-in-atlanta/"
    ],
    "old_hook": null,
    "old_description": "Atlanta is a welcoming city for LGBTQ+ travelers, with a thriving queer community and a variety of bars, clubs, and events to explore. The city is home to the Atlanta Pride Festival, one of the largest and most popular pride celebrations in the country, and has a number of LGBTQ+-friendly neighborhoods, including Midtown and Decatur. From its rich history to its modern-day nightlife, Atlanta offers a unique and inclusive experience for LGBTQ+ visitors."
  },
  {
    "slug": "seattle",
    "id": "8b78f0e6-1b33-432b-b41c-3cb6eb21914d",
    "old_hash": "5caea71dfaa06c6aa5adad44084cbdcf",
    "hook": "Explore LGBTQ+ Seattle around Capitol Hill, with neighborhood history, queer culture, published venue details and dated events across the city.",
    "description": "Capitol Hill, east of downtown Seattle, offers a starting point for exploring the city's LGBTQ+ history, businesses and nightlife. Visit Seattle highlights the neighborhood's queer culture and rainbow crosswalks while also pointing visitors toward LGBTQ+ places elsewhere in the city. Use that neighborhood context for orientation without assuming every Seattle listing is close to Capitol Hill.\n\nOpen the Capitol Hill guide to compare local venues, then check individual addresses and programs for a particular evening. A daytime cultural stop, a live performance and a late-night event call for different plans. If visiting for Pride or another scheduled gathering, confirm the organizer's announced dates and admission information separately from this directory. The United States guide and other destination links can help extend a regional itinerary.",
    "sources": [
      "https://visitseattle.org/things-to-do/lgbtq/",
      "https://visitseattle.org/neighborhoods/capitol_hill/"
    ],
    "old_hook": null,
    "old_description": "Seattle is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a wide range of inclusive bars, clubs, and events. The city is home to the famous Capitol Hill neighborhood, a historic hub of LGBTQ+ culture and activism, and hosts various Pride celebrations throughout the year. From queer-owned businesses to LGBTQ+-friendly accommodations, Seattle offers a warm and inclusive atmosphere for visitors of all orientations and identities."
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
