-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-04. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "auckland",
    "id": "a149a457-5767-4b4c-bc47-d22b312ae208",
    "old_hash": "39371290535ab9dd5f4d5089a389c6dc",
    "hook": "Explore LGBTQ+ Auckland around Karangahape Road, with arts and nightlife context, published venue details and dated events across the city.",
    "description": "Karangahape Road, often called K' Road, offers a starting point for LGBTQ+ Auckland. Auckland's convention bureau describes a mix of cabaret restaurants, karaoke, gay clubs and live music alongside independent shops and cafés. The area can support both a daytime visit and an evening out, but a street's reputation does not establish the program or audience of every business on it.\n\nCompare individual venue addresses before combining stops across Auckland. Choose a particular performance or club night using the operator's current information, and distinguish a booked cabaret meal from an informal bar visit. For Pride or another scheduled gathering, use announced event dates separately from this year-round directory. The New Zealand guide helps connect Auckland with other destinations.",
    "sources": [
      "https://www.aucklandconventionbureau.com/visit/destinations/auckland-central/karangahape-road"
    ],
    "old_hook": null,
    "old_description": "Auckland, New Zealand is a welcoming city for LGBTQ+ travelers, with a thriving queer community and a range of inclusive bars, clubs, and events. The city hosts several popular LGBTQ+ festivals and events throughout the year, including the Auckland Pride Festival, which celebrates diversity and promotes visibility and acceptance. With its strong reputation for tolerance and acceptance, Auckland is an excellent destination for LGBTQ+ travelers looking to explore a beautiful and inclusive city."
  },
  {
    "slug": "dallas",
    "id": "4f872013-ec65-4e8b-8773-390899410027",
    "old_hash": "2adf5b5717e23e5f9301d20ddfad55d7",
    "hook": "Explore LGBTQ+ Dallas around Oak Lawn and Cedar Springs, with neighborhood guides, published venue details, drag and live-music programs.",
    "description": "Oak Lawn gives LGBTQ+ Dallas a clear point of orientation. Visit Dallas identifies Cedar Springs as a concentration of bars and clubs, with different options for country dancing, live music and drag performances. A night centered on a particular show is different from a casual visit to the neighborhood, even when the venues sit close together.\n\nOpen the Oak Lawn guide to compare local places, then check each venue's address and current program. Plan other Dallas stops separately rather than assuming that every listing belongs to the Cedar Springs strip. For a ticketed performance, confirm seating and entry arrangements with the operator. Dated event pages help with a particular visit; the year-round directory and United States guide provide wider trip context.",
    "sources": [
      "https://www.visitdallas.com/neighborhoods/oak-lawn/"
    ],
    "old_hook": null,
    "old_description": "Dallas is a welcoming city for LGBTQ+ travelers, offering a thriving gay scene in the Oak Lawn neighborhood, which is home to many bars, clubs, and restaurants. The city hosts several LGBTQ+ events throughout the year, including the Dallas Pride parade and festival, making it a great destination for those looking to connect with the local community. With its rich cultural attractions and diverse nightlife, Dallas is an exciting and inclusive destination for LGBTQ+ travelers to explore."
  },
  {
    "slug": "washington-d-c",
    "id": "9f2a78c4-a3f5-4cb3-ba05-053052c98643",
    "old_hash": "25e213f3166e6c6f1b538802f860d80f",
    "hook": "Explore LGBTQ+ Washington, DC through Dupont Circle, Logan Circle and U Street, with neighborhood guides, queer culture and dated events.",
    "description": "Washington, DC's LGBTQ+ geography extends beyond a single neighborhood. Destination DC highlights Dupont Circle and nearby 17th Street NW, while Logan Circle offers another setting for bars and cultural stops. U Street and Adams Morgan provide additional nightlife contexts. Compare these areas deliberately rather than treating every Washington listing as part of the same evening's walking route.\n\nStart with the Dupont Circle, Logan Circle or U Street guide, then open individual venues for their precise locations and current programs. A bookstore visit, a theater performance and a club night need different plans. For Capital Pride or another gathering, confirm the organizer's announced schedule separately from the directory. Museum and neighborhood stops can complement an evening without depending on a particular event date.",
    "sources": [
      "https://washington.org/visit-dc/lgbtq-things-to-do"
    ],
    "old_hook": "Capital of the US",
    "old_description": "Washington, D.C. is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a rich history of LGBTQ+ activism. The city is home to a variety of LGBTQ+-friendly neighborhoods, bars, and restaurants, including the iconic Dupont Circle and Logan Circle areas. From the annual Capital Pride parade to numerous LGBTQ+-owned businesses, D.C. offers a warm and inclusive atmosphere for visitors of all orientations and identities."
  },
  {
    "slug": "sitges",
    "id": "bdbeb5bc-d2de-462a-a906-aed8e3b9f968",
    "old_hash": "f94253354ea278862ad179054fce8cd7",
    "hook": "Explore LGBTQ+ Sitges through central nightlife streets and seaside culture, with published venue details and dated events for planning a visit.",
    "description": "Sitges combines a compact town center with a seafront setting, giving a visit different rhythms by day and after dark. The official tourism guide describes LGBTQ+ nightlife around central streets and squares, including Joan Tarrida and Plaça Indústria. Use those names for orientation while checking each individual address; a place advertised under Sitges need not sit in the same central cluster.\n\nChoose between a bar, a drag performance and a meal with entertainment through the operator's current program. Keep beach time and a ticketed evening as separate planning decisions. For Pride, carnival or another scheduled gathering, confirm the announced dates and access arrangements directly. The Spain guide and other destination links help connect a Sitges stay with a wider trip.",
    "sources": [
      "https://www.sitgesanytime.com/en/lgbtq/where-to-go/"
    ],
    "old_hook": null,
    "old_description": "Sitges, Spain is a welcoming coastal town that has long been a popular destination for LGBTQ+ travelers, offering a wide range of queer-friendly bars, clubs, and beaches. The town proudly hosts several LGBTQ+ events throughout the year, including its famous Pride celebration, making it an ideal spot for those looking for a fun and inclusive vacation. With its beautiful Mediterranean scenery and lively nightlife, Sitges is a must-visit destination for any LGBTQ+ traveler looking to soak up the sun and enjoy a warm Spanish welcome."
  },
  {
    "slug": "lisbon",
    "id": "d6e369de-36ea-4d1e-b276-c6b5a5f3889c",
    "old_hash": "8412689ef7751fd69dedaacca2a0c495",
    "hook": "Explore LGBTQ+ Lisbon through Bairro Alto, Príncipe Real and queer cinema, with published venue details, cultural context and dated events.",
    "description": "Bairro Alto and Príncipe Real provide useful points of orientation for a Lisbon visit. Visit Lisboa describes Bairro Alto's nightlife, while the municipal museum's published walking routes document LGBTQI+ history through Príncipe Real, Bairro Alto and nearby streets. Queer Lisboa offers a different cultural starting point through its film programming rather than a night built around bars.\n\nCompare individual venue locations before connecting the city's hills and neighborhoods in one itinerary. A daytime cultural stop, a screening and a late-night event need different timing and admission arrangements. Consult current organizer announcements for festival programs; an archived walking route or past film edition is not a current booking schedule. Use the Portugal guide when extending the trip to other destinations.",
    "sources": [
      "https://www.visitlisboa.com/en/places/bairro-alto",
      "https://queerlisboa.pt/",
      "https://cms.museudelisboa.pt/wp-content/uploads/AF_ADV_ML_Folheto_Percursos_2025_WEB.pdf"
    ],
    "old_hook": null,
    "old_description": "Lisbon, Portugal is a welcoming destination for LGBTQ+ travelers, with a thriving gay scene and a strong tradition of acceptance and inclusivity. The city's Bairro Alto neighborhood is particularly popular, offering a variety of gay bars, clubs, and restaurants, as well as the annual Lisbon Pride parade. With its rich history, stunning architecture, and open-minded atmosphere, Lisbon is an ideal destination for LGBTQ+ travelers looking to explore a new city and feel at home."
  },
  {
    "slug": "prague",
    "id": "7a236f72-9fd6-4e12-9785-352e4a8c87aa",
    "old_hash": "0d22e157b6658ebf7c121f805fe97513",
    "hook": "Explore LGBTQ+ Prague around Vinohrady, with queer cinema and cultural context, published venue details and dated events across the city.",
    "description": "Vinohrady offers one starting point for LGBTQ+ Prague. Prague City Tourism places Saints Bar on Polská in this neighborhood and identifies nearby nightlife options, while its queer city guide also covers cafés, clubs and cultural programming. This gives a broader picture than assuming that the historic center contains every place relevant to a queer visit.\n\nCompare venue addresses before combining Vinohrady with other Prague stops. Choose a particular performance or club night through the operator's current program, and check whether a cultural event uses a different location from its organizer's regular address. Queer film screenings offer another reason to explore the city; use announced dates rather than an old festival schedule. The Czechia guide provides context for a longer itinerary.",
    "sources": [
      "https://prague.eu/en/objevujte/saints-bar/",
      "https://prague.eu/en/q-prague/"
    ],
    "old_hook": null,
    "old_description": "Prague, the capital of the Czech Republic, is a welcoming destination for LGBTQ+ travelers, with a growing queer scene and a variety of gay-friendly bars, clubs, and events. The city hosts several annual Pride celebrations and has a number of organizations and resources dedicated to supporting the local LGBTQ+ community. Overall, Prague offers a unique blend of rich history, cultural attractions, and modern entertainment, making it an exciting and inclusive destination for LGBTQ+ visitors."
  },
  {
    "slug": "vienna",
    "id": "18463095-3eef-4e81-b367-1ce244a39c19",
    "old_hash": "07cd0e8620b6382dbc4eba4ed62e82ee",
    "hook": "Explore LGBTQ+ Vienna around the Naschmarkt, with café culture, queer performances, published venue details and dated events for planning.",
    "description": "Vienna's LGBTQ+ visitor guide connects café culture with an evening scene around the Naschmarkt and beyond. Vienna Tourist Board highlights Café Savoy by the market and describes places such as Marea Alta through their queer music and performance programs. A traditional coffeehouse stop and a late-night performance offer different ways to experience the city.\n\nCompare individual venue addresses instead of assuming that every Vienna listing belongs to the same cluster. Choose between a café, a bar and a particular club night using current operator information, including any admission arrangements. For Pride or a scheduled cultural event, confirm the announced dates separately from the year-round directory. The Austria guide and other destination links help plan additional stops without relying on a single nightlife area.",
    "sources": [
      "https://www.wien.info/en/see-do/lgbt/cafes-restaurants-bars-342270"
    ],
    "old_hook": null,
    "old_description": "Vienna, Austria is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a variety of gay-friendly bars, clubs, and events. The city hosts an annual Pride parade and festival, known as Vienna Pride, which celebrates diversity and promotes equality. From trendy neighborhoods like Neubau to historic landmarks like the Schönbrunn Palace, Vienna offers a unique blend of culture, history, and nightlife that is inclusive and enjoyable for all visitors."
  },
  {
    "slug": "kolkata",
    "id": "917381e2-5d08-4857-9f27-52e5dae2f881",
    "old_hash": "17041ee189d9f0d52d1557d754266f69",
    "hook": "Explore LGBTQ+ Kolkata through queer film culture and public community programs, with published venue details and dated events for planning.",
    "description": "Kolkata's queer cultural history includes filmmaking and community organizing alongside nightlife. Goethe-Institut's archived 2024 Dialogues programme documents collaboration with Sappho for Equality and Pratyay Gender Collective on an LGBTQIA+ film festival. That archive offers cultural context, while a visit today needs current announcements from organizers rather than the assumption that an old screening program still applies.\n\nChoose specific public events and compare the venue addresses given for each program. An organization's office and a public performance space serve different purposes; confirm visiting arrangements directly instead of treating community services as drop-in attractions. Individual listings and dated events can help organize a visit, and the India guide provides wider country context. Check current admission information before planning around a particular gathering.",
    "sources": [
      "https://www.goethe.de/resources/files/pdf339/dialogues-2024-schedule-3.pdf"
    ],
    "old_hook": "India's cultural capital",
    "old_description": "Kolkata, a city in eastern India, offers a unique blend of cultural heritage and modern charm, with a growing LGBTQ+ community and increasing visibility of queer events and activism. While India's laws and social attitudes towards LGBTQ+ individuals can be complex, Kolkata has a reputation for being relatively more open and accepting, with various organizations and initiatives working to promote inclusivity and support. LGBTQ+ travelers can explore the city's rich history, stunning architecture, and lively festivals, while also connecting with local queer communities and allies."
  },
  {
    "slug": "lima",
    "id": "74a87f06-9f1f-42b6-b10a-39afb2efdb78",
    "old_hash": "c1e335d6ce047da5506a3ce8e62e3fc5",
    "hook": "Explore LGBTQ+ Lima with Barranco and Miraflores context, published venue details, city culture and dated events for planning a visit.",
    "description": "Barranco offers one way into Lima's cultural geography, with historic houses, galleries and the area around the Puente de los Suspiros. Peru's tourism board also describes the coastal promenade toward Miraflores. These are city sightseeing contexts rather than evidence that every nearby bar or cultural venue runs an LGBTQ+ program.\n\nCompare individual addresses across Lima before connecting a daytime museum visit with a particular evening out. Use the operator's current announcements to choose a performance, club night or gathering, and confirm admission arrangements directly. A venue listing and a dated event answer different questions about what will be happening during your stay. The Peru guide and other destination links can help extend the trip while keeping each stop's location clear.",
    "sources": [
      "https://www.peru.travel/es/inspirate/que-puedes-hacer-en-barranco-el-distrito-mas-artistico-y-bohemio-de-lima"
    ],
    "old_hook": "Vibrant culture, cautious affection",
    "old_description": "Lima, Peru is a culturally rich destination that offers a unique blend of traditional and modern experiences for LGBTQ+ travelers. While Peru has made progress in recent years, including recognizing same-sex unions, LGBTQ+ individuals may still face some challenges and should exercise caution when expressing affection in public. Overall, Lima's thriving arts and culture scene, delicious cuisine, and welcoming communities make it an exciting and rewarding destination for LGBTQ+ travelers to explore."
  },
  {
    "slug": "fort-lauderdale",
    "id": "18b126e3-fc91-4b3d-8c05-4016c740bbde",
    "old_hash": "e7222d0fc855cec6a2103e1083a6a869",
    "hook": "Explore LGBTQ+ Fort Lauderdale and nearby Wilton Manors, with beach and cultural context, published venue details and dated events.",
    "description": "A Greater Fort Lauderdale visit can combine beach time, LGBTQ+ history and an evening in nearby Wilton Manors. Visit Lauderdale highlights Sebastian Beach, the Stonewall National Museum and Archives, and businesses around Wilton Drive. Wilton Manors is a separate city within the wider destination, so compare actual addresses instead of treating every listing as part of one beachfront neighborhood.\n\nChoose the focus of each day before planning transport between cultural stops, the coast and nightlife. Individual venue pages help distinguish a museum visit, a meal and a particular performance. For Pride or another gathering, confirm the organizer's announced dates and admission arrangements separately from the year-round directory. The United States guide provides a route into other destinations on a longer trip.",
    "sources": [
      "https://www.visitlauderdale.com/lgbtq/"
    ],
    "old_hook": null,
    "old_description": "Fort Lauderdale is a coastal city located in the U.S. state of Florida, 30 miles (48 km) north of Miami along the Atlantic Ocean. It is the seat of government of and most populous city in Broward County with a population of 182,760 at the 2020 census, making it the tenth-most populous city in Florida. After Miami and Hialeah, Fort Lauderdale is the third-most populous city in the Miami Metro Area, which had a population of 6,166,488 in 2019."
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
