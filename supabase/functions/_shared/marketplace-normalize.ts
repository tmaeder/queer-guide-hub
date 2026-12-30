// Marketplace Tagging Truth Engine — shared normalizer (P1b).
// Pure + DB-backed generalization of the amenity-normalize pattern, for products.
//
// Given a product's {title, description, brand, subcategory, communityOwnedTags} it derives:
//   department   -> a canonical FINE subcategory whose slug feeds BOTH
//                   marketplace_content_rating() and marketplace_department() correctly.
//                   Re-derived per-product from title/desc keywords (replaces the
//                   source-level subcategory mapping that misbuckets items).
//   attributes   -> { material[], occasion[], vibe[] } — ONLY terms literally present in
//                   the text, mapped to a controlled vocab loaded from unified_tags.
//                   Default-reject everything else (keeps the 2,020-distinct-value mess
//                   that polluted venues from leaking in here).
//   relevance    -> legacy keyword/ownership diagnostic; never persist it.
//                   Authoritative relevance uses marketplace-relevance-policy.ts.
//
// Department keyword precedence mirrors marketplace_content_rating() so the two never
// disagree on adult signals — that SQL fn stays the single source of truth for ratings;
// here we only choose the department bucket.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.5'

export type AttributeKind = 'material' | 'occasion' | 'vibe'

export interface AttributeVocab {
  /** kind -> set of canonical slugs (from unified_tags where category = kind). */
  material: Set<string>
  occasion: Set<string>
  vibe: Set<string>
}

export interface NormalizeInput {
  title?: string | null
  description?: string | null
  brand?: string | null
  subcategory?: string | null
  communityOwnedTags?: string[] | null
}

export interface NormalizeResult {
  /** Canonical fine subcategory display string (write to marketplace_listings.subcategory). */
  department: string
  /** Slug of `department` (what subcategory_slug + the rating/umbrella fns will derive). */
  departmentSlug: string
  /** Confidence the keyword classifier had; <0.5 means "keep existing, no evidence". */
  departmentConfidence: number
  attributes: { material: string[]; occasion: string[]; vibe: string[] }
  relevance: number
  /** Raw attribute terms seen but rejected (for audit/debug only). */
  dropped: string[]
}

// ── Canonical fine departments (display -> slug) ────────────────────────────
// Slugs chosen so marketplace_content_rating() department-base + marketplace_department()
// umbrella both classify them correctly. Keep these in sync with both SQL fns.
const DEPARTMENTS: Record<string, string> = {
  sex_toys: 'Sex Toys',
  anal_toys: 'Anal Toys',
  cock_rings_and_stretchers: 'Cock Rings and Stretchers',
  pumps_and_enlargement: 'Pumps and Enlargement',
  chastity: 'Chastity',
  bdsm_and_bondage: 'BDSM and Bondage',
  pup_and_pet_play: 'Pup and Pet Play',
  fetish_wear: 'Fetish Wear',
  underwear_and_swimwear: 'Underwear and Swimwear',
  swimwear: 'Swimwear',
  hygiene_and_care: 'Hygiene and Care',
  jewelry_and_pins: 'Jewelry and Pins',
  books_and_art: 'Books and Art',
  apparel_and_accessories: 'Apparel and Accessories',
}

export function slugifySubcat(s: string): string {
  return String(s ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '')
}

// ── Tier 1: merchant-type classifier (evidence ladder, conf 0.95) ───────────
// Classifies the merchant's OWN short type label (marketplace_listing_sources.raw->
// product_type / category) into the canonical fine vocab. 53% of the catalog
// (ohmyfantasy) labels products in German ("Vibratoren", "Gleitgel", "Analplugs"),
// so stems are German+English. The label is short and unambiguous — far higher
// precision than free-text — which is why this tier auto-applies at 0.95.
// Precedence: anal/nipple/bdsm before jewelry/apparel ("Analkugelkette" vs "Kette",
// "Halsband" collar vs "Halskette" necklace, "Straps-Kleid" lingerie vs "Kleid").
const MERCHANT_TYPE_RULES: Array<{ slug: string; rx: RegExp }> = [
  { slug: 'anal_toys', rx: /(anal|prostata|p-?punkt)/i },
  { slug: 'chastity', rx: /(keuschheit|peniskäfig|käfig|chastity|cock ?cage)/i },
  { slug: 'cock_rings_and_stretchers', rx: /(penisring|hodenring|penisschlaufe|penismanschette|eichelschlaufe|penisriemen|cock ?ring|ball ?stretch)/i },
  { slug: 'pup_and_pet_play', rx: /(pup ?play|puppy ?play|pet ?play|pup ?hood)/i },
  { slug: 'pumps_and_enlargement', rx: /(penispumpe|vaginapumpe|nippelpumpe|vakuum|extender|vergrößerung|verlängerung|penis ?pump|enlarg|\bpumpe\b)/i },
  { slug: 'bdsm_and_bondage', rx: /(handschellen|fessel|peitsche|gerte|knebel|bondage|bdsm|flogger|padd(le|el)|spreiz|pranger|halsband|halsfessel|leine|klemme|klammer|nippel|zaumzeug|hog.?tie|rohrstock|nervenrad|nadelrad|bondageband|manschette|reizstrom|elektrostim|e-?stim|elektroden|restraint|handcuff|\bgag\b|whip|collar)/i },
  { slug: 'fetish_wear', rx: /(catsuit|wetlook|lack|latex|gummi|chaps|geschirr|harness|kopfmaske|augenmaske|maske|windel|fetish|gimp|\bhoods?\b)/i },
  { slug: 'sex_toys', rx: /(vibrator|vibro|\bvibes?\b|vibrations?-?ei|dildo|masturbator|fleshlight|strap.?on|umschnall|penishülle|(?<!(long|short)[ -]?)sleeve(?!less)|liebespuppe|puppe|torso|vagina|liebeskugel|bullet|sexmaschine|liebesmaschine|liebesschaukel|stimulator|sauger|pulsator|massagestab|federstab|heizstab|dilator|spekulum|g-?punkt|klitoris|sexmöbel|sexhocker|liebeskissen|sex ?toy|spielzeug|toy)/i },
  { slug: 'hygiene_and_care', rx: /(gleitgel|gleitmittel|gleitcreme|kondom|massage|\böl\b|creme|lotion|spray|\bgel\b|seife|duschgel|shampoo|reinig|enthaarung|wachs|parf(u|ü)m|pheromon|tampon|periodentasse|intimdusche|intimgel|verzögerung|stimulations|orgasmus|aphrodisiakum|kapsel|nahrungsergänzung|stimulanzien|lutscher|zucker|süßigkeit|kaugummi|essbare|desinfektion|pflege|kosmetik|lipgloss|bräunung|kühlgel|mundspray|räucherstäbchen|raumspray|lufterfrischer|kerze|lube|lubricant|condom)/i },
  { slug: 'swimwear', rx: /(bademode|bikini(?! ?(string|thong|brief|panty))|badeanzug|swim)/i },
  { slug: 'underwear_and_swimwear', rx: /(slip(?! ?dress)|(?<!draw)string(?! ?tank)|tanga|thong|pant(y|ies)|jock|boxer|unterwäsche|unterhose|\bbh\b|dessous|babydoll|neglig(é|e)|bodystocking|\bbody\b(?! ?jewel)|straps|strumpf|strümpfe|cors(age|et)|korsett|korsage|bustier|mieder|teddy|chemise|peignoir|unterrock|ouvert|\brio\b|hotpants|underwear|briefs|lingerie)/i },
  { slug: 'jewelry_and_pins', rx: /(kette|schmuck|armband|anklet|necklace|bracelet|jewel|pendant|earrings?|ohrring|\brings?\b|\bpins?\b(?!-)|brooch)/i },
  // Book-trade type labels (Paperback/Hardback/Taschenbuch/…) must resolve HERE at
  // 0.95, not fall through to Tier 2 — there `jewelry_and_pins` (\bring\b, \bchain\b)
  // and `bdsm_and_bondage` (\bgag\b, whip) are tested BEFORE books_and_art, so a
  // novel whose blurb mentions a ring gets retyped to Jewelry at 0.78.
  // `buch` already covers Taschenbuch/Hörbuch/Sachbuch by substring, but NOT the
  // umlauted plural `bücher`, which is why it is listed separately.
  { slug: 'books_and_art', rx: /(buch|bücher|gebunden|roman|belletristik|\bdvd\b|kalender|spiel|würfel|karten|book|paperback|hardback|hardcover|audiobook|ebook|calendar|poster|art ?prints?|\bzine\b|game|\bfilms?\b|\bmovies?\b)/i },
  { slug: 'apparel_and_accessories', rx: /(kleid|rock|\btops?\b|\bcami(sole)?s?\b|halter|\bcrop\b|\bbottoms\b|\btees?\b|bodysuits?|\btanks?\b|shirt|hose|leggings|shorts|overall|kimono|mantel|tunika|schürze|handschuh|socken|\bhut\b|kostüm|perücke|stulpen|hemd|gürtel|tasche|schuh|apparel|hoodie|jacket|dress|skirt)/i },
]

/** Tier 1: classify the merchant's own type label. Null when no rule fires —
 *  fall through to Tier 2 text classification. */
export function classifyMerchantType(raw: string | null | undefined): { slug: string; display: string; confidence: number } | null {
  // Underscore slugs ('cock_rings', 'pup_play') read as words.
  const s = String(raw ?? '').replace(/_/g, ' ').trim()
  if (!s || s.length > 120) return null
  for (const r of MERCHANT_TYPE_RULES) {
    if (r.rx.test(s)) return { slug: r.slug, display: DEPARTMENTS[r.slug], confidence: 0.95 }
  }
  return null
}

// Department classification rules, in precedence order (first hit wins). Adult-specific
// first, then SFW. Regexes are word-ish; ordering resolves "cock ring" vs "jewelry ring".
const DEPARTMENT_RULES: Array<{ slug: string; rx: RegExp; conf: number }> = [
  { slug: 'anal_toys', rx: /\b(butt ?plug|anal (plug|bead|hook|toy|trainer|kit)|prostate|p-?spot|analplug|analkette|analkugel|analvibrator|analdusche|prostata)\b/i, conf: 0.92 },
  { slug: 'cock_rings_and_stretchers', rx: /\b(cock ?ring|c-?ring|ball ?stretch|ball ?weight|scrotum|glans ?ring|penisring|hodenring)\b/i, conf: 0.92 },
  { slug: 'chastity', rx: /\b(chastity|cock ?cage|chastity ?cage|keyholder|keuschheit|peniskäfig)\b/i, conf: 0.92 },
  { slug: 'pumps_and_enlargement', rx: /\b(penis ?pump|cock ?pump|enlarg|girth|vacuum ?pump|penispumpe|penisvergrößerung)\b/i, conf: 0.9 },
  { slug: 'pup_and_pet_play', rx: /\b(pup ?hood|puppy ?(hood|play|mask)|pet ?play|neoprene ?hood)\b/i, conf: 0.9 },
  { slug: 'bdsm_and_bondage', rx: /\b(bdsm|bondage|restraint|handcuff|wrist ?cuff|ankle ?cuff|flogger|paddle|spank|whip|gag|ball ?gag|collar and leash|leash|impact ?play|shibari|rope ?play|nipple ?clamp|e-?stim|handschellen|fessel(n|-?set)?|peitsche|knebel|nippelklemme|spreizstange)\b/i, conf: 0.88 },
  { slug: 'fetish_wear', rx: /\b(fetish|latex (suit|gear|hood|wear)|rubber (suit|gear)|gimp|leather harness|jock harness|chest harness|puppy gear|catsuit|wetlook)\b/i, conf: 0.85 },
  { slug: 'sex_toys', rx: /\b(dildo|vibrator|masturbat|fleshlight|stroker|onahole|strap[- ]?on|sex ?toy|g-?spot|wand massager|fisting|onanism|suction cup dildo|liebeskugel|massagestab|umschnall)\b/i, conf: 0.9 },
  { slug: 'hygiene_and_care', rx: /\b(lube|lubricant|condom|douche|enema|anal ?cleaner|toy ?cleaner|intimate ?wash|wipes|deodorant|shampoo|skincare|soap|moisturiz|grooming|gleitgel|gleitmittel|kondom|massageöl)\b/i, conf: 0.82 },
  { slug: 'swimwear', rx: /\b(swimwear|swimsuit|swim ?trunk|swim ?brief|board ?short|bikini|speedo)\b/i, conf: 0.85 },
  { slug: 'underwear_and_swimwear', rx: /\b(jockstrap|jock ?strap|\bthong\b|boxer ?brief|\bbriefs?\b|underwear|lingerie|bralette|harness brief|long ?john)\b/i, conf: 0.85 },
  { slug: 'jewelry_and_pins', rx: /\b(necklace|bracelet|earring|pendant|\bbrooch\b|\bbadge\b|enamel ?pin|lapel ?pin|\bring\b|\bchain\b|cufflink|anklet)\b/i, conf: 0.78 },
  // No bare "print": garment copy says "Y2K print" / "screen print" and this rule runs
  // before apparel (measured 2026-12-25: ~367 garments filed under Books and Art).
  { slug: 'books_and_art', rx: /\b(book|novel|memoir|zine|magazine|poster|art ?print|painting|calendar|postcard|greeting ?card|comic|graphic ?novel)\b/i, conf: 0.78 },
  { slug: 'apparel_and_accessories', rx: /\b(t-?shirt|\btee\b|shirt|tank ?tops?|tanks?|cami(sole)?|jersey|crop ?top|bodysuit|halter|singlet|leggings|hoodie|sweatshirt|sweater|jumper|jacket|\bcoat\b|\bdress\b|\bskirt\b|\bpants\b|trousers|\bshorts\b|\bsocks\b|\bhat\b|\bcap\b|beanie|\bbag\b|\btote\b|backpack|keychain|lanyard|\bflag\b|\bmug\b|\bpatch\b|sticker|\bscarf\b|\bgloves\b|apparel|\bcloth)\b/i, conf: 0.7 },
]

/** Choose the canonical fine department for a product. Falls back to the existing
 *  subcategory (no evidence -> confidence 0.4) so we never blank a known bucket. */
export function classifyDepartment(input: NormalizeInput): { slug: string; display: string; confidence: number } {
  // Title first: it names the product, while descriptions mention other things
  // ("pairs with our book", "screen print"). Description only fills a title gap.
  const title = (input.title ?? '').toLowerCase()
  const full = `${title} ${input.description ?? ''}`.toLowerCase()
  for (const txt of [title, full]) {
    for (const r of DEPARTMENT_RULES) {
      if (r.rx.test(txt)) return { slug: r.slug, display: DEPARTMENTS[r.slug], confidence: r.conf }
    }
  }
  // No keyword evidence — keep the current subcategory unchanged.
  const existing = slugifySubcat(input.subcategory ?? '')
  if (existing && DEPARTMENTS[existing]) return { slug: existing, display: DEPARTMENTS[existing], confidence: 0.4 }
  if (existing) return { slug: existing, display: String(input.subcategory).trim(), confidence: 0.4 }
  return { slug: 'apparel_and_accessories', display: DEPARTMENTS['apparel_and_accessories'], confidence: 0.3 }
}

// ── Attribute aliases (raw phrase -> canonical slug). Phrase match, longest-first. ──
const MATERIAL_ALIASES: Record<string, string> = {
  'organic cotton': 'cotton', 'cotton': 'cotton',
  'faux leather': 'vegan-leather', 'vegan leather': 'vegan-leather', 'pu leather': 'vegan-leather',
  'genuine leather': 'leather', 'real leather': 'leather', 'leather': 'leather',
  'silicone': 'silicone', 'medical grade silicone': 'silicone', 'body-safe silicone': 'silicone',
  'latex': 'latex', 'rubber': 'rubber',
  'mesh': 'mesh', 'lace': 'lace', 'satin': 'satin', 'denim': 'denim', 'wool': 'wool',
  'merino wool': 'wool', 'nylon': 'nylon', 'spandex': 'spandex', 'elastane': 'spandex',
  'bamboo': 'bamboo', 'modal': 'modal',
  'stainless steel': 'stainless-steel', 'surgical steel': 'stainless-steel',
  'sterling silver': 'silver', '925 silver': 'silver', 'silver': 'silver',
  '14k gold': 'gold', '18k gold': 'gold', 'gold plated': 'gold', 'gold': 'gold',
  'glass': 'glass', 'borosilicate': 'glass', 'wood': 'wood', 'wooden': 'wood',
  'ceramic': 'ceramic', 'metal': 'metal',
  // German (53% of catalog)
  'leder': 'leather', 'kunstleder': 'vegan-leather', 'silikon': 'silicone',
  'baumwolle': 'cotton', 'spitze': 'lace', 'edelstahl': 'stainless-steel',
  'silber': 'silver', 'glas': 'glass', 'holz': 'wood', 'metall': 'metal',
  'netz': 'mesh', 'wolle': 'wool', 'keramik': 'ceramic', 'bambus': 'bamboo',
  'jeans': 'denim',
}
const OCCASION_ALIASES: Record<string, string> = {
  'pride': 'pride', 'pride month': 'pride', 'rainbow': 'pride', 'progress pride': 'pride', 'csd': 'pride',
  'drag': 'drag', 'drag queen': 'drag', 'drag king': 'drag', 'drag show': 'drag',
  'wedding': 'wedding', 'bridal': 'wedding', 'engagement': 'wedding', 'anniversary': 'wedding',
  'everyday': 'everyday', 'daily wear': 'everyday', 'casual': 'everyday',
  'festival': 'festival', 'rave': 'festival', 'party': 'party', 'clubwear': 'party', 'nightlife': 'party',
  'halloween': 'halloween', 'costume': 'halloween', 'cosplay': 'halloween',
  'gym': 'gym', 'workout': 'gym', 'activewear': 'gym', 'sport': 'gym',
  'beach': 'beach', 'poolside': 'beach', 'holiday': 'holiday', 'vacation': 'holiday',
  // German
  'hochzeit': 'wedding', 'alltag': 'everyday', 'strand': 'beach',
  'weihnachten': 'holiday', 'urlaub': 'holiday', 'fitness': 'gym',
}
const VIBE_ALIASES: Record<string, string> = {
  'minimal': 'minimal', 'minimalist': 'minimal', 'understated': 'minimal',
  'bold': 'bold', 'statement': 'bold', 'loud': 'bold',
  'vintage': 'vintage', 'retro': 'vintage', 'classic': 'vintage',
  'sporty': 'sporty', 'athletic': 'sporty',
  'cute': 'cute', 'kawaii': 'cute', 'elegant': 'elegant', 'luxury': 'elegant', 'premium': 'elegant',
  'gothic': 'gothic', 'goth': 'gothic', 'dark': 'gothic',
  'colorful': 'colorful', 'colourful': 'colorful', 'vibrant': 'colorful',
  'handmade': 'handmade', 'hand-made': 'handmade', 'handcrafted': 'handmade', 'artisan': 'handmade',
  // German
  'handgemacht': 'handmade', 'handgefertigt': 'handmade', 'sportlich': 'sporty',
  'bunt': 'colorful', 'schlicht': 'minimal', 'niedlich': 'cute',
}

const QUEER_MARKER_RX = /\b(lgbtq?|queer|\bgay\b|lesbian|sapphic|\btrans\b|transgender|nonbinary|non-binary|enby|bisexual|pride|rainbow|\bdrag\b|two-?spirit|genderqueer|pansexual|asexual)\b/i

function escapeRx(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Find controlled-vocab attribute slugs literally present in `txt`. Default-reject.
 *  Longest phrases match first and consume their span, so "faux leather" -> vegan-leather
 *  does NOT also fire the substring "leather" -> leather. */
function extractAttribute(
  txt: string,
  aliases: Record<string, string>,
  vocab: Set<string>,
): string[] {
  const found = new Set<string>()
  let work = txt
  const phrases = Object.keys(aliases).sort((a, b) => b.length - a.length)
  for (const phrase of phrases) {
    const slug = aliases[phrase]
    if (!vocab.has(slug)) continue // vocab is authoritative — alias may point at a non-seeded slug
    const rx = new RegExp(`(^|[^a-z])(${escapeRx(phrase)})([^a-z]|$)`, 'ig')
    if (rx.test(work)) {
      found.add(slug)
      // Blank out matched occurrences so shorter overlapping phrases can't re-match.
      work = work.replace(new RegExp(`(^|[^a-z])(${escapeRx(phrase)})([^a-z]|$)`, 'ig'), '$1 $3')
    }
  }
  return [...found].sort()
}

/** @deprecated Legacy diagnostic only. Do not persist this score; use the shared relevance policy classifiers. */
export function scoreRelevance(input: NormalizeInput): number {
  const txt = `${input.title ?? ''} ${input.description ?? ''} ${input.brand ?? ''}`
  let s = 0.6
  if ((input.communityOwnedTags ?? []).length) s += 0.2
  if (QUEER_MARKER_RX.test(txt)) s += 0.2
  return Math.max(0, Math.min(1, Math.round(s * 100) / 100))
}

/** Full per-product re-classification. Pure given a loaded vocab. */
export function normalizeMarketplaceProduct(input: NormalizeInput, vocab: AttributeVocab): NormalizeResult {
  const txt = `${input.title ?? ''} ${input.description ?? ''}`.toLowerCase()
  const dept = classifyDepartment(input)
  return {
    department: dept.display,
    departmentSlug: dept.slug,
    departmentConfidence: dept.confidence,
    attributes: {
      material: extractAttribute(txt, MATERIAL_ALIASES, vocab.material),
      occasion: extractAttribute(txt, OCCASION_ALIASES, vocab.occasion),
      vibe: extractAttribute(txt, VIBE_ALIASES, vocab.vibe),
    },
    relevance: scoreRelevance(input),
    dropped: [],
  }
}

// Attribute tag slugs are namespaced in unified_tags to avoid colliding with the many
// existing global tags (drag, leather, pride, festival…). The normalizer works in BARE
// slugs (cotton, pride, minimal); storage adds/strips the per-kind prefix.
const ATTRIBUTE_PREFIX: Record<AttributeKind, string> = {
  material: 'mat-',
  occasion: 'occ-',
  vibe: 'vibe-',
}

/** Full namespaced unified_tags slug for a bare attribute slug. */
export function attributeSlug(kind: AttributeKind, bare: string): string {
  return `${ATTRIBUTE_PREFIX[kind]}${bare}`
}

function stripPrefix(kind: AttributeKind, slug: string): string {
  const p = ATTRIBUTE_PREFIX[kind]
  return slug.startsWith(p) ? slug.slice(p.length) : slug
}

/** Build a vocab object from raw unified_tags rows (bare or namespaced slug — testable).
 *  Kind resolves from the slug PREFIX first — `category` is trigger-derived from the
 *  glossary tree since the tag-category consolidation (20260919100000) and no longer
 *  says 'material'/'occasion'/'vibe' on prod; it survives only as a fallback for
 *  bare-slug test fixtures. */
export function buildAttributeVocab(rows: Array<{ slug: string; category?: string | null }>): AttributeVocab {
  const v: AttributeVocab = { material: new Set(), occasion: new Set(), vibe: new Set() }
  for (const r of rows) {
    if (!r?.slug) continue
    if (r.slug.startsWith(ATTRIBUTE_PREFIX.material)) v.material.add(stripPrefix('material', r.slug))
    else if (r.slug.startsWith(ATTRIBUTE_PREFIX.occasion)) v.occasion.add(stripPrefix('occasion', r.slug))
    else if (r.slug.startsWith(ATTRIBUTE_PREFIX.vibe)) v.vibe.add(stripPrefix('vibe', r.slug))
    else if (r.category === 'material') v.material.add(r.slug)
    else if (r.category === 'occasion') v.occasion.add(r.slug)
    else if (r.category === 'vibe') v.vibe.add(r.slug)
  }
  return v
}

export interface AttributeTagRow {
  id: string
  slug: string
  status: string
  merged_into_id: string | null
}

/** Resolve namespaced attribute slugs to the tag id they should be assigned as.
 *  A merged attribute tag (occ-pride -> news-pride, occ-drag -> drag, …) points at its
 *  live merge target instead of dropping out of the vocabulary: six of ten occasion
 *  terms were merged into global tags and the engine had silently stopped assigning
 *  them. `rows` must include every merge target reachable from the attribute rows.
 *  A chain that never reaches an active tag (or loops) resolves to nothing. */
export function resolveAttributeTags(rows: AttributeTagRow[]): Map<string, string> {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const out = new Map<string, string>()
  for (const r of rows) {
    if (!/^(mat|occ|vibe)-/.test(r.slug)) continue
    let cur: AttributeTagRow | undefined = r
    for (let hop = 0; cur && cur.status !== 'active' && hop < 5; hop++) {
      cur = cur.status === 'merged' && cur.merged_into_id ? byId.get(cur.merged_into_id) : undefined
    }
    if (cur?.status === 'active') out.set(r.slug, cur.id)
  }
  return out
}

/** Load the attribute vocabulary AND the slug -> assignable tag id map in one pass.
 *  Prefix-keyed: the category-keyed load matched ZERO rows after the tag-category
 *  consolidation rewrote `category` (measured 2026-08-23 — the engine was silently
 *  running on an empty vocabulary). */
export async function loadAttributeTags(
  supabase: SupabaseClient,
): Promise<{ vocab: AttributeVocab; tagIdBySlug: Map<string, string> }> {
  const cols = 'id, slug, status, merged_into_id'
  const { data, error } = await supabase
    .from('unified_tags')
    .select(cols)
    .or('slug.like.mat-%,slug.like.occ-%,slug.like.vibe-%')
    .in('status', ['active', 'merged'])
  if (error) throw new Error(`loadAttributeTags: ${error.message}`)
  const rows = (data ?? []) as AttributeTagRow[]
  // Fetch merge targets (and their targets) — bounded hops.
  const seen = new Set(rows.map((r) => r.id))
  let pending = rows.filter((r) => r.status === 'merged' && r.merged_into_id && !seen.has(r.merged_into_id))
    .map((r) => r.merged_into_id as string)
  for (let hop = 0; pending.length && hop < 5; hop++) {
    const { data: t, error: tErr } = await supabase.from('unified_tags').select(cols).in('id', [...new Set(pending)])
    if (tErr) throw new Error(`loadAttributeTags targets: ${tErr.message}`)
    const fresh = ((t ?? []) as AttributeTagRow[]).filter((r) => !seen.has(r.id))
    fresh.forEach((r) => { seen.add(r.id); rows.push(r) })
    pending = fresh.filter((r) => r.status === 'merged' && r.merged_into_id && !seen.has(r.merged_into_id))
      .map((r) => r.merged_into_id as string)
  }
  const tagIdBySlug = resolveAttributeTags(rows)
  return { vocab: buildAttributeVocab([...tagIdBySlug.keys()].map((slug) => ({ slug }))), tagIdBySlug }
}

/** What the tag engine may do with a proposed department.
 *  `subcategory` feeds the v4 taxonomy trigger, which reads the raw merchant label as
 *  evidence: rewriting it to a coarse department erased the fine category on 31% of a
 *  2,000-product sample (2026-12-25) while changing department on 0.2%. So the engine
 *  only acts on a labelled product when that RAISES the content rating.
 *
 *  It never lowers a rating. The database keeps the rating when only the category
 *  changes (marketplace_listings_content_rating), so an empty label can always be filled,
 *  and a merchant's own product type that names a milder category is a proposal about the
 *  CATEGORY. A text guess that would lower is dropped: "dress" in a title says nothing
 *  about latex (29 such proposals on 2026-12-27). */
export function subcategoryAction(
  currentRank: number, candidateRank: number, hasLabel = true, merchantEvidence = false,
): 'apply' | 'gate' | 'skip' {
  if (!hasLabel) return 'apply' // nothing to erase: fill the empty label
  if (candidateRank < currentRank) return merchantEvidence ? 'gate' : 'skip'
  if (candidateRank > currentRank) return 'apply'
  return 'skip'
}

/** Does the product's own department (v4 taxonomy or a human review) support this
 *  rating? The tag engine's department classifier misfires on single words ("Brief
 *  Life" -> underwear, "Muzzle Up" -> pup play), so a rating raise its department does
 *  not support goes to review instead of being applied. Mirrors the rule in
 *  99991798450242_marketplace_rating_floor_review.sql. */
export function departmentSupportsRating(department: string | null | undefined, rating: string): boolean {
  if (department === 'bdsm_fetish' || department === 'intimacy') return true
  if (department === 'underwear' || department === 'swimwear') return rating === 'sfw' || rating === 'suggestive'
  return rating === 'sfw'
}

/** Rank of a stored content_rating. Compare a candidate against THIS, not against
 *  contentTierRank(): that TS mirror has fewer keywords than marketplace_content_rating(),
 *  underrates the current product and so saw a "rise" on 10 of 41 relabels where the
 *  real rating did not move (2026-12-25 22:20 .. 2026-12-26 02:20). */
export function ratingRank(rating: string | null | undefined): number {
  const i = ['sfw', 'suggestive', 'adult', 'explicit'].indexOf(rating ?? '')
  return i < 0 ? 1 : i + 1
}

/** Tier rank mirroring marketplace_content_rating() — for the edge fn's downgrade gate. */
export function contentTierRank(subcategorySlug: string, title?: string | null, description?: string | null): number {
  const slug = slugifySubcat(subcategorySlug)
  const txt = `${title ?? ''} ${description ?? ''}`.toLowerCase()
  const base =
    ['sex_toys', 'anal_toys', 'cock_rings_and_stretchers', 'pumps_and_enlargement', 'chastity', 'bdsm_and_bondage', 'pup_and_pet_play'].includes(slug) ? 4 :
    ['fetish_wear', 'fetish_gear'].includes(slug) ? 3 :
    ['underwear_and_swimwear', 'underwear', 'swimwear'].includes(slug) ? 2 : 1
  const kw =
    /(dildo|butt ?plug|vibrator|cock ?ring|ball ?stretch|chastity|bondage|\bbdsm\b|fisting|prostate|masturbat|fleshlight|strap[- ]?on|anal (plug|bead|douche|hook)|nipple clamp|urethral|e-?stim|stroker)/.test(txt) ? 4 :
    /(fetish|leather harness|pup hood|puppy hood|\blube\b|lubricant|enema|latex (gear|suit)|rubber (gear|suit)|erotic|\bkink\b)/.test(txt) ? 3 :
    /(jockstrap|jock strap|\bthong\b|lingerie|harness|\bsexy\b)/.test(txt) ? 2 : 1
  return Math.max(base, kw)
}
