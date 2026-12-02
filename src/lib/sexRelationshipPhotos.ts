export const SEX_RELATIONSHIP_PHOTOGRAPHS = {
  'pride-play': {
    photographer: 'RDNE Stock project',
    source:
      'https://www.pexels.com/photo/woman-in-colorful-strip-shirt-carrying-woman-in-pink-hoodie-jacket-9086890/',
    height: 746,
  },
  'self-expression': {
    photographer: 'SLAYTINA',
    source:
      'https://www.pexels.com/photo/person-with-colorful-artistic-neon-wig-and-painted-skin-4991106/',
    height: 746,
  },
  'pride-colours': {
    photographer: 'Alexander Grey',
    source: 'https://www.pexels.com/photo/lgbt-flag-1317534/',
    height: 746,
  },
  'queer-joy': {
    photographer: 'Ketut Subiyanto',
    source: 'https://www.pexels.com/photo/two-men-laughing-4746157/',
    height: 560,
  },
  'pride-kiss': {
    photographer: 'RDNE Stock project',
    source:
      'https://www.pexels.com/photo/two-women-leaning-in-for-kiss-holding-rainbow-flag-10503608/',
    height: 560,
  },
  'love-balloons': {
    photographer: 'RDNE Stock project',
    source: 'https://www.pexels.com/photo/women-holding-yellow-and-pink-balloon-9088855/',
    height: 420,
  },
  'red-rope': {
    photographer: 'David Rado',
    source: 'https://www.pexels.com/photo/a-close-up-shot-of-a-knotted-rope-4021575/',
    height: 420,
  },
  'rainbow-hands': {
    photographer: 'cottonbro studio',
    source: 'https://www.pexels.com/photo/photo-of-persons-doing-holding-hands-3693920/',
    height: 560,
  },
} as const;

export const SEX_RELATIONSHIP_ARTICLE_PHOTOS = {
  libido: 'pride-play',
  'sexual-response-cycle': 'pride-colours',
  'body-image': 'self-expression',
  missionary: 'pride-colours',
  'doggy-style': 'pride-colours',
  side: 'pride-colours',
  communication: 'queer-joy',
  'sexual-boundaries': 'rainbow-hands',
  masturbation: 'pride-colours',
  monogamy: 'pride-kiss',
  polyamory: 'pride-play',
  'open-relationship': 'queer-joy',
  'sex-toy': 'love-balloons',
  vibrator: 'love-balloons',
  dildo: 'love-balloons',
  'strap-on': 'love-balloons',
  kink: 'red-rope',
  bdsm: 'red-rope',
  bondage: 'red-rope',
  aftercare: 'rainbow-hands',
  consent: 'rainbow-hands',
  negotiation: 'rainbow-hands',
  'sti-guide': 'rainbow-hands',
} as const satisfies Record<string, keyof typeof SEX_RELATIONSHIP_PHOTOGRAPHS>;

export function sexRelationshipArticlePhoto(slug: string) {
  return Object.prototype.hasOwnProperty.call(SEX_RELATIONSHIP_ARTICLE_PHOTOS, slug)
    ? SEX_RELATIONSHIP_ARTICLE_PHOTOS[slug as keyof typeof SEX_RELATIONSHIP_ARTICLE_PHOTOS]
    : undefined;
}
