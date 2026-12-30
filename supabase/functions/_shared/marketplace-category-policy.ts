// Shared category boundaries and fee judgment for both pilot providers.
export const CATEGORY_POLICY_VERSION = 'marketplace-category-v5-evidence-order'
export const CATEGORY_EVIDENCE_POLICY =
  'Classify the item being sold from the specific construction and function described in its description and title. Concrete description details take precedence over broad or conflicting title wording. source_category, source_context.product_type, merchant tags, brand and source URL are supporting metadata, not category authority. Use merchant labels only to fill gaps when compatible with the described item; repeated labels do not outweigh concrete product details. For clothing, sweatshirt or hoodie construction means tops, while jacket or coat construction means outerwear; a hood, zipper, warmth or layering alone does not establish a jacket. A title mentioning a garment can instead name a book or another product: classify the actual item described. When the description is missing or vague, compatible merchant labels may help, but unresolved contradictory evidence should reduce certainty rather than be silently resolved by a label.'
export const SHIPPING_FEE_QUESTION =
  'Is the listing itself a charge for shipping, delivery, handling or resending an order?'
export const SHIPPING_FEE_CRITERIA = {
  true:
    'The purchased line item pays only for postage, delivery, handling or resending another order.',
  false:
    'The purchased line item provides a physical or digital product or a standalone customer service. Shipping prices, free-delivery offers and delivery terms mentioned alongside an actual product do not turn that product into a shipping fee. Shipment insurance covers risk rather than postage.',
}
export const CLASSIFICATION_THRESHOLDS = { yes: 0.7, no: 0.3, categoryProbability: 0.7 } as const
export function shippingFeeVerdict(
  probability: number | null | undefined,
): 'yes' | 'no' | 'uncertain' {
  if (probability == null || !Number.isFinite(probability) || probability < 0 || probability > 1) {
    return 'uncertain'
  }
  return probability >= CLASSIFICATION_THRESHOLDS.yes
    ? 'yes'
    : probability <= CLASSIFICATION_THRESHOLDS.no
    ? 'no'
    : 'uncertain'
}
export const CATEGORY_CRITERIA: Record<string, string> = {
  anal_toys: 'Anal beads, butt plugs and anal training kits; not dildos.',
  dildos: 'Non-vibrating insertable dildo toys.',
  masturbators: 'Masturbation sleeves and strokers.',
  vibrators: 'Vibrating sex toys and wands.',
  cock_rings: 'Cock rings and ball stretchers.',
  chastity: 'Chastity cages and devices.',
  pumps: 'Penis or ball vacuum pumps.',
  lubes:
    'Personal lubricant substances. Empty holders, containers and carrying accessories are accessories, not lubricant.',
  poppers: 'Products explicitly described as poppers.',
  safer_sex: 'Condoms and safer-sex barriers.',
  sex_toys: 'Sex toys not in a more specific toy group.',
  pup_play: 'Puppy/pet roleplay gear, including pup hoods and tails.',
  bondage: 'Restraints, cuffs and slings.',
  impact_play: 'Paddles, floggers and whips.',
  gags: 'Mouth gags.',
  hoods_masks: 'Hoods and masks excluding pup hoods.',
  harnesses: 'Body harnesses.',
  collars: 'Wearable fetish collars.',
  fetish_gear: 'Fetish equipment or fetish garments not covered by a more specific group.',
  jockstraps: 'Jockstrap underwear.',
  thongs: 'Thong underwear.',
  lingerie: 'Lingerie.',
  underwear: 'Underwear excluding jockstraps, thongs and lingerie.',
  swimwear: 'Swimming garments.',
  socks: 'Socks.',
  outerwear:
    'Jackets and coats, including bombers, windbreakers, raincoats, parkas and hooded jackets. Construction as a jacket or coat for wearing over other garments distinguishes outerwear from a sweatshirt or hoodie. A hood, zipper, thick fabric or merchant outerwear label alone does not make a hoodie outerwear. Shirt jackets designed as an outer layer belong here.',
  bodywear: 'Bodysuits and one-piece body garments.',
  footwear: 'Shoes and boots.',
  headwear: 'Hats and caps.',
  bottoms: 'Trousers and shorts.',
  tops:
    'Upper-body garments such as shirts, T-shirts, tanks, blouses, sweaters, cardigans, sweatshirts and hoodies. Pullover and zip-up hoodies, including cropped hoodies, belong here when constructed as a sweatshirt or casual top. Excludes jackets and coats even when hooded, and dedicated underwear, swimwear or fetish equipment in their specific groups. Material or a graphic alone does not establish a dedicated fetish function.',
  accessories:
    'Personal accessories worn or carried, plus cases, bags, holders and organizers for personal items or intimate products. A container or holder sold without its contents belongs here. Excludes jewelry, garments, footwear, household decor and dedicated fetish equipment covered by a more specific group.',
  apparel:
    'Clothing whose garment type cannot be identified or has no specific group in this taxonomy. Use the specific garment group when identifiable: hoodies, sweatshirts and shirts are tops; jackets and coats are outerwear. Broad merchant labels such as Apparel and Accessories do not override the described garment.',
  jewelry: 'Jewelry, pins and bracelets.',
  film: 'Films.',
  books: 'Books and zines.',
  calendars: 'Calendars.',
  art: 'Artwork and prints.',
  home_goods: 'Household goods and decor.',
  grooming: 'Grooming and personal hygiene products.',
  services:
    'Standalone customer-facing services rather than physical or digital goods. Excludes shipping, handling, delivery and other checkout charges.',
}
