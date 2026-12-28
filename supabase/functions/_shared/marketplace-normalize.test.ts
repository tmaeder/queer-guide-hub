// Run with: cd supabase/functions && deno test _shared/marketplace-normalize.test.ts
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import {
  buildAttributeVocab,
  classifyDepartment,
  classifyMerchantType,
  contentTierRank,
  normalizeMarketplaceProduct,
  resolveAttributeTags,
  subcategoryAction,
  ratingRank,
  departmentSupportsRating,
  scoreRelevance,
  slugifySubcat,
} from './marketplace-normalize.ts'

const vocab = buildAttributeVocab([
  { slug: 'cotton', category: 'material' },
  { slug: 'leather', category: 'material' },
  { slug: 'vegan-leather', category: 'material' },
  { slug: 'silicone', category: 'material' },
  { slug: 'stainless-steel', category: 'material' },
  { slug: 'silver', category: 'material' },
  { slug: 'pride', category: 'occasion' },
  { slug: 'drag', category: 'occasion' },
  { slug: 'wedding', category: 'occasion' },
  { slug: 'gym', category: 'occasion' },
  { slug: 'minimal', category: 'vibe' },
  { slug: 'handmade', category: 'vibe' },
])

Deno.test('slugifySubcat normalizes spacing/case/punctuation', () => {
  assertEquals(slugifySubcat('Sex Toys'), 'sex_toys')
  assertEquals(slugifySubcat('Cock Rings and Stretchers'), 'cock_rings_and_stretchers')
  assertEquals(slugifySubcat('Apparel and Accessories'), 'apparel_and_accessories')
})

Deno.test('classifyDepartment: adult keywords win and are specific', () => {
  assertEquals(classifyDepartment({ title: 'Silicone Butt Plug Kit' }).slug, 'anal_toys')
  assertEquals(classifyDepartment({ title: 'Stainless Steel Cock Ring' }).slug, 'cock_rings_and_stretchers')
  assertEquals(classifyDepartment({ title: 'Leather Bondage Restraint Set' }).slug, 'bdsm_and_bondage')
  assertEquals(classifyDepartment({ title: 'Realistic Dildo 7 inch' }).slug, 'sex_toys')
  assertEquals(classifyDepartment({ title: 'Neoprene Pup Hood' }).slug, 'pup_and_pet_play')
  assertEquals(classifyDepartment({ title: 'Latex Fetish Suit' }).slug, 'fetish_wear')
  assertEquals(classifyDepartment({ title: 'Chastity Cage' }).slug, 'chastity')
})

Deno.test('classifyDepartment: SFW buckets + ring disambiguation', () => {
  assertEquals(classifyDepartment({ title: 'Cotton Pride T-Shirt' }).slug, 'apparel_and_accessories')
  assertEquals(classifyDepartment({ title: 'Mens Jockstrap Brief' }).slug, 'underwear_and_swimwear')
  assertEquals(classifyDepartment({ title: 'Swim Trunks Bikini' }).slug, 'swimwear')
  // "ring" alone (not cock ring) -> jewelry
  assertEquals(classifyDepartment({ title: 'Sterling Silver Pride Ring' }).slug, 'jewelry_and_pins')
  assertEquals(classifyDepartment({ title: 'Queer Poetry Book' }).slug, 'books_and_art')
  assertEquals(classifyDepartment({ title: 'Intimate Wash Lube' }).slug, 'hygiene_and_care')
})

Deno.test('classifyDepartment: no evidence keeps existing subcategory at low confidence', () => {
  const r = classifyDepartment({ title: 'Mystery Item', subcategory: 'Jewelry and Pins' })
  assertEquals(r.slug, 'jewelry_and_pins')
  assertEquals(r.confidence < 0.5, true)
})

Deno.test('attributes: only literal vocab terms, default-reject', () => {
  const r = normalizeMarketplaceProduct(
    { title: 'Handmade Sterling Silver Pride Ring', description: 'Minimal organic cotton pouch included. Random noise words.' },
    vocab,
  )
  assertEquals(r.attributes.material, ['cotton', 'silver'])
  assertEquals(r.attributes.occasion, ['pride'])
  assertEquals(r.attributes.vibe, ['handmade', 'minimal'])
})

Deno.test('attributes: alias collapses (faux leather -> vegan-leather, not leather)', () => {
  const r = normalizeMarketplaceProduct({ title: 'Faux Leather Harness' }, vocab)
  assertEquals(r.attributes.material, ['vegan-leather'])
})

Deno.test('scoreRelevance: ownership + queer markers raise score above flat baseline', () => {
  assertEquals(scoreRelevance({ title: 'Plain mug' }), 0.6)
  assertEquals(scoreRelevance({ title: 'Pride flag', communityOwnedTags: ['queer_owned'] }), 1)
  assertEquals(scoreRelevance({ title: 'Rainbow socks' }) > 0.6, true)
})

Deno.test('classifyMerchantType: German merchant labels map to canonical departments', () => {
  assertEquals(classifyMerchantType('Vibratoren')?.slug, 'sex_toys')
  assertEquals(classifyMerchantType('Gleitgel')?.slug, 'hygiene_and_care')
  assertEquals(classifyMerchantType('Analplugs')?.slug, 'anal_toys')
  assertEquals(classifyMerchantType('Kleid')?.slug, 'apparel_and_accessories')
  assertEquals(classifyMerchantType('Handschellen')?.slug, 'bdsm_and_bondage')
  assertEquals(classifyMerchantType('Penisring')?.slug, 'cock_rings_and_stretchers')
  assertEquals(classifyMerchantType('Peniskäfig')?.slug, 'chastity')
  assertEquals(classifyMerchantType('Jockstraps')?.slug, 'underwear_and_swimwear')
  assertEquals(classifyMerchantType('Halsketten')?.slug, 'jewelry_and_pins')
  assertEquals(classifyMerchantType('Catsuit')?.slug, 'fetish_wear')
  assertEquals(classifyMerchantType('Kondome')?.slug, 'hygiene_and_care')
  assertEquals(classifyMerchantType('Penispumpe')?.slug, 'pumps_and_enlargement')
  assertEquals(classifyMerchantType('Bademode')?.slug, 'swimwear')
  assertEquals(classifyMerchantType('Pin-up Kalender')?.slug, 'books_and_art')
})

Deno.test('classifyMerchantType: precedence resolves compound German labels', () => {
  assertEquals(classifyMerchantType('Analkugelkette')?.slug, 'anal_toys')      // not jewelry via Kette
  assertEquals(classifyMerchantType('Nippelklemmen')?.slug, 'bdsm_and_bondage') // not jewelry
  assertEquals(classifyMerchantType('Straps-Kleid')?.slug, 'underwear_and_swimwear') // lingerie, not apparel
  assertEquals(classifyMerchantType('Lack-Hose')?.slug, 'fetish_wear')          // wetlook, not apparel
  assertEquals(classifyMerchantType('Strumpfhose')?.slug, 'underwear_and_swimwear')
  assertEquals(classifyMerchantType('Halsband')?.slug, 'bdsm_and_bondage')      // collar, not necklace
})

// Book-trade type labels must resolve at Tier 1 (0.95). If they fall through to
// Tier 2, `jewelry_and_pins` (\bring\b, \bchain\b) and `bdsm_and_bondage`
// (\bgag\b, whip) are tested BEFORE books_and_art, so a novel whose blurb happens
// to mention a ring is retyped to Jewelry at 0.78 and leaves department books_art.
Deno.test('classifyMerchantType: book-trade labels resolve to books_and_art', () => {
  assertEquals(classifyMerchantType('Paperback')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Hardback')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Hardcover')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Taschenbuch')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Hörbuch')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Sachbuch')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Bücher')?.slug, 'books_and_art')   // umlaut plural: `buch` does NOT match
  assertEquals(classifyMerchantType('Roman')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Belletristik')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Gebundene Ausgabe')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('eBook')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Audiobook')?.slug, 'books_and_art')
  assertEquals(classifyMerchantType('Paperback')?.confidence, 0.95)
})

// The adult rules deliberately outrank books — a book-shaped label that also
// names an adult category keeps the adult bucket (content_rating depends on it).
Deno.test('classifyMerchantType: adult labels still outrank the widened books rule', () => {
  assertEquals(classifyMerchantType('Spielzeug')?.slug, 'sex_toys')      // not books via `spiel`
  assertEquals(classifyMerchantType('Analbuch')?.slug, 'anal_toys')
})

Deno.test('classifyMerchantType: no signal -> null (falls through to text tier)', () => {
  assertEquals(classifyMerchantType('Sonderposten'), null)
  assertEquals(classifyMerchantType(''), null)
  assertEquals(classifyMerchantType(null), null)
})

Deno.test('attributes: German aliases map to canonical slugs', () => {
  const r = normalizeMarketplaceProduct(
    { title: 'Harness aus Leder', description: 'Handgefertigt, mit Edelstahl-Details für die Hochzeit.' },
    vocab,
  )
  assertEquals(r.attributes.material, ['leather', 'stainless-steel'])
  assertEquals(r.attributes.occasion, ['wedding'])
  assertEquals(r.attributes.vibe, ['handmade'])
})

Deno.test('contentTierRank mirrors SQL rating tiers', () => {
  assertEquals(contentTierRank('sex_toys', 'Dildo'), 4)
  assertEquals(contentTierRank('fetish_wear', 'Latex'), 3)
  assertEquals(contentTierRank('underwear_and_swimwear', 'Briefs'), 2)
  assertEquals(contentTierRank('apparel_and_accessories', 'Cotton tee'), 1)
  // keyword escalation overrides a SFW department slug
  assertEquals(contentTierRank('apparel_and_accessories', 'Strap-on harness dildo'), 4)
})

Deno.test('resolveAttributeTags: merged attribute tags resolve to their live target', () => {
  const m = resolveAttributeTags([
    { id: 'a', slug: 'mat-cotton', status: 'active', merged_into_id: null },
    { id: 'b', slug: 'occ-pride', status: 'merged', merged_into_id: 'c' },
    { id: 'c', slug: 'news-pride', status: 'active', merged_into_id: null },
    { id: 'd', slug: 'occ-drag', status: 'merged', merged_into_id: 'e' },
    { id: 'e', slug: 'drag-old', status: 'merged', merged_into_id: 'f' },
    { id: 'f', slug: 'drag', status: 'active', merged_into_id: null },
    { id: 'g', slug: 'occ-gone', status: 'merged', merged_into_id: 'h' },
    { id: 'h', slug: 'dead', status: 'deprecated', merged_into_id: null },
    { id: 'i', slug: 'vibe-loop', status: 'merged', merged_into_id: 'i' },
  ])
  assertEquals(m.get('mat-cotton'), 'a')
  assertEquals(m.get('occ-pride'), 'c')
  assertEquals(m.get('occ-drag'), 'f')
  assertEquals(m.has('occ-gone'), false)
  assertEquals(m.has('vibe-loop'), false)
  assertEquals(m.has('news-pride'), false) // non-attribute rows are targets only
})

Deno.test('classifyDepartment: garments stay apparel; title beats description', () => {
  // Real titles the 2026-12-25 run filed under Books and Art.
  assertEquals(classifyDepartment({ title: 'Solid & Mesh Tanktop - White', description: 'Screen print on the back.' }).slug, 'apparel_and_accessories')
  assertEquals(classifyDepartment({ title: 'Bisexual Flame Pride Y2K Print Halter Deep V Neck Cami' }).slug, 'apparel_and_accessories')
  assertEquals(classifyDepartment({ title: "'94 Tokyo Athletic Club + Ceremony home jersey", description: 'Inspired by the book.' }).slug, 'apparel_and_accessories')
  assertEquals(classifyDepartment({ title: 'Fellow Creatures - Signed Copy', description: 'A novel about grief.' }).slug, 'books_and_art')
  assertEquals(classifyDepartment({ title: 'Rainbow Art Print A3' }).slug, 'books_and_art')
})

Deno.test('classifyMerchantType: raw merchant labels seen on prod (2026-12-25)', () => {
  const d = (l: string) => classifyMerchantType(l)?.slug ?? null
  assertEquals(d('cock_rings'), 'cock_rings_and_stretchers')
  assertEquals(d('pup_play'), 'pup_and_pet_play')
  assertEquals(d('hoods_masks'), 'fetish_wear')
  assertEquals(d('Tops'), 'apparel_and_accessories')
  assertEquals(d('Bottoms'), 'apparel_and_accessories')
  assertEquals(d('Pride > Baby Tees'), 'apparel_and_accessories')
  assertEquals(d('Bodysuits'), 'apparel_and_accessories')
  assertEquals(d('Earrings'), 'jewelry_and_pins')
  assertEquals(d('Rings'), 'jewelry_and_pins')
  assertEquals(d('Cock Ring'), 'cock_rings_and_stretchers')
  assertEquals(d('Film'), 'books_and_art')
  // "Pants" is trousers at mr-riegillio/bigbudpress; must not become underwear.
  assertEquals(d('Pants') === 'underwear_and_swimwear', false)
  assertEquals(d('Hotpants'), 'underwear_and_swimwear')
  assertEquals(d('Pride > Print > Print Cami'), 'apparel_and_accessories')
  assertEquals(d('Pride > Print > Print Mini Skirt'), 'apparel_and_accessories')
  assertEquals(d('Adult Art Prints'), 'books_and_art')
  assertEquals(d('Pride > Print > Satin Slip Dress'), 'apparel_and_accessories')
  assertEquals(d('Slip'), 'underwear_and_swimwear')
  assertEquals(d('Pride > Panties > Bikini String Thong'), 'underwear_and_swimwear')
  assertEquals(d('Bikini'), 'swimwear')
  assertEquals(d('String Tank'), 'apparel_and_accessories')
  assertEquals(d('Body Jewelry'), 'jewelry_and_pins')
  assertEquals(d('Pride > Mesh > Mesh Long Sleeve Crop Top'), 'apparel_and_accessories')
  assertEquals(d('Penis Sleeve'), 'sex_toys')
  assertEquals(d('Sleeveless Crop'), 'apparel_and_accessories')
  assertEquals(d('Short-Sleeve Button-Up Shirt'), 'apparel_and_accessories')
  assertEquals(d('Panty vibe'), 'sex_toys')
  assertEquals(d('Pride > Shorts > Drawstring Mini Shorts'), 'apparel_and_accessories')
  // "hood" must not catch "hoodie".
  assertEquals(d('Hoodie'), 'apparel_and_accessories')
})

Deno.test('subcategoryAction: write only when the content rating rises', () => {
  assertEquals(subcategoryAction(1, 4), 'apply')  // apparel -> sex toys: stricter gating
  assertEquals(subcategoryAction(2, 2), 'skip')   // same rank: keep the merchant label
  assertEquals(subcategoryAction(4, 1), 'skip')   // text alone never lowers
  assertEquals(subcategoryAction(4, 1, true, true), 'gate') // merchant type: category proposal
})

Deno.test('marketplace-tag-backfill writes subcategory only through subcategoryAction', async () => {
  const src = await Deno.readTextFile(new URL('../marketplace-tag-backfill/index.ts', import.meta.url))
  const writes = src.match(/nextSubcategory = (?!null)/g) ?? []
  assertEquals(writes.length, 2)
  assertEquals(/\} else if \(action === 'apply'\) \{\s*nextSubcategory = candidate\.display/.test(src), true)
  assertEquals(/aiAction === 'apply' && \(ai\.confidence \?\? 0\) >= AUTO_APPLY_CONFIDENCE\) \{\s*nextSubcategory = DISPLAY/.test(src), true)
})

Deno.test('subcategoryAction: fills an empty label; ratingRank reads the stored rating', () => {
  assertEquals(subcategoryAction(1, 1, false), 'apply')
  assertEquals(subcategoryAction(4, 1, false), 'apply') // the DB keeps the rating
  assertEquals(ratingRank('explicit'), 4)
  assertEquals(ratingRank('sfw'), 1)
  assertEquals(ratingRank(null), 1)
  // "bondage" label on an explicit product -> BDSM and Bondage (rank 4): no rise, keep the label.
  assertEquals(subcategoryAction(Math.max(ratingRank('explicit'), 1), 4), 'skip')
})

Deno.test('marketplace-tag-backfill raises the rating via content_rating_floor when a label exists', async () => {
  const src = await Deno.readTextFile(new URL('../marketplace-tag-backfill/index.ts', import.meta.url))
  assertEquals(/if \(hasLabel && departmentSupportsRating\(department, floor\)\) update\.content_rating_floor = floor/.test(src), true)
  // A raise the department does not support becomes a review proposal, never a write.
  assertEquals(/else if \(hasLabel\) \{[\s\S]{0,200}floorProposals\.push\(\{\s*field: FLOOR_FIELD/.test(src), true)
  assertEquals((src.match(/update\.subcategory = /g) ?? []).length, 1)
})

Deno.test('marketplace-tag-backfill queues only merchant evidence, never a lower rating', async () => {
  const src = await Deno.readTextFile(new URL('../marketplace-tag-backfill/index.ts', import.meta.url))
  assertEquals((src.match(/gatedProposals\.push\(/g) ?? []).length, 1)
  assertEquals(/from_rating|to_rank/.test(src), false)
  assertEquals(src.includes('subcategoryAction(currentRank, candidateRank, hasLabel, !!tier1)'), true)
})

Deno.test('departmentSupportsRating: only departments that fit the raise apply it directly', () => {
  assertEquals(departmentSupportsRating('bdsm_fetish', 'explicit'), true)
  assertEquals(departmentSupportsRating('intimacy', 'adult'), true)
  assertEquals(departmentSupportsRating('underwear', 'suggestive'), true)
  assertEquals(departmentSupportsRating('underwear', 'explicit'), false)
  assertEquals(departmentSupportsRating('books_art', 'suggestive'), false) // "Brief Life" memoir
  assertEquals(departmentSupportsRating('apparel', 'explicit'), false)     // "Muzzle Up Athletic Short"
  assertEquals(departmentSupportsRating(null, 'adult'), false)
})
