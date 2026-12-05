-- Editorial English introductions, checked against primary tourism/history
-- sources on 2026-12-05. Exact IDs, slugs and prior text hashes guard namesakes
-- and concurrent edits. Retain earlier copy/provenance and existing translations.
set local lock_timeout = '1s';
set local statement_timeout = '10s';

with seed as (
  select * from jsonb_to_recordset($guides$[
  {
    "slug": "houston",
    "id": "3be8f5e2-f81b-40ed-95f0-9b9ef086680f",
    "old_hash": "b5f36e5bb52755da123f44b6421b1691",
    "hook": "Explore LGBTQ+ Houston through Montrose, local arts and neighborhood guides, with published venue details, tourism sources and dated events.",
    "description": "Montrose gives LGBTQ+ Houston a useful starting point through neighborhood shops, arts spaces and nightlife. Houston's tourism board connects the area with vintage shopping, galleries and live entertainment, offering ways to build a visit beyond a single bar. The Montrose and Hyde Park guides help compare published places locally, while the Uptown guide covers another part of Houston.\n\nCheck each address before linking these areas into an itinerary. A cultural stop, a community gathering and a late-night performance may require different transport and admission arrangements. Business names can change at a familiar address, so compare current operator information with older travel guides. Choose a particular show or festival through its announced program. The United States guide provides wider context when extending a Houston stay.",
    "sources": [
      "https://www.visithoustontexas.com/about-houston/neighborhoods/montrose/things-to-do/"
    ],
    "old_hook": "Diverse Bayou City",
    "old_description": "Houston is a diverse city that proudly welcomes LGBTQ+ travelers, offering a thriving queer scene with numerous bars, clubs, and events. The city is home to the Montrose neighborhood, a historically LGBTQ+ enclave with a rich cultural heritage, and hosts the annual Houston Pride parade and festival, one of the largest in the southern United States. With its inclusive atmosphere and wide range of attractions, Houston is an exciting destination for LGBTQ+ visitors to explore and express themselves."
  },
  {
    "slug": "valencia",
    "id": "ca628485-f5a4-419d-a0e7-af730483e078",
    "old_hash": "637ae933ff79b390f2b0a2ebaee04320",
    "hook": "Explore LGBTQ+ Valencia through Ruzafa arts and queer film history, with published venue details, cultural sources and dated events.",
    "description": "Ruzafa offers an arts-focused starting point for LGBTQ+ Valencia. Visit Valencia describes galleries, bookshop cafés and the neighborhood market in this part of the Eixample, alongside a cultural scene distinct from the old town's Barrio del Carmen. Queer cinema adds another perspective: Lambda's archive documents Mostra La Ploma as a festival dedicated to sexual, gender and family diversity.\n\nCompare individual venue addresses before combining a Ruzafa afternoon with a performance elsewhere in Valencia. A festival archive records a past edition; it does not establish a current screening schedule or location. Use organizer announcements for film programs, subtitles and admission arrangements, and current operator information for nightlife. The Spain guide helps connect Valencia with other destinations without treating separate cities as neighboring nightlife areas.",
    "sources": [
      "https://blog.visitvalencia.com/acercate-a-ruzafa-seguro-te-atrapa?hs_amp=true",
      "https://lambdavalencia.org/wp-content/uploads/bases-mostra-ploma-eng.pdf"
    ],
    "old_hook": null,
    "old_description": "Valencia, Spain is a welcoming destination for LGBTQ+ travelers, with a thriving gay scene and a strong sense of community. The city hosts various LGBTQ+ events throughout the year, including the Valencia Pride celebration, and features several gay-friendly bars, clubs, and beaches. Valencia's inclusive and accepting atmosphere makes it an ideal destination for LGBTQ+ travelers looking to explore a beautiful and culturally rich city."
  },
  {
    "slug": "miami",
    "id": "d1a53b3f-9cba-4f12-b60b-fea7349b6cb4",
    "old_hash": "dc3d66f37d51ae7850b07088cef25f07",
    "hook": "Explore LGBTQ+ Miami through Wynwood arts and neighborhood culture, with published venue details, local tourism sources and dated events.",
    "description": "Wynwood's galleries and street art offer a cultural starting point for LGBTQ+ Miami. Greater Miami's tourism guide connects the neighborhood with drag programming and describes a wider queer landscape that also includes Little Havana's Gay8 festival. Miami Beach features prominently in regional LGBTQ+ travel advice, but it is a separate municipality rather than another name for Miami.\n\nOpen the Wynwood guide to compare published local places, then check individual addresses before connecting mainland stops with the beach. An arts visit, a drag performance and a festival gathering need different timing and admission arrangements. Use the location attached to each announced event, especially when regional listings span several municipalities. Current operator programs and organizer dates provide the details needed for a specific stay.",
    "sources": [
      "https://www.miamiandbeaches.com/travel-interests/lgbtq-miami"
    ],
    "old_hook": null,
    "old_description": "Miami is a welcoming destination for LGBTQ+ travelers, offering a thriving gay scene in South Beach and a variety of queer-friendly events and festivals throughout the year. The city is home to the famous Wynwood and Design District neighborhoods, which showcase a mix of art, culture, and nightlife that appeals to diverse interests. With its inclusive atmosphere and beautiful beaches, Miami is an ideal spot for LGBTQ+ travelers to relax, explore, and express themselves."
  },
  {
    "slug": "mykonos-greece",
    "id": "908eb237-075d-4096-aa30-34f881770e67",
    "old_hash": "753297d8e9192c4010a8f382f9e64db8",
    "hook": "Explore LGBTQ+ Mykonos through island culture and Little Venice context, with published venue details, tourism sources and seasonal programs.",
    "description": "Mykonos combines an island setting with the townscape around Little Venice and the Church of Panagia Paraportiani. Greece's tourism board highlights these landmarks alongside the island's summer nightlife and traditional festivals, giving an LGBTQ+ itinerary several possible starting points. A town visit, a coastal afternoon and an evening performance each involve a different part of the destination.\n\nCompare the address of each published place before connecting stops across Mykonos. An island-wide listing may be outside the town, and a summer program does not establish the same opening pattern in another season. Check current operators for opening dates, tickets and entry arrangements. For a festival or a particular performance, use the organizer's announced location and program. The Greece guide helps place Mykonos within a wider trip.",
    "sources": [
      "https://www.visitgreece.gr/en/experiences/leisure/nightlife/mykonos-nightlife"
    ],
    "old_hook": null,
    "old_description": "Mykonos in Mykonos, Greece"
  },
  {
    "slug": "brighton",
    "id": "0c6a2c25-ac66-4015-a7a8-ddcc2e5e8a58",
    "old_hash": "1725270dd7a4709654a0b95df1ed9f9b",
    "hook": "Explore LGBTQ+ Brighton through Kemptown, queer culture and seafront context, with published venue details, tourism sources and dated events.",
    "description": "Kemptown provides a point of orientation for LGBTQ+ Brighton through the area around St James's Street and St George's Road. Visit Brighton connects the neighborhood with independent places to eat and drink, while its LGBTQIA+ guide highlights queer history walks and cultural programming, including Ironworks Studios. The seafront offers a different setting from a performance space or a neighborhood pub.\n\nCompare individual venue addresses before combining a coastal visit with an evening show. A history tour, cabaret performance and community event can have different booking and access arrangements. Choose a particular program through the operator's current announcements rather than assuming a recurring night runs on every visit. For Pride and other festivals, check the organizer's dates separately from the year-round directory.",
    "sources": [
      "https://www.visitbrighton.com/plan-your-visit/about-the-area/lgbtqia",
      "https://www.visitbrighton.com/food-and-drink/areas-to-explore/kemptown"
    ],
    "old_hook": null,
    "old_description": "Brighton is a seaside resort in the unitary authority area of Brighton and Hove, in East Sussex, England, 47 miles (76 km) south of London. Archaeological evidence of settlement in the area dates back to the Bronze Age, Roman and Anglo-Saxon periods. The ancient settlement of \"Brighthelmstone\" was documented in the Domesday Book (1086). The town's importance grew in the Middle Ages as the Old Town developed, but it languished in the early modern period, affected by foreign attacks, storms, a suffering economy and a declining population. Brighton began to attract more visitors following improved road transport to London and becoming a boarding point for boats travelling to France. The town also developed in popularity as a health resort for sea bathing as a purported cure for illnesses."
  },
  {
    "slug": "las-vegas-united-states",
    "id": "42d286d0-b432-402e-986a-37e9f29330bc",
    "old_hash": "549c938096c36a9bd2b233fb35df579b",
    "hook": "Explore LGBTQ+ Las Vegas through drag, entertainment and neighborhood context, with published venue details, tourism sources and dated events.",
    "description": "LGBTQ+ Las Vegas offers several distinct entertainment settings. The city's tourism guide describes the Strip, Downtown and the Paradise Road area known as the Fruit Loop, alongside drag performances and community gatherings. These areas provide different starting points for a visit; a hotel production, a neighborhood bar and a festival program do not share one location or admission format.\n\nCompare individual addresses before arranging transport between the Strip and other parts of the destination. Choose a specific performance through the operator's current program, including any ticket, seating or entry requirements. For Pride, the Sin City Classic or another scheduled gathering, check organizer announcements for the actual host venues and dates. The United States guide helps connect Las Vegas with other destinations on a longer trip.",
    "sources": [
      "https://www.visitlasvegas.com/experience/post/your-vegas-lgbtq-getaway-guide/"
    ],
    "old_hook": null,
    "old_description": "Las Vegas, colloquially shortened to Vegas, is the most populous city in the U.S. state of Nevada and the county seat of Clark County. It is the 24th-most populous city in the United States, with 641,903 residents at the 2020 census. The Las Vegas metropolitan area has an estimated 2.4 million residents and is the 29th-largest metropolitan area in the country. Las Vegas is an internationally renowned major resort city, known primarily for its gambling, shopping, fine dining, entertainment, and nightlife. Most of these venues are located in downtown Las Vegas or on the Las Vegas Strip, which is outside city limits in the unincorporated towns of Paradise and Winchester. The Las Vegas Valley serves as the leading financial, commercial, and cultural center in Nevada."
  },
  {
    "slug": "frankfurt-germany",
    "id": "e2238b71-ce45-43c8-b271-6bb7994faf42",
    "old_hash": "baaea03b233d10b00d7e8733832114b5",
    "hook": "Explore LGBTQ+ Frankfurt am Main through the Bermuda Triangle, queer history and culture, with published venue details and dated events.",
    "description": "Frankfurt am Main's LGBTQ+ geography combines nightlife with places of remembrance. The tourism board highlights the Bermuda Triangle and Switchboard on Alte Gasse as meeting points, alongside the Frankfurt Angel and Hurt Love memorials. Its cultural guide also describes parties using different host venues, giving visitors several ways to approach the city beyond one evening route.\n\nCompare individual addresses before connecting a memorial visit, a café gathering and a club night. A community resource may have different visiting arrangements from a public entertainment venue. Check the organizer's current announcement for a pop-up party, since a familiar event name does not establish its location. The Germany guide helps place Frankfurt am Main within a wider itinerary and keeps it distinct from namesake destinations.",
    "sources": [
      "https://www.visitfrankfurt.travel/en/frankfurt-tips/lgbtq-community"
    ],
    "old_hook": null,
    "old_description": "Frankfurt am Main, usually shortened to Frankfurt, is the most populous city in the German state of Hesse. Its 778,589 inhabitants as of 2025 make it the fifth-most populous city in Germany. Located in the foreland of the Taunus on its namesake Main, the city forms a continuous conurbation with Offenbach am Main; its urban area has a population of over 2.7 million. Frankfurt is the heart of the larger Rhine-Main metropolitan region, which has a population of more than 5.8 million and is Germany's second-largest metropolitan region after the Rhine-Ruhr region. Home to the European Central Bank, the city serves as one of the four institutional seats of the European Union. Frankfurt is classified by the GaWC as an Alpha-rated world city."
  },
  {
    "slug": "ibiza-es-fbtpv",
    "id": "afbe310b-7a97-462b-8f60-4badda106416",
    "old_hash": "458525827c47bb3bea84a0a856be313d",
    "hook": "Explore LGBTQ+ Ibiza through Calle de la Virgen and queer culture, with published venue details, community sources and seasonal programs.",
    "description": "Calle de la Virgen offers a community-focused starting point for LGBTQ+ Ibiza town, also known as Eivissa. The street's own community guide describes its connection between the old fishing neighborhoods of the port and Sa Penya, alongside the Casa Broner museum and a memorial to people facing persecution or discrimination. Ibiza Pride's organizer adds another perspective through cultural events and public gatherings.\n\nCompare individual addresses before combining a neighborhood visit with a performance elsewhere on the island. Choose a particular show or gathering through its announced host venue, program and admission arrangements. An archived Pride edition records past events, rather than confirming dates for a future stay. Check current operators for seasonal opening, and use the Spain guide when planning a wider trip.",
    "sources": [
      "https://www.calledelavirgenibiza.org/",
      "https://www.ibizapride.es/"
    ],
    "old_hook": null,
    "old_description": "Ibiza (Spanish: [iˈβiθa]; Catalan: Eivissa [əjˈvisə], commonly also Vila d'Eivissa [ˈvilə ðəjˈvisə] or simply Vila [ˈvilə]) is a city and municipality located on the southeast coast of the island of Ibiza in the Balearic Islands autonomous community.\nThe city is commonly divided into two parts: the old town, located on a fortified hilltop and called the Dalt Vila (literally \"Upper Town\") and the more modern part, called the Eixample (\"Extension\").\nSights in the city include the cathedral of Santa Maria d'Eivissa, located at the top of the Dalt Vila, and the Punic necropolis of Puig des Molins. Nearby is the Sagrat Cor de Jesus monument, a 23-metre-high (75 ft) statue inspired by Christ the Redeemer, which is 3.1 miles (5.0 km) north of the city."
  },
  {
    "slug": "athens",
    "id": "4a69a323-e310-429f-a357-369149b060a3",
    "old_hash": "f712a5449042e170aa5216366978f5cf",
    "hook": "Explore LGBTQ+ Athens through Gazi, drag and neighborhood culture, with published venue details, local tourism sources and dated events.",
    "description": "Gazi gives LGBTQ+ Athens a starting point for nightlife, while the city's tourism guide also describes drag performances in Psirri and Koukaki. These are different neighborhoods with different venues and programs, rather than a single entertainment complex. A drag show, a cultural stop and an evening at a bar each offer a different perspective on the city.\n\nOpen the Gazi guide to compare published local places before adding stops elsewhere in Athens. Check individual addresses and the venue attached to each announced performance. A recurring party may change its location or admission format, so use current operator information for the night you intend to attend. For Pride or another scheduled gathering, consult organizer dates separately from the directory. The Greece guide helps extend an Athens itinerary.",
    "sources": [
      "https://www.thisisathens.org/nightlife/clubs/lgbt-gay-friendly-bars-clubs",
      "https://www.thisisathens.org/nightlife/clubs/where-to-catch-drag-shows-in-athens"
    ],
    "old_hook": "Vibrant LGBTQ+ scene in Gazi",
    "old_description": "Athens, Greece is a historic destination that welcomes LGBTQ+ travelers with its rich cultural heritage and lively atmosphere. While Greece has made significant progress in recent years, including the legalization of same-sex marriage, LGBTQ+ individuals may still encounter some conservative attitudes, particularly outside of the city center. In Athens, visitors can find a thriving LGBTQ+ community, particularly in the Gazi neighborhood, which is known for its bars, clubs, and restaurants that cater to LGBTQ+ patrons."
  },
  {
    "slug": "stockholm",
    "id": "4258021c-2a84-41f4-bd0f-74e0c7c98251",
    "old_hash": "c6d6f41dc2ccbc1a760b309522c2c3ec",
    "hook": "Explore LGBTQ+ Stockholm through SoFo, queer cinema and Södermalm culture, with published venue details, local sources and dated events.",
    "description": "SoFo offers a daytime starting point for LGBTQ+ Stockholm through the shops, cafés and design spaces south of Folkungagatan on Södermalm. Visit Stockholm describes the neighborhood around Nytorget and highlights queer film culture through Cinema Queer in its broader LGBTQ+ guide. A design-focused afternoon and a film screening provide different ways to experience the city alongside nightlife.\n\nUse the SoFo guide to compare published local places, then check individual addresses before connecting stops across Stockholm. The neighborhood's wider shopping scene is not a claim that every business is LGBTQ+-specific. Choose a screening, club night or community gathering through the organizer's current program, including language and admission details. Festival archives document earlier editions; announced dates and host venues are needed for a specific stay.",
    "sources": [
      "https://www.visitstockholm.com/see-do/shopping/guide-to-sofo/",
      "https://www.visitstockholm.com/eat-drink/nightlife/lgbt-events-clubs/"
    ],
    "old_hook": null,
    "old_description": "Stockholm, Sweden is a welcoming destination for LGBTQ+ travelers, with a thriving queer community and a strong reputation for inclusivity and acceptance. The city hosts several popular LGBTQ+ events and festivals throughout the year, including the Stockholm Pride parade, which attracts thousands of visitors from around the world. From queer-friendly bars and clubs to LGBTQ+-owned businesses and cultural attractions, Stockholm offers a warm and inclusive environment for all travelers to explore and enjoy."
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
