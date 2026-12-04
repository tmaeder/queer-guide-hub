-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-04. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "berlin",
    "id": "5761c6c4-3ed6-4429-832b-025e508db544",
    "old_hash": "a05c560c9b56c149e551d231038ae324",
    "hook": "Explore LGBTQ+ Berlin through Schöneberg, Kreuzberg and Friedrichshain, with district guides, queer venues and upcoming events.",
    "description": "Berlin's queer geography extends beyond a single nightlife district. Schöneberg around Nollendorfplatz is a starting point for its LGBTQ+ history and bars; Kreuzberg and Friedrichshain offer other areas to explore. Choose a district before choosing individual stops, rather than treating venues across the city as one walkable cluster.\n\nUse the neighborhood guides to compare locations and the venue pages to check addresses and links to operators. For a club night, confirm the specific event and door policy with its organizer. Upcoming events below are separate from the year-round venue directory, so check the date before adding one to a trip.",
    "sources": [
      "https://www.visitberlin.de/en/gay-berlin-lgbtq-guide-berlin"
    ],
    "old_hook": "Vibrant queer culture",
    "old_description": "Berlin, Germany is a welcoming destination for LGBTQ+ travelers, offering a rich history of queer culture and a thriving community. The city is home to a variety of LGBTQ+-friendly bars, clubs, and events, particularly in the Schöneberg and Kreuzberg neighborhoods. With its annual Pride parade and numerous queer festivals throughout the year, Berlin provides a safe and inclusive space for LGBTQ+ visitors to express themselves and connect with the local community."
  },
  {
    "slug": "paris",
    "id": "b46a28a1-5c7a-41ac-a2cc-5b03448f6f69",
    "old_hash": "0c4dfa65f559ef47ea694e15e6bfc15e",
    "hook": "Explore LGBTQ+ Paris around Le Marais, with neighborhood context, queer venue listings and upcoming events for planning a visit.",
    "description": "Le Marais is a useful starting point for LGBTQ+ Paris, especially the streets around Rue des Archives and Rue Sainte-Croix de la Bretonnerie. The Paris tourist office identifies Saint-Paul and Hôtel de Ville as access points to the area. Pair the neighborhood's bars and shops with time to explore its streets, rather than treating the city guide as a nightlife checklist.\n\nOpen the Marais guide for local context, then compare individual venue addresses and operator links. A listing does not confirm that a business is open today or that an event takes place every night. Check the upcoming calendar separately and confirm practical details before setting out.",
    "sources": [
      "https://parisjetaime.com/eng/article/the-marais-paris-gay-a654"
    ],
    "old_hook": "City of Light",
    "old_description": "Paris, the City of Light, is a welcoming destination for LGBTQ+ travelers, with a rich history of queer culture and a thriving community. The city is home to the famous Le Marais neighborhood, a hub for LGBTQ+ bars, clubs, and restaurants, as well as the annual Paris Pride parade, which attracts thousands of participants and spectators. From its iconic landmarks to its queer scene, Paris offers a unique and inclusive experience for LGBTQ+ visitors."
  },
  {
    "slug": "new-york",
    "id": "2a13fd8c-175c-4a34-bacc-7bb5afaa4506",
    "old_hash": "2c1171d3dc3f1433f6e32e6e0241a70f",
    "hook": "Explore LGBTQ+ New York from Greenwich Village to Jackson Heights, with neighborhood guides, venue listings and upcoming events.",
    "description": "New York's LGBTQ+ history and present-day communities span several boroughs. Stonewall National Monument provides a starting point for understanding the 1969 uprising, while Jackson Heights is an important LGBTQ+ neighborhood in Queens. These are different parts of the city: plan travel between them instead of grouping every New York listing into a single walking route.\n\nUse the district pages to narrow your visit, then inspect venue addresses and event dates. Decide whether a stop is about history, meeting people or a particular performance before building an itinerary. The directory and upcoming calendar answer different questions; confirm admission and opening details through each operator's own channels.",
    "sources": [
      "https://www.nps.gov/ston/index.htm",
      "https://www.business.nyctourism.com/press-media/press-releases/nyc-company-invites-visitors-to-explore-queens-like-a-new-yorker"
    ],
    "old_hook": "The city that never sleeps",
    "old_description": "New York is a welcoming destination for LGBTQ+ travelers, with a rich history of queer culture and activism, from the iconic Stonewall Inn to the annual Pride March. The city offers a diverse range of LGBTQ+-friendly neighborhoods, bars, clubs, and events, including the West Village, Hell's Kitchen, and Brooklyn's Bushwick and Williamsburg areas. With its inclusive atmosphere and endless entertainment options, New York is an ideal destination for LGBTQ+ travelers looking to explore and express themselves."
  },
  {
    "slug": "san-francisco",
    "id": "4b40014b-047f-4b3f-bf47-c081107b1e10",
    "old_hash": "01c3333cfafa7f211a32eaf2f8c80e87",
    "hook": "Explore LGBTQ+ San Francisco through the Castro and SoMa, with neighborhood history, queer venue listings and upcoming events.",
    "description": "The Castro is a starting point for LGBTQ+ San Francisco, with a concentration of queer history, businesses and nightlife. SoMa offers another part of the city's LGBTQ+ story, including its leather community. Exploring both gives a different picture from treating the Castro as the whole of queer San Francisco.\n\nStart with the district guides to understand where places sit, then compare venue pages for the kind of visit you want. Keep historical interest separate from current opening status: a place can matter to queer history without running the same program today. For a particular night out, use dated event listings and verify details with the operator.",
    "sources": [
      "https://www.sftravel.com/neighborhoods/castro",
      "https://www.sftravel.com/article/uncovering-san-franciscos-lgbtq-history-citys-most-popular-%E2%80%98hoods"
    ],
    "old_hook": null,
    "old_description": "San Francisco is a welcoming destination for LGBTQ+ travelers, renowned for its rich history of activism and its thriving queer community. The city is home to the iconic Castro District, a hub of LGBTQ+ culture and nightlife, as well as numerous queer-owned businesses, bars, and restaurants. With its strong reputation for inclusivity and acceptance, San Francisco is an ideal destination for LGBTQ+ travelers looking to explore a city that proudly celebrates diversity and individuality."
  },
  {
    "slug": "chicago",
    "id": "5a45656d-9963-420a-b199-9184a222d01a",
    "old_hash": "2bc9aa371e2a4430f51aa357715f720a",
    "hook": "Explore LGBTQ+ Chicago around Northalsted and Andersonville, with district guides, queer venue listings and upcoming events.",
    "description": "Northalsted, also known as Boystown, and Andersonville offer different starting points for LGBTQ+ Chicago. Northalsted is associated with the city's queer nightlife, while Andersonville adds another neighborhood perspective to a visit. Choose a district as a base for each part of your day instead of assuming every Chicago listing is nearby.\n\nCompare the neighborhood guides with the venue directory, then check the upcoming calendar for a specific performance or gathering. An annual celebration and a regular venue listing are not interchangeable: dates, admission and programs can change. Use operator links to confirm the details that matter to your visit, including access arrangements.",
    "sources": [
      "https://www.choosechicago.com/articles/lgbtq-plus/the-ultimate-lgbtq-chicago-guide/"
    ],
    "old_hook": "Windy City charm",
    "old_description": "Chicago is a welcoming destination for LGBTQ+ travelers, boasting a thriving queer community and a variety of inclusive bars, clubs, and events. The city's Boystown neighborhood, also known as East Lakeview, is a hub for LGBTQ+ culture and nightlife, featuring rainbow-colored crosswalks and a plethora of queer-owned businesses. From Pride parades to queer film festivals, Chicago offers a wide range of activities and events that celebrate diversity and inclusivity."
  },
  {
    "slug": "london",
    "id": "bfa0a65c-b8c0-4665-8908-19e2553ae262",
    "old_hash": "83b9514af2d76b5c718707fbc378a2d3",
    "hook": "Explore LGBTQ+ London starting with Soho, with neighborhood context, queer venue listings and dated events across the city.",
    "description": "Soho provides a central starting point for LGBTQ+ London, with bars, entertainment and shopping close to the West End. It is one part of a much larger city, so compare addresses before combining a Soho stop with an event elsewhere. The area guide is useful for orientation; individual venue and event pages provide the details for a particular visit.\n\nBuild a day around the places you want to spend time in rather than the number of listings available. Check the date and location of each performance, and confirm current entry rules with the organizer. For late finishes, consult current transport information instead of assuming the same journey is available all night.",
    "sources": [
      "https://www.visitlondon.com/things-to-do/london-areas/soho"
    ],
    "old_hook": "Diverse global city",
    "old_description": "London is a welcoming destination for LGBTQ+ travelers, with a thriving queer scene and a wide range of bars, clubs, and events to explore. The city is home to several LGBTQ+ neighborhoods, including Soho and Vauxhall, which offer a variety of queer-friendly venues, shops, and restaurants. From Pride in London to other annual events, the city provides a safe and inclusive space for LGBTQ+ individuals to express themselves and connect with others."
  },
  {
    "slug": "barcelona",
    "id": "cc0c20ac-fbae-4a85-a234-66ea0363e87a",
    "old_hash": "0c623ca9fa3aa335a5d1fac6aa6f280e",
    "hook": "Explore LGBTQ+ Barcelona through Gaixample in the Eixample district, with neighborhood guides, queer venues and upcoming events.",
    "description": "Gaixample is the LGBTQ+ area within Barcelona's Eixample district. Barcelona's tourism organization places this cluster around Balmes, Gran Via, Urgell and Aragó, making it a useful area to explore before choosing individual bars, shops or other stops. The neighborhood is a starting point, rather than a boundary around all queer life in the city.\n\nUse the Gaixample guide for orientation and compare venue pages for addresses and operator information. A city break and a visit organized around Pride need different planning: confirm any celebration's actual dates before booking around it. For an ordinary evening, check the specific program and opening details rather than relying on a past event listing.",
    "sources": [
      "https://bid.barcelonaturisme.com/wv3/en/page/393/gaixample.html",
      "https://professional.barcelonaturisme.com/en/travel-trade/why-barcelona/lgtbi"
    ],
    "old_hook": "Vibrant LGBTQ+ hub",
    "old_description": "Barcelona, Spain is a welcoming destination for LGBTQ+ travelers, with a thriving gay scene and a strong reputation for inclusivity and acceptance. The city's Eixample neighborhood, also known as the Gayxample, is a hub for LGBTQ+ bars, clubs, and restaurants, and hosts the annual Pride Barcelona celebration. With its rich cultural heritage, stunning architecture, and beautiful beaches, Barcelona offers a unique and exciting experience for LGBTQ+ visitors from around the world."
  },
  {
    "slug": "madrid",
    "id": "772d642b-33be-4e98-b59a-451cf3a73890",
    "old_hash": "717637c63d02173765d4c62bac22419e",
    "hook": "Explore LGBTQ+ Madrid around Chueca, with neighborhood context, queer venue listings and upcoming events for planning a visit.",
    "description": "Chueca is a starting point for LGBTQ+ Madrid, with nightlife around streets such as Calle de Pelayo. The city's tourism office lists drag and other live entertainment in this area, but a neighborhood's reputation does not tell you which performance is running on a particular date. Compare the district guide with the current event calendar before deciding where to go.\n\nUse individual venue pages for addresses and links to the businesses themselves. Keep a regular night out separate from planning around Madrid's Pride celebrations: event dates, tickets and locations need their own checks. Group nearby stops together, and verify current admission and access arrangements directly with each operator.",
    "sources": [
      "https://www.esmadrid.com/en/nightlife/dlro-live"
    ],
    "old_hook": "Vibrant cultural hub",
    "old_description": "Madrid, Spain is a welcoming destination for LGBTQ+ travelers, known for its thriving gay scene, particularly in the Chueca neighborhood, which hosts the annual Madrid Pride celebration. The city has a long history of embracing diversity and promoting equality, making it an ideal destination for LGBTQ+ individuals to explore and express themselves freely. With its rich cultural heritage, lively nightlife, and inclusive atmosphere, Madrid is a must-visit destination for LGBTQ+ travelers from around the world."
  },
  {
    "slug": "los-angeles",
    "id": "3beb0554-c93b-415a-92cd-4adfa40f5615",
    "old_hash": "93060aaa7db6c483c9f369cb86380800",
    "hook": "Explore LGBTQ+ Los Angeles through Silver Lake and Downtown, with neighborhood guides, queer venue listings and upcoming events.",
    "description": "Los Angeles' LGBTQ+ nightlife is spread across several areas. Silver Lake and Downtown provide different starting points, and Discover Los Angeles also covers venues across the wider region. Compare the location of each listing rather than assuming that everything described as an LA night out is in the same neighborhood.\n\nUse the district guides to group nearby stops, then check each venue's address and current program. Allow for the journey between areas when planning an evening; the map is more useful than a long list of names. A published venue record is not a guarantee of today's opening hours, so confirm details through operator links and check dated events separately.",
    "sources": [
      "https://www.discoverlosangeles.com/things-to-do/where-to-find-nightlife-in-la"
    ],
    "old_hook": "City of Angels",
    "old_description": "Los Angeles is a welcoming destination for LGBTQ+ travelers, offering a thriving queer community and a wide range of inclusive attractions and events. From the iconic gay bars and clubs of West Hollywood to the city's many LGBTQ+-friendly beaches and cultural institutions, there's something for every interest and identity in LA. With its diverse neighborhoods and communities, Los Angeles provides a unique and exciting experience for LGBTQ+ visitors from around the world."
  },
  {
    "slug": "tokyo",
    "id": "8e055c1c-e2a6-4414-afcf-684e37953c3a",
    "old_hash": "5c7927e59d84dbd92544ea813ad68291",
    "hook": "Explore LGBTQ+ Tokyo starting with Shinjuku Ni-chome, with neighborhood context, queer venue listings and upcoming events.",
    "description": "Shinjuku Ni-chome is a starting point for LGBTQ+ nightlife in Tokyo. GO TOKYO, the city's official visitor guide, identifies Nichome as Shinjuku's gay district. Start with the neighborhood guide to place individual venues on the map, rather than treating the whole Shinjuku area as one venue cluster.\n\nFor each stop, check the operator's current information about entry, charges and the intended audience. A listing alone does not establish those details or guarantee that every space admits every visitor. Choose the kind of evening you want, compare the published venue pages, and check the date of any advertised event before adding it to your plans.",
    "sources": [
      "https://www.gotokyo.org/en/see-and-do/drinking-and-dining/index.html"
    ],
    "old_hook": "Vibrant Tokyo",
    "old_description": "Tokyo, Japan is a fascinating destination that offers a unique blend of traditional and modern culture, with a thriving LGBTQ+ community, particularly in the Shinjuku district's Ni-chome neighborhood. While Japan's laws and social norms are still evolving to support LGBTQ+ rights, Tokyo is generally a safe and welcoming city for LGBTQ+ travelers, with many bars, clubs, and events catering to the community. From trendy gay bars to LGBTQ+-friendly festivals and events, Tokyo has something to offer every LGBTQ+ traveler."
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
        'sources',s.sources,'source_urls',s.sources,'verified_at','2026-12-04','previous',c.editorial_hook)),
    updated_at=now()
from seed s
where c.id=s.id and c.slug=s.slug
  and md5(coalesce(c.description,''))=s.old_hash
  and c.editorial_hook is not distinct from s.old_hook
  and c.seo_indexable=true and c.duplicate_of_id is null
  and c.shell_status not in ('ghost','merged');
