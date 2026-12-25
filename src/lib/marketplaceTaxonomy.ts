import { observeReferenceTaxonomies } from './referenceTaxonomyStore';
// Marketplace browse taxonomy — client mirror of the SQL umbrellas.
// Department umbrellas mirror public.marketplace_department() (migration
// 20260609000000); fine buckets mirror public.marketplace_subcategory_group()
// + public.marketplace_subcategory_fine() (classifier v3, migration
// 20260926100000); attribute namespaces mirror _shared/marketplace-normalize.ts.
// Keep the three in sync.

export let DEPARTMENT_LABELS: Record<string, string> = {
  apparel: 'Apparel',
  underwear: 'Underwear',
  swimwear: 'Swimwear',
  jewelry: 'Jewelry',
  books_art: 'Books & Art',
  home: 'Home & Living',
  hygiene: 'Hygiene & Care',
  intimacy: 'Intimacy',
  bdsm_fetish: 'BDSM & Fetish',
  services: 'Services',
  other: 'Other',
};

/** Browse order: SFW-friendly departments first, adult umbrellas last. */
export let DEPARTMENT_ORDER: readonly string[] = [
  'apparel',
  'underwear',
  'swimwear',
  'jewelry',
  'books_art',
  'home',
  'hygiene',
  'intimacy',
  'bdsm_fetish',
  'services',
  'other',
] as const;

/** Departments entirely made of adult/explicit fine buckets (hidden in default-SFW browse). */
export const ADULT_DEPARTMENTS = new Set(['intimacy', 'bdsm_fetish']);

export let SUBCAT_TO_DEPARTMENT: Record<string, string> = {
  sex_toys: 'intimacy',
  anal_toys: 'intimacy',
  cock_rings_and_stretchers: 'intimacy',
  pumps_and_enlargement: 'intimacy',
  chastity: 'intimacy',
  bdsm_and_bondage: 'bdsm_fetish',
  fetish_wear: 'bdsm_fetish',
  fetish_gear: 'bdsm_fetish',
  pup_and_pet_play: 'bdsm_fetish',
  underwear_and_swimwear: 'underwear',
  underwear: 'underwear',
  lingerie: 'underwear',
  swimwear: 'swimwear',
  apparel_and_accessories: 'apparel',
  apparel: 'apparel',
  accessories: 'apparel',
  jewelry_and_pins: 'jewelry',
  jewelry: 'jewelry',
  books_and_art: 'books_art',
  books: 'books_art',
  art: 'books_art',
  hygiene_and_care: 'hygiene',
  hygiene: 'hygiene',
  mental_health: 'services',
  personal_training: 'services',
  event_planning: 'services',
};

export function departmentOf(subcategorySlug: string | null | undefined): string {
  if (!subcategorySlug) return 'other';
  return SUBCAT_TO_DEPARTMENT[subcategorySlug] ?? 'other';
}

export function departmentLabel(slug: string | null | undefined): string {
  return DEPARTMENT_LABELS[slug ?? ''] ?? 'Other';
}

// ── Fine buckets (subcategory_group) — mirror public.marketplace_subcategory_group()
// (migration 20260704120000). Each department's canonical groups, in display order,
// drive the finer sub-tiles on a department page. Keep in sync with the SQL classifier.
export let DEPARTMENT_GROUPS: Record<string, string[]> = {
  apparel: [
    'tops',
    'bottoms',
    'outerwear',
    'bodywear',
    'footwear',
    'headwear',
    'socks',
    'accessories',
    // The classifier's general-apparel residue: the subcategory said "Apparel"
    // / "Clothing" / "Abbigliamento" / "Ropa" and matched no finer arm. It is a
    // real group the SQL returns (782 SFW listings) and it was missing from
    // BOTH this map and GROUP_LABELS, so anything iterating DEPARTMENT_GROUPS
    // dropped it silently. Last, because it is the least specific.
    'apparel',
  ],
  underwear: ['underwear', 'jockstraps', 'thongs', 'lingerie'],
  swimwear: ['swimwear'],
  jewelry: ['jewelry'],
  books_art: ['books', 'art', 'film', 'calendars'],
  home: ['home_goods'],
  hygiene: ['grooming'],
  intimacy: [
    'sex_toys',
    'dildos',
    'anal_toys',
    'masturbators',
    'vibrators',
    'cock_rings',
    'chastity',
    'pumps',
    'lubes',
    'poppers',
    'safer_sex',
  ],
  bdsm_fetish: [
    'fetish_gear',
    'bondage',
    'impact_play',
    'harnesses',
    'collars',
    'gags',
    'hoods_masks',
    'pup_play',
  ],
  services: ['services'],
};

export let GROUP_LABELS: Record<string, string> = {
  tops: 'Tops',
  bottoms: 'Bottoms',
  outerwear: 'Outerwear',
  bodywear: 'Bodywear',
  footwear: 'Footwear',
  headwear: 'Headwear',
  socks: 'Socks',
  accessories: 'Accessories',
  // Labelled "Clothing", not "Apparel": this group sits under the department
  // ALSO called Apparel, and a tile repeating its own section heading reads as
  // a rendering bug rather than as a residue bucket.
  apparel: 'Clothing',
  underwear: 'Underwear',
  jockstraps: 'Jockstraps',
  thongs: 'Thongs',
  lingerie: 'Lingerie',
  swimwear: 'Swimwear',
  jewelry: 'Jewelry',
  books: 'Books',
  art: 'Art',
  film: 'Film',
  calendars: 'Calendars',
  home_goods: 'Home goods',
  grooming: 'Grooming',
  sex_toys: 'Sex toys',
  dildos: 'Dildos',
  anal_toys: 'Anal toys',
  masturbators: 'Masturbators',
  vibrators: 'Vibrators',
  cock_rings: 'Cock rings',
  chastity: 'Chastity',
  pumps: 'Pumps',
  lubes: 'Lubes',
  poppers: 'Poppers',
  safer_sex: 'Safer sex',
  fetish_gear: 'Fetish gear',
  bondage: 'Bondage',
  impact_play: 'Impact play',
  harnesses: 'Harnesses',
  collars: 'Collars',
  gags: 'Gags',
  hoods_masks: 'Hoods & masks',
  pup_play: 'Pup & pet play',
  services: 'Services',
};

export function groupLabel(slug: string | null | undefined): string {
  if (!slug) return 'Other';
  return GROUP_LABELS[slug] ?? slug.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── Fine tier (subcategory_fine) — mirror public.marketplace_subcategory_fine()
// (migration 20260926100000). Nullable third level under a group: a group
// absent here has no fine tier, and a listing may resolve to none (NULL) —
// the UI must always fall back to the group tile. Keep in sync with the SQL.
export let GROUP_FINE: Record<string, string[]> = {
  tops: ['t_shirts', 'tanks', 'crop_tops', 'jerseys_polos', 'shirts_blouses'],
  bottoms: ['jeans', 'shorts', 'leggings_joggers', 'skirts'],
  outerwear: ['hoodies', 'sweaters', 'jackets'],
  accessories: [
    'bags',
    'pins_badges',
    'patches_stickers',
    'flags',
    'belts',
    'hats',
    'scarves_gloves',
    'keychains',
    'sunglasses',
    'wigs',
  ],
  swimwear: ['swim_briefs', 'swim_trunks', 'bikinis', 'one_piece'],
  jewelry: ['rings', 'necklaces', 'earrings', 'bracelets'],
  underwear: ['briefs', 'boxers_trunks', 'binders', 'packing_underwear', 'bras'],
  books: ['fiction', 'memoir', 'poetry', 'comics', 'zines_magazines', 'kids_ya', 'nonfiction'],
  art: ['prints_posters', 'cards_stationery', 'photography'],
  grooming: ['fragrance', 'soap_bath', 'shave_beard', 'skincare', 'aphrodisiacs', 'edible_massage'],
  sex_toys: [
    'strap_ons',
    'packers_stp',
    'nipple_play',
    'estim',
    'sounding',
    'kegel',
    'sex_machines',
    'dolls',
    'tongue_oral',
    'couples_dp',
  ],
  anal_toys: ['butt_plugs', 'anal_beads', 'prostate', 'dilators', 'anal_hooks'],
  dildos: ['fantasy_dildos', 'realistic_dildos', 'double_dildos'],
  // Ten fine buckets is the most of any group, and the corpus asks for it:
  // 1,837 active vibrators resolved to NO fine bucket before these six were
  // added. Form factor first (wands/rabbits/eggs/bullets), then mechanism
  // (air-pulse, thrusting), then target (G-spot, clitoral), then wear, and
  // app/remote LAST — see the ordering note on the SQL ladder.
  vibrators: [
    'wands',
    'rabbits',
    'egg_vibrators',
    'bullets',
    'air_pulse',
    'thrusting',
    'g_spot',
    'clit_stimulators',
    'wearable_vibes',
    'app_controlled',
  ],
  cock_rings: ['penis_sleeves'],
  impact_play: ['cbt'],
  poppers: ['poppers_accessories'],
  safer_sex: ['douching_enemas'],
  bondage: ['rope', 'cuffs_restraints', 'spreader_bars', 'slings_furniture'],
  fetish_gear: ['latex', 'leather', 'rubber_neoprene', 'uniforms'],
};

export let FINE_LABELS: Record<string, string> = {
  t_shirts: 'T-shirts',
  tanks: 'Tanks & camis',
  crop_tops: 'Crop tops',
  jerseys_polos: 'Jerseys & polos',
  shirts_blouses: 'Shirts & blouses',
  jeans: 'Jeans',
  shorts: 'Shorts',
  leggings_joggers: 'Leggings & joggers',
  skirts: 'Skirts',
  hoodies: 'Hoodies & sweatshirts',
  sweaters: 'Sweaters & knits',
  jackets: 'Jackets & coats',
  bags: 'Bags',
  pins_badges: 'Pins & badges',
  patches_stickers: 'Patches & stickers',
  flags: 'Flags',
  belts: 'Belts',
  hats: 'Hats & caps',
  scarves_gloves: 'Scarves & gloves',
  keychains: 'Keychains',
  sunglasses: 'Sunglasses',
  wigs: 'Wigs',
  swim_briefs: 'Swim briefs',
  swim_trunks: 'Trunks & shorts',
  bikinis: 'Bikinis',
  one_piece: 'One-pieces',
  rings: 'Rings',
  necklaces: 'Necklaces',
  earrings: 'Earrings',
  bracelets: 'Bracelets',
  briefs: 'Briefs',
  boxers_trunks: 'Boxers & trunks',
  binders: 'Binders',
  packing_underwear: 'Packing underwear',
  bras: 'Bras & bralettes',
  fiction: 'Fiction',
  memoir: 'Memoir & biography',
  poetry: 'Poetry',
  comics: 'Comics & graphic novels',
  zines_magazines: 'Zines & magazines',
  kids_ya: 'Kids & YA',
  nonfiction: 'Nonfiction',
  prints_posters: 'Prints & posters',
  cards_stationery: 'Cards & stationery',
  photography: 'Photography',
  fragrance: 'Fragrance',
  soap_bath: 'Soap & bath',
  shave_beard: 'Shave & beard',
  skincare: 'Skincare',
  strap_ons: 'Strap-ons',
  packers_stp: 'Packers & STP',
  nipple_play: 'Nipple play',
  estim: 'E-stim',
  sounding: 'Sounding',
  kegel: 'Kegel',
  sex_machines: 'Sex machines',
  dolls: 'Dolls',
  butt_plugs: 'Butt plugs',
  anal_beads: 'Anal beads',
  prostate: 'Prostate',
  fantasy_dildos: 'Fantasy',
  realistic_dildos: 'Realistic',
  double_dildos: 'Double-ended',
  wands: 'Wands',
  rabbits: 'Rabbits',
  egg_vibrators: 'Egg vibrators',
  bullets: 'Bullets',
  rope: 'Rope & shibari',
  cuffs_restraints: 'Cuffs & restraints',
  spreader_bars: 'Spreader bars',
  slings_furniture: 'Slings & furniture',
  latex: 'Latex',
  leather: 'Leather',
  rubber_neoprene: 'Rubber & neoprene',
  uniforms: 'Uniforms',
  // ── Toy buckets added from the 2026-10-03 glossary pass. Every one was
  // measured against the live corpus before it was added (counts in the PR):
  // g_spot 257, app_controlled 165, clit_stimulators 109, aphrodisiacs 99,
  // wearable_vibes 86, thrusting 77, penis_sleeves 76, tongue_oral 67,
  // douching_enemas 65, air_pulse 53, edible_massage 45, dilators 39,
  // anal_hooks 17, couples_dp 8, cbt 7.
  air_pulse: 'Air-pulse & suction',
  thrusting: 'Thrusting',
  g_spot: 'G-spot',
  clit_stimulators: 'Clitoral',
  wearable_vibes: 'Wearable & panty',
  app_controlled: 'App & remote',
  dilators: 'Dilators & training',
  anal_hooks: 'Anal hooks',
  penis_sleeves: 'Sleeves & sheaths',
  tongue_oral: 'Tongue & oral',
  couples_dp: 'Couples & double',
  cbt: 'CBT',
  douching_enemas: 'Douching & enemas',
  poppers_accessories: 'Sniffers & accessories',
  aphrodisiacs: 'Aphrodisiacs & libido',
  edible_massage: 'Edible & massage',
};

export function fineLabel(slug: string | null | undefined): string {
  if (!slug) return '';
  return FINE_LABELS[slug] ?? slug.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── Brand routing ─────────────────────────────────────────────────────────────
// Mirror of SQL marketplace_brand_slug(marketplace_normalize_brand(brand))
// (migration 20260702150000). Keep the two in sync.
export function brandSlug(brand: string | null | undefined): string | null {
  if (!brand) return null;
  // Deliberately NOT the shared @/lib/slugify (which folds accents) — this
  // must stay byte-identical to the SQL slug rule in marketplace_department()
  // (migration 20260609000000) or brand URLs stop matching their DB slugs.
  const slug = brand
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || null;
}

// ── Attribute facets ─────────────────────────────────────────────────────────
// unified_tags slugs are namespaced (mat-cotton, occ-pride, size-m, color-black)
// so they can't collide with the global tag vocabulary; labels come from
// unified_tags.name. Kind resolves from the slug PREFIX — `category` text is
// glossary-derived since the tag-category consolidation and no longer usable.
export type MarketplaceAttributeKind =
  'material' | 'occasion' | 'vibe' | 'size' | 'color' | 'genre' | 'fit';

export const ATTRIBUTE_KIND_LABELS: Record<MarketplaceAttributeKind, string> = {
  material: 'Material',
  occasion: 'Occasion',
  vibe: 'Vibe',
  size: 'Size',
  color: 'Color',
  genre: 'Genre',
  fit: 'Fit',
};

export const ATTRIBUTE_PREFIX_TO_KIND: Record<string, MarketplaceAttributeKind> = {
  mat: 'material',
  occ: 'occasion',
  vibe: 'vibe',
  size: 'size',
  color: 'color',
  genre: 'genre',
  fit: 'fit',
};

export function attributeKindOfSlug(slug: string): MarketplaceAttributeKind | null {
  return ATTRIBUTE_PREFIX_TO_KIND[slug.split('-', 1)[0]] ?? null;
}

/** Canonical size display order — never alphabetical. Mirrors SIZE_LADDER in
 *  supabase/functions/_shared/marketplace-attributes.ts. */
export let SIZE_ORDER: readonly string[] = [
  'xxs',
  'xs',
  's',
  'm',
  'l',
  'xl',
  '2xl',
  '3xl',
  '4xl',
  '5xl',
  'one-size',
] as const;

/**
 * Which attribute facets make sense per department — a catalogue-wide size
 * facet is meaningless. `null` key = no department selected.
 */
export const ATTRIBUTE_FACETS_BY_DEPARTMENT: Record<string, MarketplaceAttributeKind[]> = {
  apparel: ['size', 'color', 'material', 'fit', 'occasion', 'vibe'],
  underwear: ['size', 'color', 'material', 'fit', 'occasion', 'vibe'],
  swimwear: ['size', 'color', 'material', 'fit', 'occasion', 'vibe'],
  jewelry: ['color', 'material', 'occasion', 'vibe'],
  books_art: ['genre', 'vibe', 'occasion'],
  home: ['color', 'material', 'vibe', 'occasion'],
  hygiene: ['vibe', 'occasion'],
  intimacy: ['size', 'color', 'material', 'vibe'],
  bdsm_fetish: ['size', 'color', 'material', 'vibe'],
  services: ['vibe', 'occasion'],
};
const DEFAULT_ATTRIBUTE_FACETS: MarketplaceAttributeKind[] = ['material', 'occasion', 'vibe'];

export function attributeFacetsForDepartment(
  department: string | null | undefined,
): MarketplaceAttributeKind[] {
  if (!department) return DEFAULT_ATTRIBUTE_FACETS;
  return ATTRIBUTE_FACETS_BY_DEPARTMENT[department] ?? DEFAULT_ATTRIBUTE_FACETS;
}

/**
 * One-tap browse chips (occasion axis). Slugs are unified_tags slugs.
 *
 * ALWAYS build occasion links from this array, never from hand-written slugs.
 * The now-deleted /shop page shipped tiles pointing at `?categories=books`,
 * `?categories=art` and `?categories=apparel` — `categories` is not a filter
 * parameter at all (the keys are q/dept/cat/type/loc/price/owned/tags/cur/
 * avail/verified, see src/lib/marketplaceFilterParams.ts), so those three were
 * silently dropped and landed on the UNFILTERED catalogue while presenting as
 * curated entries. Two more pointed at `?tags=pride` and `?tags=gift`: the
 * vocabulary is `occ-*` and there has never been a `gift` tag. Sourcing from
 * here makes a taxonomy rename a build error instead of an empty tile.
 */
export let OCCASION_CHIPS: Array<{ slug: string; label: string }> = [
  { slug: 'occ-pride', label: 'Pride' },
  { slug: 'occ-drag', label: 'Drag' },
  { slug: 'occ-wedding', label: 'Wedding' },
  { slug: 'occ-everyday', label: 'Everyday' },
];

const originalSourceDepartments = { ...SUBCAT_TO_DEPARTMENT };
observeReferenceTaxonomies((taxonomy, terms) => {
  if (taxonomy === 'marketplace_size') {
    SIZE_ORDER = terms.filter((term) => term.is_active).map((term) => term.value);
    return;
  }
  if (taxonomy === 'marketplace_occasion') {
    OCCASION_CHIPS = terms
      .filter((term) => term.is_active)
      .map((term) => ({ slug: term.value, label: term.name }));
    return;
  }
  if (taxonomy !== 'marketplace_browse') return;
  const byId = new Map(terms.map((term) => [term.id, term]));
  const slug = (value: string) => value.slice(value.indexOf(':') + 1);
  const departments = terms.filter((term) => term.value.startsWith('department:'));
  const groups = terms.filter((term) => term.value.startsWith('group:'));
  const fine = terms.filter((term) => term.value.startsWith('fine:'));
  DEPARTMENT_LABELS = Object.fromEntries(departments.map((term) => [slug(term.value), term.name]));
  GROUP_LABELS = Object.fromEntries(groups.map((term) => [slug(term.value), term.name]));
  FINE_LABELS = Object.fromEntries(fine.map((term) => [slug(term.value), term.name]));
  DEPARTMENT_ORDER = departments.filter((term) => term.is_active).map((term) => slug(term.value));
  DEPARTMENT_GROUPS = Object.fromEntries(
    departments.map((department) => [
      slug(department.value),
      groups
        .filter((group) => group.parent_id === department.id && group.is_active)
        .map((group) => slug(group.value)),
    ]),
  );
  GROUP_FINE = Object.fromEntries(
    groups.map((group) => [
      slug(group.value),
      fine
        .filter((term) => term.parent_id === group.id && term.is_active)
        .map((term) => slug(term.value)),
    ]),
  );
  SUBCAT_TO_DEPARTMENT = { ...originalSourceDepartments };
  for (const term of terms) {
    if (!term.value.startsWith('source:')) continue;
    const parent = byId.get(term.parent_id ?? '');
    if (parent?.value.startsWith('department:'))
      SUBCAT_TO_DEPARTMENT[slug(term.value)] = slug(parent.value);
  }
});
