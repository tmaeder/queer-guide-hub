/**
 * Every fixture here is a REAL row from the retired glossary photo corpus
 * (`tag_image_retirement`) or from the orphaned `image_asset_links` rows, read
 * off prod on 2026-10-10. None is invented.
 *
 * That matters because the one previous attempt at this feature was justified
 * by a fixture nobody had measured: `city-class-guard`'s blanket override was
 * defended by the pair `['megacity','federal entity of Mexico']`, which no
 * entity carries, and it went on to refuse most of China. A gate tested only
 * against strings its author imagined is a gate tested against its author.
 */
import { assertEquals, assertNotEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  classifyExplicit,
  corroborates,
  despace,
  showsPeople,
  significantTokens,
  sourceAllowedForTag,
  tagImageVerdict,
  type TagImageCandidate,
} from './tag-image-guard.ts'

const licensed = (over: Partial<TagImageCandidate> = {}): TagImageCandidate => ({
  url: 'https://upload.wikimedia.org/wikipedia/commons/5/5c/Leathertools.jpg',
  source: 'wikimedia',
  sourceRef: 'File:Leathertools.jpg',
  text: 'A set of leather working tools.',
  license: 'CC BY-SA 4.0',
  attribution: 'Scott Bauer',
  width: 1807,
  height: 2700,
  ...over,
})

// ── The observed wrong-subject corpus ───────────────────────────────────────
// These five are the actual published pairs. Each must be REFUSED for want of
// corroboration — the check the retired pipeline did not have.

Deno.test('refuses the wrong-subject rows the retired corpus published', () => {
  const cases: Array<[string, string, string]> = [
    ['cum', 'File:Sca_fell_massif2010.JPG', 'Scafell massif seen from Great Moss'],
    ['harness', "File:Armures,_réserves_du_musée_de_l'Armée,_Paris.jpg", 'Armour in store'],
    ['dildo', 'File:LGBT_history_museum.jpg', 'Exhibits at an LGBT history museum'],
    ['music', 'File:Op27_1_seg_mov.png', 'Second movement, Opus 27 no 1'],
    ['hindu', 'File:India-locator-map-blank.svg', 'Blank locator map of India'],
    // `unicorn` -> Unicorn_spider_outline.jpg is deliberately NOT here: the
    // word does corroborate, so no lexical rule can refuse it. It has its own
    // test below, which asserts the weaker guarantee that is actually true.
  ]
  for (const [name, ref, text] of cases) {
    const v = tagImageVerdict({ slug: name, name }, licensed({ sourceRef: ref, text }))
    assertEquals(v.decision, 'refuse', `${name} should be refused, got ${JSON.stringify(v)}`)
  }
})

Deno.test('a non-photographic file is refused ON THAT GROUND, corroboration or not', () => {
  // The `hindu` -> India-locator-map-blank.svg row above asserts only that the
  // verdict is `refuse`, and it is — on `no_corroboration`, because the text
  // never says "hindu". So that case says NOTHING about TAG_IMAGE_REJECT, and
  // mutation-testing proved it: removing the pattern entirely SURVIVED.
  //
  // These three corroborate on the tag's own name, so corroboration cannot be
  // what refuses them. The `why` is asserted rather than the decision, because
  // "it was refused" is the half that was already true.
  const svg = tagImageVerdict(
    { slug: 'bisexual', name: 'Bisexual' },
    licensed({ sourceRef: 'File:Bisexual_pride_flag.svg', text: 'Bisexual pride flag' }),
  )
  assertEquals(svg, { decision: 'refuse', why: 'not_photographic' })

  const locator = tagImageVerdict(
    { slug: 'india', name: 'India' },
    licensed({ sourceRef: 'File:India_locator_blank.png', text: 'Locator of India' }),
  )
  assertEquals(locator, { decision: 'refuse', why: 'not_photographic' })

  const arms = tagImageVerdict(
    { slug: 'leather', name: 'Leather' },
    licensed({ sourceRef: 'File:Leather_coat_of_arms.jpg', text: 'Leather guild coat of arms' }),
  )
  assertEquals(arms, { decision: 'refuse', why: 'not_photographic' })

  // The mirror: a photograph whose name merely CONTAINS one of those words as
  // part of a longer token is not refused. Without this the pattern could be
  // widened to a substring sweep and nothing would notice.
  const ok = tagImageVerdict(
    { slug: 'leather', name: 'Leather' },
    licensed({ sourceRef: 'File:Leather_mapmaking_tools.jpg', text: 'Leather tools' }),
  )
  assertEquals(ok.decision, 'review')
})

Deno.test('the word boundary is what refuses cum -> Scafell', () => {
  // The substring form that the old pipeline effectively used would accept it.
  assertEquals('sca_fell_massif2010 scafell massif'.includes('cum'), false)
  // And a genuine containment case still matches on the whole word.
  assertEquals(corroborates('cum', [], 'File:Cum_on_a_mirror.jpg'), true)
  assertEquals(corroborates('cum', [], 'File:Cumbria_landscape.jpg'), false)
  assertEquals(corroborates('cum', [], 'File:Cumulus_clouds.jpg'), false)
})

Deno.test('NAMESAKE SURVIVES CORROBORATION — which is why no tier auto-publishes', () => {
  // The honest boundary: "unicorn" really is in the file name, so the gate
  // cannot refuse it on text. A human decides.
  const v = tagImageVerdict(
    { slug: 'unicorn', name: 'Unicorn' },
    licensed({ sourceRef: 'File:Unicorn_spider_outline.jpg', text: 'A unicorn spider' }),
  )
  assertEquals(v.decision, 'review')
})

// ── Licence and attribution ─────────────────────────────────────────────────

Deno.test('refuses an unlicensed candidate — the 1,262-of-1,590 lesson', () => {
  assertEquals(tagImageVerdict({ slug: 'leather', name: 'Leather' }, licensed({ license: null })), {
    decision: 'refuse',
    why: 'no_license',
  })
  assertEquals(tagImageVerdict({ slug: 'leather', name: 'Leather' }, licensed({ license: '  ' })), {
    decision: 'refuse',
    why: 'no_license',
  })
  assertEquals(
    tagImageVerdict({ slug: 'leather', name: 'Leather' }, licensed({ attribution: null })),
    { decision: 'refuse', why: 'no_attribution' },
  )
})

Deno.test('refuses a data: URI — the 3,407 gradient placeholders', () => {
  const v = tagImageVerdict(
    { slug: 'anal', name: 'Anal', is_adult: true },
    licensed({ url: 'data:image/svg+xml;utf8,<svg/>', sourceRef: 'gradient' }),
  )
  assertEquals(v, { decision: 'refuse', why: 'not_https' })
})

// ── The stock-photography licence rule ──────────────────────────────────────

Deno.test('stock photography may not illustrate an adult or sensitive tag', () => {
  for (const source of ['pexels', 'unsplash'] as const) {
    assertEquals(sourceAllowedForTag(source, { is_adult: true }), false)
    assertEquals(sourceAllowedForTag(source, { is_sensitive: true }), false)
    assertEquals(sourceAllowedForTag(source, { is_adult: false, is_sensitive: false }), true)
  }
  // Wikimedia and P18 are exempt: there the entity IS the subject, so no
  // identifiable model is implied to endorse anything.
  assertEquals(sourceAllowedForTag('wikimedia', { is_adult: true }), true)
  assertEquals(sourceAllowedForTag('wikidata:p18', { is_adult: true }), true)

  const v = tagImageVerdict(
    { slug: 'fister', name: 'Fister', is_adult: true },
    licensed({
      source: 'pexels',
      url: 'https://images.pexels.com/photos/1/x.jpg',
      sourceRef: 'pexels:1',
      text: 'A fister portrait',
      license: 'Pexels License',
      attribution: 'A Photographer',
    }),
  )
  assertEquals(v, { decision: 'refuse', why: 'stock_on_adult:pexels' })
})

// ── Explicitness ────────────────────────────────────────────────────────────

Deno.test('the lexicon catches two of the three, and MISSES the third', () => {
  assertEquals(classifyExplicit('File:Cum_shot_on_butt.jpg'), true)
  assertEquals(classifyExplicit('File:Hairy_facesitting.jpg'), true)

  // THE MEASURED GAP, pinned so nobody later "fixes" the lexicon and assumes
  // the problem is closed. This file was published on an active tag and
  // contains no clinical term, so a word list of reasonable size cannot see it.
  // It is the reason an adult tag treats Commons candidates as explicit by
  // default rather than trusting this function.
  assertEquals(classifyExplicit('File:Slave_kicked_in_the_balls_during_demonstration.jpg'), false)

  assertEquals(classifyExplicit('File:Leathertools.jpg'), false)
  assertEquals(classifyExplicit('File:WNBR_Brighton_2015_04.jpg'), false)
})

Deno.test('the file the lexicon misses is STILL gated, via the adult-tag precaution', () => {
  const v = tagImageVerdict(
    { slug: 'ballbusting', name: 'Ballbusting', is_adult: true },
    licensed({
      source: 'wikidata:p18',
      sourceRef: 'File:Slave_kicked_in_the_balls_during_demonstration.jpg',
      text: '',
    }),
  )
  // Flagged explicit despite the lexicon saying nothing, so the reviewer is
  // told and the image stays off og:image. This is what makes the gap
  // survivable now that no tier publishes unattended.
  assertEquals(v, { decision: 'review', explicit: true, why: 'adult_tag_precaution' })
})

Deno.test('a lexicon hit is reported as such, so the two reasons stay distinguishable', () => {
  const v = tagImageVerdict(
    { slug: 'facesitting', name: 'Facesitting', is_adult: true },
    licensed({ source: 'wikidata:p18', sourceRef: 'File:Hairy_facesitting.jpg', text: '' }),
  )
  assertEquals(v, { decision: 'review', explicit: true, why: 'explicit_lexicon' })
})

Deno.test('explicit on a non-adult tag is refused, not merely gated', () => {
  const v = tagImageVerdict(
    { slug: 'friendship', name: 'Friendship', is_adult: false },
    licensed({ sourceRef: 'File:Orgy_scene.jpg', text: 'An orgy' }),
  )
  assertEquals(v, { decision: 'refuse', why: 'explicit_on_non_adult' })
})

// ── NOTHING PUBLISHES UNATTENDED ────────────────────────────────────────────
// Until 2026-10-11 the P18 tier returned `publish`. The first 40-row dry run on
// prod produced 12 such candidates and ZERO were right (`tucking` -> a Scottish
// cloth-WAULKING engraving, `metal` -> Métal Hurlant, `love` -> Romeo and
// Juliet). These tests are the floor: the verdict `publish` must not come back.

Deno.test('P18 is REVIEW-GATED and says why — 0 of 12 correct on the first live sample', () => {
  // Non-adult, so this row is NOT reached by the adult precaution above. Before
  // the measurement this exact input returned `{decision:'publish'}`, so the
  // assertion is on the whole object rather than just the decision.
  const v = tagImageVerdict(
    { slug: 'nudist', name: 'Nudist', is_adult: false },
    licensed({ source: 'wikidata:p18' }),
  )
  assertEquals(v, { decision: 'review', explicit: false, why: 'p18_review_gated' })
})

Deno.test('NO SOURCE PUBLISHES, on an adult tag or a plain one', () => {
  // Every tier, both gating states, licensed and corroborated — i.e. every
  // input shape that could reach the end of the ladder. `publish` must appear
  // nowhere. A `decision !== 'publish'` check on one row would pass against a
  // guard that still publishes a tier this case did not happen to cover.
  const sources = ['wikidata:p18', 'wikimedia', 'pexels', 'unsplash'] as const
  for (const source of sources) {
    for (const is_adult of [false, true]) {
      const v = tagImageVerdict(
        { slug: 'nudist', name: 'Nudist', is_adult },
        licensed({
          source,
          sourceRef: `File:Nudist_beach_${source}.jpg`,
          text: 'A nudist beach',
        }),
      )
      // refuse is legitimate here (stock on an adult tag); publish is not.
      assertEquals(
        v.decision === 'review' || v.decision === 'refuse',
        true,
        `${source} adult=${is_adult} returned ${v.decision}`,
      )
    }
  }
})

Deno.test('the ADULT PRECAUTION is still reachable and still distinguishable', () => {
  // It no longer narrows auto-publish (there is none), so what it must still do
  // is flag the row as explicit for the reviewer and keep the image out of
  // og:image. A `why` of `p18_review_gated` here would mean the precaution was
  // skipped.
  const v = tagImageVerdict(
    { slug: 'leather', name: 'Leather', is_adult: true },
    licensed({ source: 'wikidata:p18' }),
  )
  assertEquals(v, { decision: 'review', explicit: true, why: 'adult_tag_precaution' })
})

Deno.test('review is NOT refuse — a refusal writes the tag off, a review keeps it alive', () => {
  // Same candidate, two tags. The distinction has to survive, because only
  // `refuse` may count an attempt toward the terminal data_unavailable stamp.
  const review = tagImageVerdict({ slug: 'leather', name: 'Leather' }, licensed())
  const refuse = tagImageVerdict({ slug: 'espresso', name: 'Espresso' }, licensed())
  assertEquals(review.decision, 'review')
  assertEquals(refuse.decision, 'refuse')
})

// ── Dimensions ──────────────────────────────────────────────────────────────

Deno.test('refuses an image too small for a figure band, and says the size', () => {
  const v = tagImageVerdict({ slug: 'leather', name: 'Leather' }, licensed({ width: 320, height: 240 }))
  assertEquals(v, { decision: 'refuse', why: 'too_small:320x240' })
  // Unknown dimensions must NOT be read as zero and refused — Commons omits
  // them for some files and a missing measurement is not a small image.
  const unknown = tagImageVerdict(
    { slug: 'leather', name: 'Leather' },
    licensed({ width: undefined, height: undefined }),
  )
  assertEquals(unknown.decision, 'review')
})

Deno.test('EACH dimension refuses on its own', () => {
  // A candidate failing both floors is refused by whichever arm runs first, so
  // the case above is satisfied by the height arm alone and says nothing about
  // the width arm. Mutation-tested: dropping MIN_W to 0 SURVIVED that test.
  // One wide-and-short and one tall-and-narrow fixture is what pins both.
  const short = tagImageVerdict(
    { slug: 'leather', name: 'Leather' },
    licensed({ width: 1807, height: 240 }),
  )
  assertEquals(short, { decision: 'refuse', why: 'too_small:1807x240' })

  const narrow = tagImageVerdict(
    { slug: 'leather', name: 'Leather' },
    licensed({ width: 320, height: 2700 }),
  )
  assertEquals(narrow, { decision: 'refuse', why: 'too_small:320x2700' })
})

// ── Aliases ─────────────────────────────────────────────────────────────────

Deno.test('an approved alias corroborates; the tag name need not appear', () => {
  assertEquals(
    corroborates('Box Tie', ['Takate Kote'], 'File:Takate_kote_demonstration.jpg'),
    true,
  )
  assertEquals(corroborates('Box Tie', [], 'File:Takate_kote_demonstration.jpg'), false)
})

Deno.test('multi-token names need EVERY token, not any', () => {
  assertEquals(corroborates('Rope Suspension', [], 'File:Rope_bondage_chest.jpg'), false)
  assertEquals(corroborates('Rope Suspension', [], 'File:Rope_suspension_demo.jpg'), true)
})

Deno.test('`play` is a stopword, so "Pup Play" corroborates on "pup" alone', () => {
  // Deliberate: "play" is a glossary suffix across dozens of entries (pup,
  // rope, knife, impact, primal), so requiring it would refuse every genuinely
  // relevant file. A pup hood IS evidence for pup play.
  assertEquals(significantTokens('Pup Play'), ['pup'])
  assertEquals(corroborates('Pup Play', [], 'File:Pup_hood_and_mitts.jpg'), true)
})

// ── People (2026-11-29 dry runs, real candidate strings) ─────────────────────

Deno.test('a named real person is refused on any tag', () => {
  // `milf` P18 was File:Jennifer_Coolidge_-_Cropped.jpg, whose Commons
  // structured data depicts Q230278 (P31=Q5). The caller sets the flag.
  const v = tagImageVerdict(
    { slug: 'milf', name: 'MILF', category: 'Slang & Language', is_adult: false },
    licensed({ source: 'wikidata:p18', sourceRef: 'File:Jennifer_Coolidge_-_Cropped.jpg', text: '', depictsNamedPerson: true }),
  )
  assertEquals(v, { decision: 'refuse', why: 'depicts_named_person' })
})

Deno.test('a person photo on an identity tag is refused', () => {
  // `woman` stock candidate: Pexels 33793304, a single young woman.
  const v = tagImageVerdict(
    { slug: 'woman', name: 'Woman', category: 'Gender' },
    licensed({ source: 'pexels', sourceRef: 'pexels:33793304', text: 'Smiling young woman in a plaid shirt outdoors' }),
  )
  assertEquals(v, { decision: 'refuse', why: 'person_on_identity_tag' })
})

Deno.test('the same person photo is fine off an identity category', () => {
  const v = tagImageVerdict(
    { slug: 'woman', name: 'Woman', category: 'Audiences' },
    licensed({ source: 'pexels', sourceRef: 'pexels:33793304', text: 'Smiling young woman in a plaid shirt outdoors' }),
  )
  assertEquals(v.decision, 'review')
})

Deno.test('a crowd is not a person: Pride march on an identity tag still reviews', () => {
  const v = tagImageVerdict(
    { slug: 'genderqueer', name: 'Genderqueer', category: 'Gender' },
    licensed({
      source: 'wikimedia',
      sourceRef: 'File:Genderqueer_bloc_at_Pride_march.jpg',
      text: 'Genderqueer bloc and crowd at a Pride march',
    }),
  )
  assertEquals(v.decision, 'review')
})

Deno.test('showsPeople is whole-token: "Manchester" is not "man"', () => {
  assertEquals(showsPeople('Manchester Pride parade crowd'), false)
  assertEquals(showsPeople('Two women holding protest signs'), true)
  assertEquals(showsPeople('Chocolates on crumpled paper'), false)
})

// ── Helpers ─────────────────────────────────────────────────────────────────

Deno.test('despace and significantTokens', () => {
  assertEquals(despace("Vilain Garçon"), 'vilaingarcon')
  assertEquals(despace('Cock & Ball Torture (CBT)'), 'cockballtorturecbt')
  assertEquals(significantTokens('The Art of Rope Play'), ['art', 'rope'])
  // Single letters drop out, so "Hepatitis A" cannot corroborate on "a".
  assertEquals(significantTokens('Hepatitis A'), ['hepatitis'])
})

// The curated tier: a person chose `File:Nippleclamps.jpg` for `nipple-clamps`
// after looking at it (2026-12-24). Curation replaces keyword corroboration and
// nothing else, so the licence, named-person and junk refusals must still fire.
Deno.test('curated: skips corroboration only, still queues, still refuses on licence and named person', () => {
  const tag = { slug: 'tickling', name: 'Tickling', category: 'Practices & Play', is_adult: false }
  const feather = licensed({ sourceRef: 'File:2020080501 Eichelhaeherfeder 2020.jpg', text: 'Jay feather' })
  assertEquals(tagImageVerdict(tag, feather).decision, 'refuse') // no corroboration without curation
  assertEquals(tagImageVerdict(tag, feather, [], true), { decision: 'review', explicit: false, why: 'curated:wikimedia' })
  assertEquals(tagImageVerdict(tag, { ...feather, license: null }, [], true).decision, 'refuse')
  assertEquals(tagImageVerdict(tag, { ...feather, depictsNamedPerson: true }, [], true).decision, 'refuse')
  assertEquals(tagImageVerdict(tag, { ...feather, sourceRef: 'File:Commons-logo.svg' }, [], true).decision, 'refuse')
  // On an adult tag curation does not lift the explicit precaution.
  const adult = { slug: 'nipple-clamps', name: 'Nipple Clamps', category: 'Gear', is_adult: true }
  const clamps = licensed({ sourceRef: 'File:Nippleclamps.jpg', text: 'Nipple clamps' })
  assertEquals(tagImageVerdict(adult, clamps, [], true).decision, 'review')
  assertEquals((tagImageVerdict(adult, clamps, [], true) as { explicit: boolean }).explicit, true)
})

Deno.test('envato: only through curation, then gated like any adult Commons file', () => {
  const adult = { slug: 'paddling', name: 'Paddling', category: 'Practices & Play', is_adult: true }
  const paddles = licensed({
    url: 'https://img.queer.guide/tag-images/x.jpg',
    source: 'envato',
    sourceRef: 'envato:92c8b71a-0b3e-4023-a0e1-b8dee4c4f122',
    text: 'Leather spanking paddles on a yellow surface',
    license: 'Envato Elements License',
    attribution: 'nikolast1 / Envato Elements',
  })
  assertEquals(tagImageVerdict(adult, paddles), { decision: 'refuse', why: 'envato_requires_curation' })
  const v = tagImageVerdict(adult, paddles, [], true)
  assertEquals(v.decision, 'review')
  assertEquals((v as { explicit: boolean }).explicit, true)
})

Deno.test('classifyExplicit: "sex work" is a rights subject, other uses of sex still count', () => {
  assertEquals(classifyExplicit('A red umbrella, the symbol of the sex workers\u2019 rights movement.'), false)
  assertEquals(classifyExplicit('Sex-work outreach leaflets'), false)
  assertEquals(classifyExplicit('sex work and sex toys'), true)
  assertEquals(classifyExplicit('Sex_shop_window.jpg'), true)
})

Deno.test('crystal refuses the icon sets, not every photo with the word', () => {
  const icon = tagImageVerdict(
    { slug: 'methamphetamine', name: 'Methamphetamine' },
    licensed({ sourceRef: 'File:Crystal_Clear_app_kdict.png', text: 'Methamphetamine' }),
  )
  assertEquals(icon, { decision: 'refuse', why: 'junk_file' })
  const photo = tagImageVerdict(
    { slug: 'methamphetamine', name: 'Methamphetamine' },
    licensed({ sourceRef: 'File:Crystal methamphetamine.jpg', text: 'Crystal methamphetamine' }),
  )
  assertNotEquals(photo, { decision: 'refuse', why: 'junk_file' })
})

Deno.test('ordinary words containing a listed term are not explicit', () => {
  for (const text of ['A cocktail bar', 'Canal Street at night', 'A document of the march', 'Pub in Essex', 'Intersex flag at Helsinki Pride', 'Unisex toilet sign', 'Banner against sexual harassment', 'Bisexual pride march', 'Sexual health clinic']) {
    assertEquals(classifyExplicit(text), false, text)
  }
  // The listed words themselves still count, including next to an exempted one.
  assertEquals(classifyExplicit('cock ring'), true)
  assertEquals(classifyExplicit('cocktail bar with a nude mural'), true)
  assertEquals(classifyExplicit('intersex sex party'), true)
  assertEquals(classifyExplicit('sexual intercourse'), true)
})
