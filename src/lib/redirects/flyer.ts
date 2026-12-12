import { type CampaignFields } from './linkTools';
// A printed flyer is a standalone artifact: its paper, ink and track colours
// are fixed print colours, independent of the admin theme (src/theme/printPalette.ts).
import { PRINT } from '@/theme/printPalette';

export const FLYER_DESIGNS = ['main', 'events', 'venues', 'help'] as const;
export type FlyerDesign = (typeof FLYER_DESIGNS)[number];
export type FlyerLang = 'de' | 'en';
export type FlyerFormat = 'a4' | 'a6';

const TRACK: Record<FlyerDesign, string> = {
  main: PRINT.track.pink,
  events: PRINT.track.blue,
  venues: PRINT.track.green,
  help: PRINT.track.yellow,
};

export const FLYER_TARGETS: Record<FlyerDesign, string> = {
  main: '/',
  events: '/events',
  venues: '/venues',
  help: '/help',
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

/** One link per design, language, city and spot, so each print run gets its own scan report. */
export function flyerSlug(design: FlyerDesign, lang: FlyerLang, city: string, spot = '') {
  // Short and readable on paper: the place first, then only what tells two
  // flyers for the same place apart. The start-page design and German are the
  // defaults and add nothing; tracking does not depend on the slug, because
  // design, language, city and spot also travel as campaign tags.
  const tail = (design === 'main' ? '' : `-${design}`) + (lang === 'en' ? '-en' : '');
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
): CampaignFields {
  return {
    utm_source: 'flyer',
    utm_medium: 'print',
    utm_campaign: `flyer-${design}-${lang}`,
    utm_content: slugPart(city),
    ...(slugPart(spot) ? { utm_term: slugPart(spot) } : {}),
  };
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

function flyerSection(design: FlyerDesign, lang: FlyerLang, qrSvg: string, shownUrl: string) {
  const copy = FLYER_COPY[lang][design];
  const color = TRACK[design];
  return `<section class="flyer">
<svg class="track" viewBox="0 0 105 60" preserveAspectRatio="none" aria-hidden="true"><path d="M-5 30 C 35 30, 48 28, 64 15 S 92 5, 110 5" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/><circle cx="64" cy="15" r="4.2" fill="${PRINT.paper}" stroke="${PRINT.ink}" stroke-width="1.6"/></svg>
<div class="wordmark">queer.guide</div>
<div class="kicker">${escape(copy.kicker)}</div>
<h1>${escape(copy.head)}</h1>
<p>${escape(copy.body)}</p>
<div class="qrrow"><div class="qr" style="border-color:${color}">${qrSvg}</div>
<div class="cta"><span class="scan">${FLYER_COPY[lang].scan}</span><span class="link">${escape(shownUrl)}</span></div></div>
</section>`;
}

/**
 * A complete print document. A4 holds four identical flyers with cut lines (print at home);
 * A6 is one flyer per page with 3 mm bleed (print shop). `nonce` is required in production,
 * where the page CSP only admits nonced style blocks, and the iframe inherits that policy.
 */
export function buildFlyerDocument(opts: {
  design: FlyerDesign;
  lang: FlyerLang;
  format: FlyerFormat;
  qrSvg: string;
  shortUrl: string;
  origin: string;
  nonce?: string;
}) {
  const fonts = `${opts.origin}/fonts`;
  const shown = opts.shortUrl.replace(/^https?:\/\//, '').replace(/\?.*$/, '');
  const flyer = flyerSection(opts.design, opts.lang, opts.qrSvg, shown);
  const body =
    opts.format === 'a4'
      ? `<div class="sheet">${flyer.repeat(4)}</div>`
      : `<div class="single">${flyer}</div>`;
  const css = `
@font-face{font-family:Anton;src:url(${fonts}/anton/anton-latin-wght-normal.woff2) format('woff2')}
@font-face{font-family:Anton;src:url(${fonts}/anton/anton-latin-ext-wght-normal.woff2) format('woff2');unicode-range:U+0100-024F}
@font-face{font-family:SG;font-weight:300 700;src:url(${fonts}/space-grotesk/space-grotesk-latin-wght-normal.woff2) format('woff2')}
@font-face{font-family:SG;font-weight:300 700;src:url(${fonts}/space-grotesk/space-grotesk-latin-ext-wght-normal.woff2) format('woff2');unicode-range:U+0100-024F}
@page{size:${opts.format === 'a4' ? '210mm 297mm' : '111mm 154mm'};margin:0}
*{box-sizing:border-box;margin:0}
body{font-family:SG,sans-serif;color:${PRINT.ink};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{width:210mm;height:297mm;display:grid;grid-template-columns:105mm 105mm;grid-template-rows:148.5mm 148.5mm;position:relative}
.sheet::before,.sheet::after{content:"";position:absolute;z-index:1;border:0 dashed ${PRINT.cutLine}}
.sheet::before{left:105mm;top:0;bottom:0;border-left-width:.2mm}
.sheet::after{top:148.5mm;left:0;right:0;border-top-width:.2mm}
.single{width:111mm;height:154mm;padding:3mm;background:${PRINT.paper}}
.flyer{position:relative;width:105mm;height:148.5mm;background:${PRINT.paper};padding:9mm 9mm 8mm;display:flex;flex-direction:column;overflow:hidden}
.track{position:absolute;left:0;top:0;width:105mm;height:60mm}
.wordmark{position:relative;font-family:Anton;font-size:20pt;line-height:1}
.kicker{margin-top:22mm;font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:.12em}
h1{font-family:Anton;font-weight:400;font-size:44pt;line-height:.92;margin-top:2mm}
p{font-size:11.5pt;line-height:1.35;margin-top:5mm;max-width:84mm}
.qrrow{margin-top:auto;display:flex;align-items:flex-end;gap:5mm}
.qr{flex:none;width:38mm;height:38mm;padding:2mm;background:${PRINT.qrPlate};border:1.5mm solid;border-radius:3mm}
.qr svg{display:block;width:100%;height:100%}
.cta{min-width:0;display:flex;flex-direction:column;gap:1mm;padding-bottom:1mm}
.scan{font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:.12em}
.link{font-family:Anton;font-size:12pt;line-height:1.1;overflow-wrap:anywhere}`;
  const nonce = opts.nonce ? ` nonce="${escape(opts.nonce)}"` : '';
  return `<!doctype html><html lang="${opts.lang}"><head><meta charset="utf-8"><title>queer.guide flyer</title><style${nonce}>${css}</style></head><body>${body}</body></html>`;
}

/** Print through a hidden same-origin iframe: no popup, and the user saves it as PDF. */
export async function printFlyerDocument(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = html;
    });
    const win = frame.contentWindow;
    if (!win) throw new Error('Printing is unavailable in this browser.');
    // Webfonts load lazily; ask for both faces so print never falls back.
    await Promise.all([
      win.document.fonts.load('44pt Anton'),
      win.document.fonts.load('700 11pt SG'),
    ]);
    win.focus();
    win.print();
  } finally {
    // Some browsers return from print() before the dialog closes; give them time.
    setTimeout(() => frame.remove(), 60_000);
  }
}

export interface FlyerCampaign {
  id: string;
  slug: string;
  shortUrl: string;
  design: FlyerDesign;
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
    lang: match[2] as FlyerLang,
    city: unslug(params.get('utm_content') ?? ''),
    spot: unslug(params.get('utm_term') ?? ''),
    scans: row.click_count ?? 0,
    createdAt: row.created_at,
    enabled: row.is_enabled !== false,
  };
}
