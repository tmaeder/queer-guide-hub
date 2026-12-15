import { type CampaignFields } from './linkTools';
// A printed flyer is a standalone artifact: its paper, ink and track colours
// are fixed print colours, independent of the admin theme (src/theme/printPalette.ts).
import { PRINT } from '@/theme/printPalette';

export const FLYER_DESIGNS = [
  'main',
  'events',
  'venues',
  'help',
  'pride',
  'rights',
  'travel',
  'shop',
] as const;
export type FlyerDesign = (typeof FLYER_DESIGNS)[number];
export type FlyerLang = 'de' | 'en';

/** The printed object. Each kind gets its own link, so stickers and posters are tracked apart. */
export const FLYER_KINDS = [
  'flyer-a6',
  'flyer-dl',
  'flyer-a5',
  'sticker-round',
  'sticker-square',
  'sticker-a8',
  'poster',
] as const;
export type FlyerKind = (typeof FLYER_KINDS)[number];

export const FLYER_KIND_LABEL: Record<FlyerKind, string> = {
  'flyer-a6': 'Flyer A6',
  'flyer-dl': 'Flyer DL',
  'flyer-a5': 'Flyer A5',
  'sticker-round': 'Round sticker',
  'sticker-square': 'Square sticker',
  'sticker-a8': 'Sticker A8',
  poster: 'Poster',
};

// Slug suffix per kind; the A6 flyer is the default and adds nothing.
const KIND_SLUG: Record<FlyerKind, string> = {
  'flyer-a6': '',
  'flyer-dl': 'dl',
  'flyer-a5': 'a5',
  'sticker-round': 'sticker',
  'sticker-square': 'square',
  'sticker-a8': 'a8-sticker',
  poster: 'poster',
};

/** One track colour per design; Pride uses all four as a bundle in print. */
export const FLYER_TRACK: Record<FlyerDesign, string> = {
  main: PRINT.track.pink,
  events: PRINT.track.blue,
  venues: PRINT.track.green,
  help: PRINT.track.yellow,
  pride: PRINT.track.pink,
  rights: PRINT.track.yellow,
  travel: PRINT.track.blue,
  shop: PRINT.track.green,
};

export const FLYER_TARGETS: Record<FlyerDesign, string> = {
  main: '/',
  events: '/events',
  venues: '/venues',
  help: '/help',
  pride: '/pride',
  rights: '/tags/rights-by-country',
  travel: '/travel',
  shop: '/marketplace',
};

interface Copy {
  kicker: string;
  head: string;
  body: string;
}
export const FLYER_COPY: Record<FlyerLang, Record<FlyerDesign, Copy> & { scan: string }> = {
  de: {
    scan: 'Scannen',
    main: {
      kicker: 'Queer reisen. Queer leben.',
      head: 'Wo ist was los?',
      body: 'Bars, Clubs, Saunen, Events und Hotels für LGBTQ+. Weltweit, mit Rechtslage für jedes Land.',
    },
    events: {
      kicker: 'Partys, Pride, Kultur',
      head: 'Heute Abend?',
      body: 'Queere Events in deiner Stadt und überall, wo du hinreist. Nach Datum, Ort und Stil.',
    },
    venues: {
      kicker: 'Bars, Clubs, Cafés',
      head: 'Neu in der Stadt?',
      body: 'Queere Orte auf der Karte: Bars, Clubs, Saunen, Cafés und Community-Zentren.',
    },
    help: {
      kicker: 'Hilfe & Sicherheit',
      head: 'Du bist nicht allein.',
      body: 'Hotlines und Beratungsstellen für LGBTQ+, nach Land. Kostenlos, ohne Login.',
    },
    pride: {
      kicker: 'Pride weltweit',
      head: 'Wann ist Pride?',
      body: 'Paraden, Partys und Pride-Events auf der ganzen Welt. Mit Datum, Ort und Programm.',
    },
    rights: {
      kicker: 'Rechte & Sicherheit',
      head: 'Ist es hier sicher?',
      body: 'Die rechtliche Lage für LGBTQ+ in jedem Land: Ehe, Schutz vor Diskriminierung, Strafbarkeit.',
    },
    travel: {
      kicker: 'Reisen',
      head: 'Wohin geht’s?',
      body: 'Queere Orte, Events und die Rechtslage für deine nächste Reise. Stadt für Stadt.',
    },
    shop: {
      kicker: 'Marktplatz',
      head: 'Queer einkaufen.',
      body: 'Mode, Bücher, Kunst und mehr für die Community, an einem Ort.',
    },
  },
  en: {
    scan: 'Scan',
    main: {
      kicker: 'Queer travel. Queer life.',
      head: "What's on?",
      body: 'LGBTQ+ bars, clubs, saunas, events and hotels. Worldwide, with the legal situation for every country.',
    },
    events: {
      kicker: 'Parties, Pride, culture',
      head: 'Tonight?',
      body: 'Queer events in your city and wherever you travel. By date, place and vibe.',
    },
    venues: {
      kicker: 'Bars, clubs, cafés',
      head: 'New in town?',
      body: 'Queer places on the map: bars, clubs, saunas, cafés and community centres.',
    },
    help: {
      kicker: 'Help & safety',
      head: "You're not alone.",
      body: 'LGBTQ+ hotlines and support services, by country. Free, no login.',
    },
    pride: {
      kicker: 'Pride worldwide',
      head: 'When is Pride?',
      body: 'Parades, parties and Pride events around the world, with dates, places and programmes.',
    },
    rights: {
      kicker: 'Rights & safety',
      head: 'Is it safe here?',
      body: 'The legal situation for LGBTQ+ people in every country: marriage, anti-discrimination, criminalisation.',
    },
    travel: {
      kicker: 'Travel',
      head: 'Going somewhere?',
      body: 'Queer places, events and the legal situation for your next trip, city by city.',
    },
    shop: {
      kicker: 'Marketplace',
      head: 'Shop queer.',
      body: 'Fashion, books, art and more for the community, in one place.',
    },
  },
};

export function slugPart(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** One link per design, kind, language, city and spot, so each print run gets its own scan report. */
export function flyerSlug(
  design: FlyerDesign,
  lang: FlyerLang,
  city: string,
  spot = '',
  kind: FlyerKind = 'flyer-a6',
) {
  // Short and readable on paper: the place first, then only what tells two
  // pieces for the same place apart. The start-page design, the A6 flyer and
  // German are the defaults and add nothing; tracking does not depend on the
  // slug, because all of it also travels as campaign tags.
  const tail =
    (design === 'main' ? '' : `-${design}`) +
    (KIND_SLUG[kind] ? `-${KIND_SLUG[kind]}` : '') +
    (lang === 'en' ? '-en' : '');
  // Shorten the place, never the suffix, so two designs or languages never collide.
  const place = [slugPart(city), slugPart(spot)].filter(Boolean).join('-');
  return place.slice(0, 64 - tail.length).replace(/-+$/, '') + tail;
}

/** Where the flyer was distributed travels as campaign tags into site analytics. */
export function flyerCampaign(
  design: FlyerDesign,
  lang: FlyerLang,
  city: string,
  spot = '',
  kind: FlyerKind = 'flyer-a6',
): CampaignFields {
  return {
    utm_source: 'flyer',
    // `print` alone is the A6 flyer, as before kinds existed; others name themselves.
    utm_medium: kind === 'flyer-a6' ? 'print' : `print-${kind}`,
    utm_campaign: `flyer-${design}-${lang}`,
    utm_content: slugPart(city),
    ...(slugPart(spot) ? { utm_term: slugPart(spot) } : {}),
  };
}

export interface FlyerCampaign {
  id: string;
  slug: string;
  shortUrl: string;
  design: FlyerDesign;
  kind: FlyerKind;
  lang: FlyerLang;
  city: string;
  spot: string;
  scans: number;
  createdAt: string;
  enabled: boolean;
}

const unslug = (value: string) =>
  value
    .split('-')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');

/**
 * Read a flyer link back from the campaign tags flyerCampaign() wrote into its
 * target. Returns null for a link that is not a flyer (wrong campaign shape).
 */
export function parseFlyerLink(row: {
  id: string;
  slug: string | null;
  target: string | null;
  click_count: number | null;
  created_at: string;
  is_enabled: boolean | null;
  domain_id: string | null;
  domain_hostname: string | null;
  is_domain_root: boolean | null;
}): FlyerCampaign | null {
  if (!row.slug || !row.target) return null;
  let params: URLSearchParams;
  try {
    params = new URL(row.target, 'https://queer.guide').searchParams;
  } catch {
    return null;
  }
  const match = /^flyer-([a-z]+)-(de|en)$/.exec(params.get('utm_campaign') ?? '');
  const design = match?.[1] as FlyerDesign | undefined;
  if (!match || !design || !FLYER_DESIGNS.includes(design)) return null;
  const medium = params.get('utm_medium') ?? 'print';
  const kind = (FLYER_KINDS as readonly string[]).includes(medium.replace(/^print-/, ''))
    ? (medium.replace(/^print-/, '') as FlyerKind)
    : 'flyer-a6';
  // The same rule as redirect_management_link(), so a reprint encodes the
  // exact URL the original flyer did.
  const shortUrl =
    row.domain_id && row.domain_hostname
      ? `https://${row.domain_hostname}/${row.is_domain_root ? '' : row.slug}`
      : `https://queer.guide/go/${row.slug}`;
  return {
    id: row.id,
    slug: row.slug,
    shortUrl,
    design,
    kind,
    lang: match[2] as FlyerLang,
    city: unslug(params.get('utm_content') ?? ''),
    spot: unslug(params.get('utm_term') ?? ''),
    scans: row.click_count ?? 0,
    createdAt: row.created_at,
    enabled: row.is_enabled !== false,
  };
}
