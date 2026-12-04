-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-04. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "bangkok",
    "id": "c13bfa9c-34ea-4edb-a06a-8b79019adeb6",
    "old_hash": "8708fb9e8dbdc24e535c9630e18e04a8",
    "hook": "Explore LGBTQ+ Bangkok through Silom, queer nightlife and dated events, with venue details and further destinations across Thailand.",
    "description": "Silom is a starting point for LGBTQ+ Bangkok: the Tourism Authority of Thailand identifies the area as a hub for queer nightlife. Use the district guide to locate individual stops, then compare bars, clubs and other venues by address and the kind of evening they offer. A citywide list does not mean every venue belongs to the same street or has the same audience.\n\nFor a trip built around Pride, check the organizer's current program rather than treating a previous festival listing as a future date. For an ordinary night out, follow the venue's own information about entry and events. The Thai destination links below offer places to research separately when extending a trip.",
    "sources": [
      "https://www.tatnews.org/2026/06/go-thai-be-free-in-thailand-the-rainbow-meets-the-wai/"
    ],
    "old_hook": "Vibrant cityscape",
    "old_description": "Bangkok, Thailand is a welcoming destination for LGBTQ+ travelers, with a thriving nightlife scene and a variety of gay-friendly bars, clubs, and events. The city has a long history of tolerance and acceptance, and many LGBTQ+ individuals and couples feel comfortable expressing themselves openly. From the famous Silom nightlife district to the city's many LGBTQ+-friendly hotels and resorts, Bangkok offers a warm and inclusive atmosphere for queer travelers to explore and enjoy."
  },
  {
    "slug": "amsterdam",
    "id": "32c83098-96dd-4448-9fb4-80c243903ccc",
    "old_hash": "7bc722386b4dfa57d3a9867e54a4816c",
    "hook": "Explore LGBTQ+ Amsterdam through Reguliersdwarsstraat, the Zeedijk and queer history, with district guides, venue listings and dated events.",
    "description": "Amsterdam's LGBTQ+ places form several clusters rather than a single nightlife strip. Reguliersdwarsstraat is a starting point for bars and clubs; the Zeedijk and Warmoesstraat offer other streets to explore. For queer history, the Homomonument beside the Westerkerk gives a different focus from a night out. I amsterdam's neighborhood guide connects these areas without treating them as interchangeable.\n\nStart with the Reguliersdwarsstraat guide, then compare individual venue addresses and programs. A memorial visit, a cafe stop and a club event need different planning. Check dates and admission with the organizer, especially when arranging a trip around Pride. The other Dutch city guides below provide options for continuing beyond Amsterdam.",
    "sources": [
      "https://www.iamsterdam.com/en/whats-on/lgbtqi-areas-of-amsterdam",
      "https://www.iamsterdam.com/en/see-and-do/nature-and-active/lgbtqi-history-walking-route"
    ],
    "old_hook": null,
    "old_description": "Amsterdam is a welcoming destination for LGBTQ+ travelers, with a long history of tolerance and acceptance. The city is home to a thriving gay scene, with numerous bars, clubs, and events, including the famous Amsterdam Pride canal parade. From its gay-friendly accommodations to its inclusive attitude, Amsterdam is an ideal destination for LGBTQ+ travelers looking to explore a city that values diversity and equality."
  },
  {
    "slug": "brussels",
    "id": "0a2afd47-93f2-424c-b616-63d2567900cf",
    "old_hash": "6f31438dc93c77bfdccd83051670b58f",
    "hook": "Explore LGBTQ+ Brussels through Saint-Jacques, community spaces and queer culture, with district context, published venues and upcoming events.",
    "description": "The Saint-Jacques neighborhood, also known as the Rainbow Village, is a starting point for LGBTQ+ Brussels near the historic center. Queer life here includes community and cultural spaces as well as nightlife: visit.brussels highlights RainbowHouse's associations and Grands Carmes' socio-cultural activities. Choosing between a bar, a community gathering and a performance gives a more useful plan than treating every listing as a club.\n\nUse the Saint James' Quarter guide for orientation, then open individual venue pages for addresses and operator links. Check whether a particular activity is public, ticketed or requires advance contact. Consult dated listings for Pride and other events rather than assuming the same program runs throughout the year.",
    "sources": [
      "https://www.visit.brussels/en/visitors/what-to-do/lgbtqia",
      "https://www.visit.brussels/en/visitors/plan-your-trip/Historical-centre-attractions-cult-caf%C3%A9s-rainbow-colours"
    ],
    "old_hook": null,
    "old_description": "Brussels, the capital of Belgium, is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a range of inclusive bars, clubs, and events. The city hosts several popular LGBTQ+ festivals and events throughout the year, including the Brussels Pride parade, which attracts visitors from across Europe. With its tolerant and open-minded atmosphere, Brussels is an excellent choice for LGBTQ+ travelers looking to explore a new city and connect with like-minded individuals."
  },
  {
    "slug": "sydney",
    "id": "0f576f41-77f0-41c8-adae-096ff8af1c73",
    "old_hash": "9d9153d3fbe329e87f36bb49dbfe03f2",
    "hook": "Explore LGBTQ+ Sydney through Darlinghurst, Oxford Street and Newtown, with queer culture, neighborhood guides, venue details and dated events.",
    "description": "Oxford Street in Darlinghurst and King Street in Newtown offer different starting points for LGBTQ+ Sydney. The official visitor guide places Oxford Street's queer businesses alongside cultural stops such as Qtopia, while Newtown adds an Inner West perspective. Use the neighborhood pages to distinguish these areas before combining stops into an itinerary.\n\nA museum visit, an evening in Darlinghurst and a Newtown performance are different kinds of plans. Compare addresses and the specific program on each venue page, then confirm details with its operator. If Mardi Gras is the reason for your visit, check the announced festival dates and ticket arrangements separately from the year-round directory. Past listings do not establish next year's schedule.",
    "sources": [
      "https://www.sydney.com/articles/your-lgbtqia-sydney-guide"
    ],
    "old_hook": "Vibrant Harbour City",
    "old_description": "Sydney is a welcoming destination for LGBTQ+ travelers, with a thriving queer scene and a strong history of supporting LGBTQ+ rights. The city is home to the famous Sydney Mardi Gras, one of the largest and most iconic Pride celebrations in the world, and offers a wide range of LGBTQ+-friendly bars, clubs, and events throughout the year. From the gay-friendly beaches to the inclusive nightlife, Sydney is a city that proudly celebrates diversity and provides a warm and welcoming environment for LGBTQ+ visitors."
  },
  {
    "slug": "rio-de-janeiro",
    "id": "31607e52-12a9-4374-ab29-4f72a2735234",
    "old_hash": "5d8ef9cff6c2aafbd0e651533da2e143",
    "hook": "Explore LGBTQ+ Rio de Janeiro around Ipanema, Posto 8 and Rua Farme de Amoedo, with neighborhood context, venue listings and dated events.",
    "description": "Ipanema provides one starting point for LGBTQ+ Rio de Janeiro. Riotur identifies the beach around Posto 8 as Farme Gay and describes Rua Farme de Amoedo as a gathering point after the beach. The beach location and the street are related stops, but neither describes the whole city's queer nightlife. Use the Farme de Amoedo guide to orient yourself before choosing individual venues.\n\nBuild a beach afternoon and an evening event as separate parts of a visit. Check a venue's actual address and current program rather than assuming a beach meeting point is also a nightclub. Use dated event pages for a particular performance or celebration, and confirm practical details through the organizer's own channels.",
    "sources": [
      "https://riotur.rio/que_fazer/posto-8/"
    ],
    "old_hook": "Vibrant city, rich history",
    "old_description": "Rio de Janeiro is a welcoming destination for LGBTQ+ travelers, with a thriving gay scene and a strong tradition of celebrating diversity. The city hosts several popular LGBTQ+ events throughout the year, including Rio Pride, and features a number of gay-friendly bars, clubs, and beaches, such as Copacabana and Ipanema. With its stunning natural beauty, rich cultural heritage, and open-minded atmosphere, Rio de Janeiro is an ideal destination for LGBTQ+ travelers looking to experience the best of Brazil."
  },
  {
    "slug": "mexico-city",
    "id": "6bba8a1e-1899-408f-a892-b723398b9979",
    "old_hash": "30fa8162b5d7a46401d371707834429c",
    "hook": "Explore LGBTQ+ Mexico City through Zona Rosa, Roma and queer nightlife beyond one intersection, with district guides, venues and dated events.",
    "description": "Zona Rosa in Colonia Juárez is a starting point for LGBTQ+ Mexico City. The city's visitor guide identifies Amberes and Estrasburgo as a concentration of nightlife, while stressing that the scene extends beyond that junction. Roma Norte, Condesa and the República de Cuba corridor offer other areas to research, rather than one continuous venue cluster.\n\nCompare the Zona Rosa and Colonia Roma guides, then check individual addresses before grouping stops together. Businesses can change names, so match a current operator page to the place you intend to visit instead of relying on an old event poster. Use the upcoming calendar for a particular night and confirm admission or reservations directly with the organizer.",
    "sources": [
      "https://www.mexicocity.cdmx.gob.mx/venues/zona-rosa-lgbt/?lang=en"
    ],
    "old_hook": "Vibrant cultural hub",
    "old_description": "Mexico City is a welcoming destination for LGBTQ+ travelers, with a thriving queer scene and a strong sense of community. The city is home to a variety of LGBTQ+-friendly neighborhoods, bars, and clubs, particularly in the Condesa and Roma areas, where visitors can feel comfortable and express themselves freely. Mexico City also hosts several annual LGBTQ+ events and festivals, making it an exciting and inclusive destination to explore."
  },
  {
    "slug": "zuerich",
    "id": "35d1d772-8ce7-4c05-92a5-95ea7053b4bf",
    "old_hash": "a4261c5fc4a5e8092d9b55dde58654af",
    "hook": "Explore LGBTQ+ Zürich through queer bars, party calendars and community spaces, with published venues and further Swiss destinations.",
    "description": "Zurich's LGBTQ+ visitor resources include bars and cafes, party series and community spaces. The Regenbogenhaus, between the Main Station and Langstrasse, offers a different focus from a club night: Zurich Tourism describes it as a meeting place, cultural venue and contact point for the queer community. Start by choosing the kind of visit you want, rather than treating every entry as nightlife.\n\nCompare venue pages for addresses and operator information, then use the event calendar for a specific performance or gathering. Community activities may have their own audience or registration arrangements, so check the actual program. The other Swiss city guides below provide separate destinations to research when extending your visit.",
    "sources": [
      "https://www.zuerich.com/en/inform-plan/useful-information-and-services/lgbtq-zurich",
      "https://www.zuerich.com/en/visit/bars-lounges/regenbogenhaus-zurich"
    ],
    "old_hook": null,
    "old_description": "Zürich, Switzerland is a welcoming and inclusive destination for LGBTQ+ travelers, with a thriving queer community and a range of gay-friendly bars, clubs, and events. The city hosts several annual Pride events, including the Zürich Pride Festival, and has a number of organizations and resources dedicated to supporting the local LGBTQ+ community. Overall, Zürich offers a safe and vibrant environment for LGBTQ+ travelers to explore and express themselves."
  },
  {
    "slug": "buenos-aires",
    "id": "43a4c403-3b16-4356-856a-9f9c0d3eaced",
    "old_hash": "2cb916aade21e6d3f69861311fb99d69",
    "hook": "Explore LGBTQ+ Buenos Aires through neighborhood guides, queer culture and tango, with published venue details and dated events.",
    "description": "Buenos Aires' queer culture extends beyond nightclubs. The city's tourism guide identifies Casa Brandon in Villa Crespo as an LGBT cultural center, alongside the area's alternative theater scene. Palermo, Recoleta and Barrio Norte provide other neighborhood contexts for the places in this directory; compare locations before treating them as one evening's walking route.\n\nUse the district guides and individual venue pages to choose between culture, a bar or a particular performance. For tango, check whether the organizer describes a queer event and how lessons or dance roles work; a general milonga listing does not answer those questions. Confirm the current program directly, then use dated event pages when building a visit around a specific gathering.",
    "sources": [
      "https://turismo.buenosaires.gob.ar/en/article/and-coming-neighbourhoods-villa-crespo",
      "https://turismo.buenosaires.gob.ar/es/tango/milongas"
    ],
    "old_hook": "Vibrant multicultural city",
    "old_description": "Buenos Aires, Argentina is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a wide range of gay-friendly bars, clubs, and events. The city has a long history of LGBTQ+ activism and hosts several popular pride events throughout the year, including the Marcha del Orgullo LGBTI, one of the largest pride parades in South America. As one of the most LGBTQ+-friendly cities in Latin America, Buenos Aires offers a unique blend of rich culture, stunning architecture, and lively nightlife that is sure to make every traveler feel at home."
  },
  {
    "slug": "s-o-paulo",
    "id": "01111a29-40ee-4497-82e5-a1be74bf93ba",
    "old_hash": "821426255eead70fefcb7a17a4b2f64c",
    "hook": "Explore LGBTQ+ São Paulo around Frei Caneca and Baixo Augusta, with neighborhood context, published venue details and upcoming events.",
    "description": "Frei Caneca and Baixo Augusta provide a starting point for exploring São Paulo's nightlife and cultural geography. The city's self-guided tourism map connects this area with Bela Vista, Higienópolis, Avenida Paulista and the historic center. Use those landmarks for orientation rather than assuming that every São Paulo venue is close to the same nightlife street.\n\nOpen the Rua Frei Caneca guide, then compare individual venue addresses and current programs. A cultural stop near Praça Roosevelt and a late-night event need different planning, even when they sit in the same broad area. If visiting for Pride, confirm the announced event details separately from the year-round directory. Check opening and admission information with the operator before setting out.",
    "sources": [
      "https://cidadedesaopaulo.com/wp-content/uploads/2025/01/ROTEIRO-4-BAIXO-AUGUSTA.pdf"
    ],
    "old_hook": "Vibrant metropolis",
    "old_description": "São Paulo, Brazil is a welcoming destination for LGBTQ+ travelers, boasting a thriving queer scene with numerous bars, clubs, and events. The city is home to the largest Pride parade in the world, attracting millions of attendees each year, and offers a range of LGBTQ+-friendly accommodations, restaurants, and cultural attractions. With its diverse and inclusive atmosphere, São Paulo is an exciting and accepting destination for LGBTQ+ travelers to explore."
  },
  {
    "slug": "rome",
    "id": "4086a29d-3bf8-42ff-8f00-f5873f021ded",
    "old_hash": "1d9c640ae27968aacf2937e8c8099809",
    "hook": "Explore LGBTQ+ Rome around Gay Street and San Giovanni, with neighborhood context, published venue details, queer culture and dated events.",
    "description": "Via di San Giovanni in Laterano near the Colosseum offers one starting point for LGBTQ+ Rome. The city tourism directory lists Coming Out at number 8, and the venue describes its role in Rome's LGBTQ community. Distinguish this street from the wider San Giovanni area when comparing the neighborhood guides; similar names do not make every listing part of the same cluster.\n\nCombine historical sightseeing and a particular night out deliberately. Check the address and current program on each venue's own site instead of assuming that a daytime stop offers the same experience after dark. The upcoming calendar can help with performances or gatherings, while admission and access arrangements need confirmation with the organizer.",
    "sources": [
      "https://www.turismoroma.it/en/hospitality/coming-out",
      "https://www.comingout.it/"
    ],
    "old_hook": "Explore Rome's inclusive vibe",
    "old_description": "Rome, Italy is a historic destination that welcomes LGBTQ+ travelers with its rich culture, stunning architecture, and lively atmosphere. While Italy has made significant progress in recent years, LGBTQ+ rights and acceptance can vary across the country, but Rome is generally considered a safe and inclusive city for queer visitors. With its many gay-friendly bars, clubs, and events, particularly in the Monti and Testaccio neighborhoods, Rome offers a unique and exciting experience for LGBTQ+ travelers."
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
