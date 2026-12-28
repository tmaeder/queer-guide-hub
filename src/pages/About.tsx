import { PublicPagePhoto } from '@/components/editorial/PublicPagePhoto';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Eyebrow } from '@/components/ui/Eyebrow';
import { PageContainer } from '@/components/layout/PageContainer';
import { NetworkDiagram } from '@/components/about/NetworkDiagram';
import { HistoryLine } from '@/components/about/HistoryLine';
import { FactGrid } from '@/components/transit/FactGrid';
import { NestedEntityCard } from '@/components/transit/NestedEntityCard';
import { TransitIcon } from '@/components/transit/TransitIcon';
import type { TransitIconName } from '@/components/transit/transitIconPaths';
import { useConsolidatedStats } from '@/hooks/useConsolidatedStats';
import { useAuth } from '@/hooks/useAuth';

/**
 * /about, drawn as the network itself.
 *
 * The page is the system map: four lines converge in the masthead, the five
 * products are a line index (each carrying its own route bullet and track
 * colour), the history is a line with year-stations, and the CTA asks the
 * reader to extend it.
 *
 * Two rules govern the colour here. Every track fill is border-gated by 2–3px
 * of ink — blue, green and yellow all measure under 3:1 against paper on their
 * own — and no track colour encodes state anywhere on this page. The line index
 * showing all four at once is the sanctioned exception to "one accent per
 * context": a line index is the one surface where every line wears its colour.
 */

/** Section heading + kicker. Section h2 is `text-display`; card titles are
 *  `text-title`, two ranks down, so a card can never be mistaken for a heading. */
function SectionHead({
  kicker,
  title,
  lede,
  inverted = false,
}: {
  kicker?: string;
  title: string;
  lede?: string;
  inverted?: boolean;
}) {
  return (
    <header className="max-w-reading">
      {kicker && (
        <Eyebrow as="p" className={inverted ? 'text-background/70' : undefined}>
          {kicker}
        </Eyebrow>
      )}
      <h2 className="mt-2 text-headline leading-tight md:text-display">{title}</h2>
      {lede && (
        <p
          className={`mt-4 text-body-lg leading-relaxed ${
            inverted ? 'text-background/80' : 'text-muted-foreground'
          }`}
        >
          {lede}
        </p>
      )}
    </header>
  );
}

/** One line colour and mark per role on the people strip. */
const PEOPLE_STYLE: Record<string, { icon: TransitIconName; fill: string }> = {
  team: { icon: 'community', fill: 'bg-track-pink' },
  machine: { icon: 'route', fill: 'bg-track-blue' },
  you: { icon: 'add-station', fill: 'bg-track-green' },
};

export default function About() {
  const { t } = useTranslation();
  const { stats, loading } = useConsolidatedStats();
  // The colophon below is members-only. Gate on a resolved user rather than on
  // `!loading`: while auth is still resolving `user` is null and the section
  // stays out, so a signed-in reader sees it appear a beat late instead of a
  // signed-out one seeing it flash and vanish.
  const { user } = useAuth();

  // `events` is the full 40k archive and 99% of it is in the past — the hook
  // says so in as many words. `events_upcoming` is the one a reader can act on.
  const statItems = useMemo(
    () => [
      { value: stats.venues, label: t('about.scale.venues', 'Venues') },
      { value: stats.events_upcoming, label: t('about.scale.events', 'Upcoming events') },
      { value: stats.cities, label: t('about.scale.cities', 'Cities') },
      { value: stats.countries, label: t('about.scale.countries', 'Countries') },
    ],
    [stats, t],
  );

  const lines: { key: string; type: string; to: string; name: string; description: string }[] = [
    {
      key: 'venues',
      type: 'venue',
      to: '/venues',
      name: t('about.lines.venues.name', 'Venues'),
      // "reviewed by real people" was here. There are zero venue reviews.
      description: t(
        'about.lines.venues.description',
        'Queer-friendly bars, cafés, clubs and businesses, with the source of each one on record.',
      ),
    },
    {
      key: 'events',
      type: 'event',
      to: '/events',
      name: t('about.lines.events.name', 'Events'),
      description: t(
        'about.lines.events.description',
        'Pride marches, drag shows, support groups, screenings — near you or anywhere.',
      ),
    },
    {
      key: 'marketplace',
      type: 'marketplace',
      to: '/marketplace',
      name: t('about.lines.marketplace.name', 'Marketplace'),
      description: t(
        'about.lines.marketplace.description',
        'LGBTQ+ owned businesses and creators. Shop where your money matters.',
      ),
    },
    {
      key: 'community',
      type: 'group',
      to: '/meet/groups',
      name: t('about.lines.community.name', 'Community'),
      description: t(
        'about.lines.community.description',
        'Ask questions, share stories, find your people. Moderated, always.',
      ),
    },
    {
      key: 'places',
      type: 'city',
      to: '/places',
      name: t('about.lines.places.name', 'Places'),
      // NestedEntityCard clamps the description at 2 lines — keep these short
      // enough to land inside it rather than being cut mid-sentence.
      description: t(
        'about.lines.places.description',
        'Cities and countries: local laws, rights and safety notes before you go.',
      ),
    },
  ];

  const values: { key: string; icon: TransitIconName; title: string; description: string }[] = [
    {
      key: 'inclusivity',
      icon: 'rainbow',
      title: t('about.values.inclusivity.title', 'Inclusivity'),
      description: t(
        'about.values.inclusivity.description',
        'Every identity, every background, every story belongs here.',
      ),
    },
    {
      key: 'safety',
      icon: 'alerts',
      title: t('about.values.safety.title', 'Safety'),
      description: t(
        'about.values.safety.description',
        'Safe spaces online and off. It comes before everything else.',
      ),
    },
    {
      key: 'community',
      icon: 'community',
      title: t('about.values.community.title', 'Community'),
      description: t(
        'about.values.community.description',
        'Real connections between people and the organizations that serve them.',
      ),
    },
    {
      key: 'authenticity',
      icon: 'pride',
      title: t('about.values.authenticity.title', 'Authenticity'),
      description: t(
        'about.values.authenticity.description',
        'Be yourself. We built this so you never have to hide.',
      ),
    },
    {
      key: 'accessibility',
      icon: 'info-point',
      title: t('about.values.accessibility.title', 'Accessibility'),
      description: t(
        'about.values.accessibility.description',
        "We mark step-free entrances, accessible restrooms — and what's missing.",
      ),
    },
    {
      key: 'growth',
      icon: 'add-station',
      title: t('about.values.growth.title', 'Growth'),
      description: t(
        'about.values.growth.description',
        'Always changing, always listening. Built on what you tell us.',
      ),
    },
  ];

  /**
   * What the platform does to protect people, stated as shipped behaviour.
   * Every line names something a reader can check: a gate, a setting, a
   * retention period. Keep it that way. A vague "we take your privacy
   * seriously" is the claim this section exists to replace.
   */
  const protections: {
    key: string;
    icon: TransitIconName;
    title: string;
    description: string;
  }[] = [
    {
      key: 'gated',
      icon: 'compass',
      title: t('about.protections.gated.title', 'Hidden where it is dangerous'),
      description: t(
        'about.protections.gated.description',
        'In countries that criminalise queer people, venues, events and hotels are shown only to signed-in members. Cruising spots are members-only in every country. Search follows the same rule.',
      ),
    },
    {
      key: 'nearby',
      icon: 'near-you',
      title: t('about.protections.nearby.title', 'Nearby, never exact'),
      description: t(
        'about.protections.nearby.description',
        'Showing up nearby is off by default. When you turn it on, your location is blurred to about 750 m, or 2 km in high-risk areas, and clears within an hour.',
      ),
    },
    {
      key: 'profile',
      icon: 'profile',
      title: t('about.protections.profile.title', 'Your profile, your call'),
      description: t(
        'about.protections.profile.description',
        'Member profiles are shown only to signed-in members, never to visitors or search engines. You choose who sees yours. Your email, phone, birth year, accessibility needs and last-online time are never shown. Block anyone, any time.',
      ),
    },
    {
      key: 'messages',
      icon: 'chat',
      title: t('about.protections.messages.title', 'Encrypted messages'),
      description: t(
        'about.protections.messages.description',
        'Messages, photos and shared cards are end-to-end encrypted in your browser and signed by the device that sent them, so no one can write as someone else. We store only scrambled text. Compare a security code, or scan it in person, to check who you are talking to. Messages can disappear after 24 hours, 7 days or 90 days, and new dating chats start at 7 days.',
      ),
    },
    {
      key: 'report',
      icon: 'alerts',
      title: t('about.protections.report.title', 'Reports that hold up'),
      description: t(
        'about.protections.report.description',
        'When you report an encrypted message, the report carries proof the message was really sent, plus up to five earlier messages you choose to add. Moderators see only what you report.',
      ),
    },
    {
      key: 'signin',
      icon: 'key',
      title: t('about.protections.signin.title', 'Locked-down sign-in'),
      description: t(
        'about.protections.signin.description',
        'Sign in with a passkey: your face, fingerprint or device PIN. Two-factor codes are checked on every request, not only at sign-in, with recovery codes and an email whenever one is used. See every place you are signed in, sign out everywhere else, and get an email when a new device signs in.',
      ),
    },
    {
      key: 'discreet',
      icon: 'tune',
      title: t('about.protections.discreet.title', 'Discreet when you need it'),
      description: t(
        'about.protections.discreet.description',
        'One switch removes names and message text from notifications and emails. A quick-exit button leaves for a weather site in one tap.',
      ),
    },
    {
      key: 'help',
      icon: 'helpline',
      title: t('about.protections.help.title', 'Crisis help, quietly'),
      description: t(
        'about.protections.help.description',
        'Crisis and support lines country by country, with numbers you can tap to call, and a button that covers the page at once. Trips to high-risk countries get a safety briefing with three one-tap settings.',
      ),
    },
    {
      key: 'data',
      icon: 'documents',
      title: t('about.protections.data.title', 'We keep less'),
      description: t(
        'about.protections.data.description',
        'Idle sign-ins end after 90 days, security logs are deleted after 180, check-in locations after 30. Export or delete your account yourself, any time.',
      ),
    },
  ];

  /**
   * Who actually runs this.
   *
   * The previous version of this array described three standing corps of
   * volunteers — "community moderators … around the clock", "local
   * ambassadors … community leaders in their region", and "contributors …
   * members who write reviews". Measured against prod on 2026-09-05: one
   * moderator, four admins, seventeen accounts in total, zero venue reviews,
   * zero check-ins and zero user submissions. The ambassador programme does
   * not exist anywhere in the product — `ambassador` appears in `src/` only
   * as the name of a gamification tier, which is the same fiction the old
   * /contact FAQ told before it was deleted.
   *
   * "Around the clock" was the worst of them: /contact now tells a person in
   * crisis, correctly, that this platform is NOT watched around the clock.
   * Two pages cannot answer that question differently.
   *
   * What replaced it is the honest division of labour, which is a small team
   * plus a large amount of machinery. That is not a lesser story — the
   * machinery is what put 26,905 venues on the map, and the colophon below
   * names every source it was built from.
   */
  const people = [
    {
      key: 'team',
      name: t('about.people.team.name', 'A small team'),
      role: t('about.people.team.role', 'Builds and reviews'),
      description: t(
        'about.people.team.description',
        'A handful of people write the code, set the safety rules and clear the review queues. No newsroom, no call centre.',
      ),
    },
    {
      key: 'machine',
      name: t('about.people.machine.name', 'A lot of machinery'),
      role: t('about.people.machine.role', 'Does the volume'),
      description: t(
        'about.people.machine.description',
        'Pipelines pull from open datasets and public feeds, then normalise, deduplicate and score every row before it appears.',
      ),
    },
    {
      key: 'you',
      name: t('about.people.you.name', 'And you, if you want'),
      role: t('about.people.you.role', 'Corrects the record'),
      description: t(
        'about.people.you.description',
        'Submissions and corrections go through the same review queue the pipelines do. Nothing skips it.',
      ),
    },
  ];

  /**
   * The colophon, in two tiers.
   *
   * TIER 1 (`sources`, cards): open datasets that publish under a licence
   * naming an attribution condition. OpenStreetMap is FIRST and is not
   * optional — the city-card network diagrams are a derived work of its route
   * relations, and ODbL asks for the credit. GeoNames (CC BY 4.0), the two
   * ODbL country datasets and OurAirports are here for the same structural
   * reason: the obligation is the entry criterion, not the row count.
   *
   * TIER 2 (`moreSources`, grouped lists): everything else the corpus was
   * actually built from. It is deliberately not cards — Spartacus alone is
   * 7.5k live venues and GayCities 36.8k events, so a card grid sized by
   * importance would be thirty cards long and nobody would read any of them.
   * Grouped is the honest compromise: named and linked, without pretending
   * a photo API and a rights database are the same kind of thing.
   *
   * WHAT IS DELIBERATELY ABSENT, so it is not "fixed" back in:
   * - `nude-places` (1,396 live venues) cites en.wikipedia.org on 1,389 of
   *   them. That cohort is Wikipedia-derived and belongs to the Wikipedia
   *   card; a separate credit would invent a second provenance for it.
   * - `gaypinkspots` (432 live venues) has no verifiable upstream URL — the
   *   only two rows carrying one point at Spartacus. Guessing a domain to
   *   credit is a provenance claim, and this file does not make those.
   * - Travel booking partners (Booking.com, GetYourGuide, Aviasales …) are
   *   commercial links, not sources: they contribute zero rows.
   *
   * `licence` states what the upstream project publishes under, not a claim
   * about this site's own licence. Every licence named here was read from the
   * publisher's own page, not inferred.
   */
  const sources = [
    {
      key: 'osm',
      name: 'OpenStreetMap',
      href: 'https://www.openstreetmap.org/copyright',
      used: t(
        'about.sources.osm',
        'Transit diagrams on the city cards are derived from OSM route relations. It also backs the maps, geocoding and part of the venue data.',
      ),
      licence: '© OpenStreetMap contributors · ODbL',
    },
    {
      key: 'ilga',
      name: 'ILGA World Database',
      href: 'https://database.ilga.org/',
      used: t(
        'about.sources.ilga',
        'Every legal status on the rights pages — criminalisation, recognition, protections — comes from ILGA, and is cited on the page it appears.',
      ),
      licence: 'ILGA World',
    },
    {
      key: 'wikidata',
      name: 'Wikidata & Wikipedia',
      href: 'https://www.wikidata.org/',
      used: t(
        'about.sources.wikidata',
        'City and country facts, glossary hierarchies, much of the biographical detail on the people pages, and the beach and naturist venue records drawn from Wikipedia articles.',
      ),
      licence: 'CC0 · CC BY-SA',
    },
    {
      key: 'geonames',
      name: 'GeoNames',
      href: 'https://www.geonames.org/',
      used: t(
        'about.sources.geonames',
        'City records, coordinates and time zones — including the nearest-city lookup that gives an event its local time.',
      ),
      licence: 'CC BY 4.0',
    },
    {
      key: 'overture',
      name: 'Overture Maps & OpenAddresses',
      href: 'https://docs.overturemaps.org/attribution/',
      used: t(
        'about.sources.overture',
        'Verified street address points fill missing coordinates and postal codes. Original datasets, source licenses and release identifiers are preserved with each correction.',
      ),
      licence: 'CC BY 4.0 · CC BY 3.0 · CC0 · PDDL (by source)',
    },
    {
      key: 'swisstopo',
      name: 'swisstopo',
      href: 'https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste',
      used: t('about.sources.swisstopo', 'Street address points in Switzerland.'),
      licence: '© Bundesamt für Landestopografie swisstopo',
    },
    {
      key: 'nad',
      name: 'National Address Database',
      href: 'https://www.transportation.gov/gis/national-address-database',
      used: t('about.sources.nad', 'Street address points in the United States.'),
      licence: 'U.S. Department of Transportation and contributing states',
    },
    {
      key: 'worldbank',
      name: 'World Bank Open Data',
      href: 'https://data.worldbank.org/',
      used: t('about.sources.worldbank', 'Country statistics: GDP, life expectancy, literacy.'),
      licence: 'CC BY 4.0',
    },
    {
      key: 'factbook',
      name: 'CIA World Factbook',
      href: 'https://www.cia.gov/the-world-factbook/',
      used: t(
        'about.sources.factbook',
        'Practical country facts — calling codes, driving side, languages, national days.',
      ),
      licence: t('about.sources.publicDomain', 'Public domain'),
    },
    {
      key: 'csc',
      name: 'Countries States Cities Database',
      href: 'https://github.com/dr5hn/countries-states-cities-database',
      used: t(
        'about.sources.csc',
        'Calling codes, currencies and time zones, and the subdivision names behind the region field.',
      ),
      licence: 'ODbL 1.0',
    },
    {
      key: 'mledoze',
      name: 'mledoze/countries',
      href: 'https://github.com/mledoze/countries',
      used: t('about.sources.mledoze', 'Official languages per country.'),
      licence: 'ODbL 1.0',
    },
    {
      key: 'ourairports',
      name: 'OurAirports',
      href: 'https://ourairports.com/data/',
      used: t(
        'about.sources.ourairports',
        'Airport names and IATA codes on the country and city travel cards.',
      ),
      licence: t('about.sources.publicDomain', 'Public domain'),
    },
  ];

  /**
   * Tier 2. `note` says what the group was used for; it is not decoration —
   * it is the difference between crediting a source and implying it endorses
   * the site. Several of these are already cited inline on the page where
   * their data appears (the interaction grid names TripSit, eve&rave and the
   * FDA label per row; the testing band names the directory per centre; every
   * news card links its outlet). This block is the index of those, so a
   * reader who wants the whole list does not have to find each surface.
   */
  const moreSources: {
    key: string;
    title: string;
    note: string;
    items: { name: string; href: string }[];
  }[] = [
    {
      key: 'guides',
      title: t('about.sources.groups.guides.title', 'Community guides & listings'),
      note: t(
        'about.sources.groups.guides.note',
        'Where most venue, event and hotel records came from. Queer city guides, many of them run by volunteers for decades before this site existed.',
      ),
      items: [
        { name: 'Spartacus', href: 'https://spartacus.gayguide.travel/' },
        { name: 'GayCities', href: 'https://www.gaycities.com/' },
        { name: 'Patroc', href: 'https://www.patroc.com/' },
        { name: 'Refuge Restrooms', href: 'https://www.refugerestrooms.org/' },
        { name: 'misterb&b', href: 'https://www.misterbandb.com/' },
        { name: 'Siegessäule', href: 'https://www.siegessaeule.de/' },
        { name: 'Display Magazin', href: 'https://www.display-magazin.ch/' },
        { name: 'gay.ch', href: 'https://gay.ch/' },
        { name: 'GayBasel', href: 'https://www.gaybasel.org/' },
        { name: 'Milchjugend', href: 'https://milchjugend.ch/' },
        { name: 'kweer', href: 'https://www.kweer.io/' },
        { name: 'World Naked Bike Ride', href: 'https://worldnakedbikeride.org/' },
      ],
    },
    {
      key: 'places',
      title: t('about.sources.groups.places.title', 'Maps, places & geocoding'),
      note: t(
        'about.sources.groups.places.note',
        'Addresses resolved to coordinates, opening hours, and the logos on venue and shop cards.',
      ),
      items: [
        { name: 'Nominatim', href: 'https://nominatim.openstreetmap.org/' },
        { name: 'Photon (self-hosted by queer.guide)', href: 'https://github.com/komoot/photon' },
        { name: 'Photon (Komoot, fallback)', href: 'https://photon.komoot.io/' },
        { name: 'Overpass API', href: 'https://overpass-api.de/' },
        { name: 'Google Places', href: 'https://developers.google.com/maps/documentation/places' },
        { name: 'Foursquare', href: 'https://location.foursquare.com/' },
        { name: 'Tripadvisor', href: 'https://www.tripadvisor.com/' },
        { name: 'Yelp', href: 'https://www.yelp.com/' },
        { name: 'TomTom', href: 'https://developer.tomtom.com/' },
        { name: 'Logo.dev', href: 'https://logo.dev/' },
      ],
    },
    {
      key: 'events',
      title: t('about.sources.groups.events.title', 'Events & tickets'),
      note: t(
        'about.sources.groups.events.note',
        'Listings and ticket links. An event page always links back to the seller rather than selling anything here.',
      ),
      items: [
        { name: 'Ticketmaster', href: 'https://developer.ticketmaster.com/' },
        { name: 'Eventbrite', href: 'https://www.eventbrite.com/' },
        { name: 'Eventfrog', href: 'https://eventfrog.ch/' },
        { name: 'Outsavvy', href: 'https://www.outsavvy.com/' },
        { name: 'Ticketcorner', href: 'https://www.ticketcorner.ch/' },
      ],
    },
    {
      key: 'shops',
      title: t('about.sources.groups.shops.title', 'Shops & product feeds'),
      note: t(
        'about.sources.groups.shops.note',
        'The marketplace is built from the public feeds of queer-owned and queer-serving shops. Each listing names its shop and links there to buy.',
      ),
      items: [
        { name: 'Shopify', href: 'https://www.shopify.com/' },
        { name: 'Etsy', href: 'https://www.etsy.com/' },
        { name: 'WooCommerce', href: 'https://woocommerce.com/' },
        { name: 'AWIN', href: 'https://www.awin.com/' },
      ],
    },
    {
      key: 'news',
      title: t('about.sources.groups.news.title', 'News'),
      note: t(
        'about.sources.groups.news.note',
        'Headlines reach us through these APIs and through 300+ RSS feeds from queer outlets. Every article names the outlet that wrote it and links to the original.',
      ),
      items: [
        { name: 'NewsData.io', href: 'https://newsdata.io/' },
        { name: 'NewsAPI.org', href: 'https://newsapi.org/' },
        { name: 'GNews.io', href: 'https://gnews.io/' },
        { name: 'TheNewsAPI', href: 'https://www.thenewsapi.com/' },
        { name: 'PubMed (NCBI)', href: 'https://pubmed.ncbi.nlm.nih.gov/' },
        { name: 'Wikinews', href: 'https://en.wikinews.org/' },
      ],
    },
    {
      key: 'health',
      title: t('about.sources.groups.health.title', 'Health & harm reduction'),
      note: t(
        'about.sources.groups.health.note',
        'Safety data, cited per claim on the page it appears. None of it is written by us, and none of it is generated.',
      ),
      items: [
        { name: 'TripSit', href: 'https://combo.tripsit.me/' },
        { name: 'eve&rave Substanzhandbuch', href: 'https://www.eve-rave.ch/' },
        { name: 'DailyMed (FDA labels)', href: 'https://dailymed.nlm.nih.gov/' },
        { name: 'testfinder.info', href: 'https://testfinder.info/' },
        { name: 'Aids-Hilfe Schweiz', href: 'https://aids.ch/en/addresses/' },
        { name: 'TGEU Trans Murder Monitoring', href: 'https://transmurdermonitoring.tgeu.org/' },
      ],
    },
    {
      key: 'images',
      title: t('about.sources.groups.images.title', 'Photography'),
      note: t(
        'about.sources.groups.images.note',
        'Stock and archive imagery where a place has no photo of its own. Photographers are credited on the image.',
      ),
      items: [
        { name: 'Pexels', href: 'https://www.pexels.com/' },
        { name: 'Unsplash', href: 'https://unsplash.com/' },
        { name: 'Wikimedia Commons', href: 'https://commons.wikimedia.org/' },
      ],
    },
  ];

  const getInvolved: {
    key: string;
    icon: TransitIconName;
    to: string;
    title: string;
    desc: string;
  }[] = [
    // `/venues/new` and `/events/new` are NOT routes and never were. Both
    // fell through to the detail route's `:slug`, so for as long as these
    // tiles have existed "Add a venue" has opened a real unrelated bar in
    // New York whose slug happens to be "new" (verified on prod), and "Post
    // an event" has opened a soft 404. The working path is `/submit`, which
    // this same page already linked to correctly in its primary button.
    {
      key: 'addVenues',
      icon: 'add-station',
      to: '/submit/venue',
      title: t('about.cta.addVenues.title', 'Add a venue'),
      desc: t('about.cta.addVenues.desc', 'Know a safe spot? Put it on the map.'),
    },
    {
      key: 'createEvents',
      icon: 'events',
      to: '/submit/event',
      title: t('about.cta.createEvents.title', 'Post an event'),
      desc: t('about.cta.createEvents.desc', 'Organize something. Bring people together.'),
    },
    {
      key: 'fixSomething',
      icon: 'tune',
      to: '/contact',
      title: t('about.cta.fixSomething.title', 'Correct something'),
      desc: t('about.cta.fixSomething.desc', 'Wrong hours, closed venue, bad listing. Tell us.'),
    },
    {
      key: 'support',
      icon: 'saved',
      to: '/donate',
      title: t('about.cta.support.title', 'Support us'),
      desc: t('about.cta.support.desc', 'Keep the platform free for everyone.'),
    },
  ];

  return (
    <div className="min-h-screen">
      {/* Masthead.

          `flush` + an explicit top, never `className="pb-0"`: tailwind-merge
          drops the base `py-8` but leaves `md:py-12` standing (different
          modifier, different merge key), so the bottom padding silently came
          back at md and the masthead sat ~48px further from the scale band
          than the class claimed. Same trap as `px-0` against the gutter
          ladder, which is the only half docs/design-system/README.md names. */}
      <PageContainer as="section" flush className="pt-8 md:pt-12">
        <Eyebrow variant="kicker" as="div">
          {t('about.eyebrow', 'About')}
        </Eyebrow>
        <h1 className="mt-6 text-hero leading-[0.95] md:text-hero-xl">
          {t('about.title', 'Built by queers, for everyone.')}
        </h1>
        {/* "verified by the community" stood here and was not true: zero
            venue reviews, zero check-ins, zero user submissions. What IS
            true is the sourcing, and saying so is a stronger claim than the
            one it replaces, because the colophon further down proves it. */}
        <p className="mt-6 max-w-reading text-body-lg leading-relaxed text-muted-foreground">
          {t(
            'about.lede',
            'Queer Guide maps the places, events and people that make up queer life. Built from open data and public feeds, credited source by source, free for everyone, everywhere in the world.',
          )}
        </p>
        <PublicPagePhoto slug="about" />
        <NetworkDiagram
          className="mt-10"
          label={t(
            'about.diagram.label',
            'Four lines — venues, events, community and places — converging on one station.',
          )}
        />
      </PageContainer>

      {/* Scale board — full-bleed ink band, content row takes the cap */}
      <div className="mt-12 overflow-hidden rounded-panel bg-foreground text-background md:mt-16">
        <PageContainer>
          <Eyebrow as="p" className="text-background/70">
            {t('about.scale.kicker', 'The network today')}
          </Eyebrow>
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4">
            {statItems.map((stat) => (
              <div key={stat.label}>
                <dd className="font-display text-display leading-none tabular-nums md:text-hero">
                  {loading || typeof stat.value !== 'number' || stat.value <= 0
                    ? '—'
                    : `${stat.value.toLocaleString()}+`}
                </dd>
                <dt className="mt-2 text-2xs uppercase tracking-label text-background/70">
                  {stat.label}
                </dt>
              </div>
            ))}
          </dl>
        </PageContainer>
      </div>

      {/* Line index */}
      <PageContainer as="section">
        <SectionHead
          kicker={t('about.lines.kicker', 'The network')}
          title={t('about.lines.title', 'Five lines')}
          lede={t(
            'about.lines.lede',
            'Each part of the platform runs on its own line. Take whichever one you need.',
          )}
        />
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {lines.map((line) => (
            <li key={line.key}>
              <NestedEntityCard
                type={line.type}
                name={line.name}
                description={line.description}
                href={line.to}
                actionLabel={t('about.lines.action', 'Open')}
              />
            </li>
          ))}
        </ul>
      </PageContainer>

      {/* Our story */}
      <PageContainer as="section" flush className="py-16 md:py-24">
        <div className="rule-heavy pt-10">
          <SectionHead
            kicker={t('about.story.kicker', 'Our story')}
            title={t('about.story.title', 'How this started')}
          />
          <div className="mt-8 flex max-w-reading flex-col gap-6">
            {/* No `.dek-dropcap` here: its `::first-letter { float: left }` is
                unconditional, so on /ar it would drop the cap at the END of the
                line. Not worth an RTL wart for one flourish. */}
            <p className="text-body-lg leading-relaxed">
              {t(
                'about.story.p1',
                "Finding a queer-friendly bar shouldn't take a group chat, three forum threads and a leap of faith. We started Queer Guide because we were tired of guessing which spaces were actually safe — and which just put a rainbow on the logo in June.",
              )}
            </p>
            {/* "verified by the community, built on real experience" was the
                second false version of the same claim. The honest sentence is
                about method, and it sets up the colophon rather than
                contradicting it. */}
            <p className="text-body-lg leading-relaxed text-muted-foreground">
              {t(
                'about.story.p2',
                'That list became a directory the only way one person can build a global one: by pulling from every open dataset and public feed that would give up a queer venue, and crediting each of them. Travelling solo, moving city, or just looking for somewhere to be on a Friday night, start here.',
              )}
            </p>
          </div>
        </div>
      </PageContainer>

      {/* Legend */}
      <PageContainer as="section" flush className="pb-16 md:pb-24">
        <SectionHead
          kicker={t('about.legend.kicker', 'Legend')}
          title={t('about.legend.title', 'What makes us different')}
        />
        <FactGrid
          className="mt-8"
          // "Community-verified: every venue is reviewed by real LGBTQ+
          // people, not an algorithm" used to lead this grid. There are zero
          // venue reviews in the database and 98.6% of venues carry a
          // recorded upstream source, so it was false in both halves — and
          // the half that denied being algorithmic was the falser one. What
          // replaced it is the set of promises this codebase actually keeps
          // and enforces, each traceable to a mechanism rather than a value.
          facts={[
            {
              label: t('about.legend.sourced.label', 'Sourced, not asserted'),
              value: t(
                'about.legend.sourced.body',
                'Almost every venue and event records where it came from. The list of sources is on this page.',
              ),
            },
            {
              label: t('about.legend.safety.label', 'Safety-first'),
              value: t(
                'about.legend.safety.body',
                'Local laws, rights and risk notes on every country page. In criminalising countries, listings are hidden from anonymous visitors.',
              ),
            },
            {
              label: t('about.legend.gaps.label', 'Gaps stay visible'),
              value: t(
                'about.legend.gaps.body',
                'A missing opening time is left blank rather than guessed, and "not step-free" is recorded as carefully as "step-free".',
              ),
            },
            {
              label: t('about.legend.free.label', 'Always free'),
              value: t(
                'about.legend.free.body',
                'No paywall, no premium tier, no selling your data.',
              ),
            },
          ]}
        />
      </PageContainer>

      {/* How we got here */}
      <PageContainer as="section" flush className="pb-16 md:pb-24">
        <SectionHead
          kicker={t('about.history.kicker', 'How we got here')}
          title={t('about.history.title', 'The line so far')}
          lede={t('about.history.lede', 'A side-project that became a global directory.')}
        />
        <HistoryLine
          className="mt-10"
          stops={[
            {
              year: t('about.history.y2021.year', '2021'),
              body: t(
                'about.history.y2021.body',
                'Three contributors, one spreadsheet. Safe bars in five European cities, shared in a Telegram group.',
              ),
            },
            {
              year: t('about.history.y2023.year', '2023'),
              body: t(
                'about.history.y2023.body',
                'A thousand venues across eighty cities. The events pipeline and the community submissions extension shipped.',
              ),
            },
            {
              year: t('about.history.y2025.year', '2025'),
              body: t(
                'about.history.y2025.body',
                'Tens of thousands of venues on every continent. Marketplace, trip planner, safety briefings and country-by-country rights.',
              ),
            },
            {
              year: t('about.history.y2026.year', '2026'),
              // "join the contributor circle" named a thing that does not
              // exist. The two routes below do.
              body: t(
                'about.history.y2026.body',
                'You are here. Add a place, or tell us what we got wrong.',
              ),
            },
          ]}
        />
      </PageContainer>

      {/* What we value */}
      <PageContainer as="section" flush className="pb-16 md:pb-24">
        <SectionHead
          kicker={t('about.values.kicker', 'What we stand for')}
          title={t('about.values.title', 'What we value')}
        />
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {values.map((value) => (
            <li
              key={value.key}
              className="flex h-full flex-col rounded-container bg-card p-6 shadow-soft md:p-8"
            >
              <span
                aria-hidden="true"
                className="grid h-14 w-14 place-items-center rounded-full bg-muted text-foreground"
              >
                <TransitIcon name={value.icon} size={28} />
              </span>
              <h3 className="mt-6 text-title font-bold leading-tight">{value.title}</h3>
              <p className="mt-2 text-15 leading-relaxed text-muted-foreground">
                {value.description}
              </p>
            </li>
          ))}
        </ul>
      </PageContainer>

      {/* Safety, security and privacy */}
      <PageContainer as="section" flush className="pb-16 md:pb-24" id="protections">
        <SectionHead
          kicker={t('about.protections.kicker', 'Safety, security, privacy')}
          title={t('about.protections.title', 'How we protect you')}
          lede={t(
            'about.protections.lede',
            'What the platform does by default, and what you can switch on.',
          )}
        />
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {protections.map((item) => (
            <li
              key={item.key}
              className="flex h-full flex-col rounded-container bg-card p-6 shadow-soft md:p-8"
            >
              <span
                aria-hidden="true"
                className="grid h-14 w-14 place-items-center rounded-full bg-muted text-foreground"
              >
                <TransitIcon name={item.icon} size={28} />
              </span>
              <h3 className="mt-6 text-title font-bold leading-tight">{item.title}</h3>
              <p className="mt-2 text-15 leading-relaxed text-muted-foreground">
                {item.description}
              </p>
            </li>
          ))}
        </ul>
        <ul className="m-0 mt-6 flex list-none flex-wrap gap-x-6 gap-y-2 p-0 text-15 font-bold">
          {[
            { to: '/privacy', label: t('about.protections.links.privacy', 'Privacy policy') },
            {
              to: '/settings/security',
              label: t('about.protections.links.security', 'Your security settings'),
            },
            { to: '/help', label: t('about.protections.links.help', 'Crisis and support lines') },
          ].map((link) => (
            <li key={link.to}>
              <LocalizedLink to={link.to} className="text-foreground">
                {link.label}
              </LocalizedLink>
            </li>
          ))}
        </ul>
      </PageContainer>

      {/* The people behind it */}
      <PageContainer as="section" flush className="pb-16 md:pb-24">
        <SectionHead
          kicker={t('about.people.kicker', 'Who runs it')}
          title={t('about.people.title', 'The people behind it')}
          lede={t(
            'about.people.lede',
            'No corporation, and no volunteer army either. It is a small team and a lot of machinery.',
          )}
        />
        <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-3">
          {people.map((member) => (
            <li
              key={member.key}
              className="flex flex-col rounded-container bg-card p-6 shadow-soft md:p-8"
            >
              <span
                aria-hidden="true"
                className={`grid h-14 w-14 place-items-center rounded-full border-[3px] border-track-ring text-foreground ${PEOPLE_STYLE[member.key]?.fill ?? 'bg-muted'}`}
              >
                <TransitIcon name={PEOPLE_STYLE[member.key]?.icon ?? 'community'} size={24} />
              </span>
              <span className="mt-6 text-2xs font-bold uppercase tracking-label text-muted-foreground">
                {member.role}
              </span>
              <h3 className="mt-1 text-title font-bold leading-tight">{member.name}</h3>
              <p className="mt-2 text-15 leading-relaxed text-muted-foreground">
                {member.description}
              </p>
            </li>
          ))}
        </ul>
      </PageContainer>

      {/* Data & sources — the colophon. MEMBERS ONLY: a signed-out reader gets
          nothing here, not a teaser and not a sign-in prompt.

          Read the next paragraph before deleting the footer's credits row.
          This section held the ODbL attribution for the city-card transit
          diagrams from 2026-08-30, when it came out of the footer, until the
          gate landed. Those diagrams are a derived work of OpenStreetMap route
          relations and the licence asks for the credit to reach the reader —
          anonymous readers included — so the obligated subset went BACK to the
          footer, where it renders unconditionally on every page. That is the
          only reason it is safe to hide this whole section. The two are one
          change: gating this without the footer half publishes OSM-derived
          artwork with no credit anywhere.

          What stays here is the fuller story — the courtesy credits, the prose
          saying what each source was used for, and tier 2. */}
      {user && (
        <PageContainer as="section" flush className="pb-16 md:pb-24" id="sources">
          <SectionHead
            kicker={t('about.sources.kicker', 'Where the data comes from')}
            title={t('about.sources.title', 'Data & sources')}
            lede={t(
              'about.sources.lede',
              'Open data does a lot of the work here. The projects below carry a licence that asks to be credited; everything else the guide was built from is named underneath.',
            )}
          />
          <ul className="m-0 mt-8 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {sources.map((source) => (
              <li key={source.key} className="flex h-full flex-col gap-2 p-6">
                <h3 className="text-title font-bold leading-tight">
                  <a href={source.href} target="_blank" rel="noopener noreferrer">
                    {source.name}
                  </a>
                </h3>
                <p className="text-13 leading-relaxed text-muted-foreground">{source.used}</p>
                <p className="mt-auto pt-2 text-2xs uppercase tracking-label text-muted-foreground">
                  {source.licence}
                </p>
              </li>
            ))}
          </ul>

          {/* Tier 2. Two columns, not three: these are prose-and-links rows, and
            a third column shortens the measure past comfortable reading. */}
          <div className="mt-12 grid grid-cols-1 gap-8 sm:grid-cols-2">
            {moreSources.map((group) => (
              <section key={group.key}>
                <h3 className="text-2xs uppercase tracking-label text-muted-foreground">
                  {group.title}
                </h3>
                <p className="mt-2 text-13 leading-relaxed text-muted-foreground">{group.note}</p>
                <ul className="m-0 mt-4 flex list-none flex-wrap gap-x-4 gap-y-2 p-0 text-13">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <a href={item.href} target="_blank" rel="noopener noreferrer">
                        {item.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </PageContainer>
      )}

      {/* Extend the line */}
      <div className="overflow-hidden rounded-panel bg-foreground text-background">
        <PageContainer className="py-16 md:py-24">
          <SectionHead
            inverted
            title={t('about.cta.title', 'Help us extend the line.')}
            lede={t(
              'about.cta.body',
              'The network grows because people add to it. Every verified entry has someone behind it — add yours.',
            )}
          />

          <ul className="m-0 mt-10 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {getInvolved.map((item) => (
              <li key={item.key}>
                {/* A card on an ink band cannot use the shared elevation: a
                    soft black shadow is invisible against ink, which is why
                    the old hard-shadow system needed a paper-coloured
                    `card-lift-invert` variant here. The soft system has no
                    equivalent — a blurred paper glow reads as a halo, not as
                    depth — so this tile separates the way the rest of the
                    system does, by surface tint, and gives its feedback by
                    deepening that tint instead of lifting. */}
                <LocalizedLink
                  to={item.to}
                  className="flex h-full flex-col gap-2 rounded-container bg-background/10 p-6 text-background no-underline transition-colors duration-fast hover:bg-background/20"
                >
                  <TransitIcon name={item.icon} size={28} />
                  <span className="mt-2 text-title font-bold leading-tight">{item.title}</span>
                  <span className="text-13 leading-relaxed text-background/75">{item.desc}</span>
                </LocalizedLink>
              </li>
            ))}
          </ul>

          <div className="mt-10 flex flex-wrap gap-2">
            {/* asChild, not a Link wrapping a Button — that nests a <button>
                inside an <a>, which is invalid HTML. */}
            <Button asChild size="lg" className="bg-background text-foreground hover:opacity-90">
              <LocalizedLink to="/submit" className="no-underline">
                {t('about.cta.primary', 'Submit a venue')}
              </LocalizedLink>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="bg-transparent text-background hover:bg-background hover:text-foreground"
            >
              <LocalizedLink to="/contact" className="no-underline">
                {t('about.cta.secondary', 'Contact us')}
              </LocalizedLink>
            </Button>
          </div>
        </PageContainer>
      </div>
    </div>
  );
}
