export const SEX_RELATIONSHIP_PHOTOGRAPHS = {
  'quiet-connection': {
    photographer: 'cottonbro studio',
    source: 'https://www.pexels.com/photo/close-up-shot-of-a-romantic-couple-5705636/',
    height: 840,
  },
  'at-home': {
    photographer: 'Kampus Production',
    source: 'https://www.pexels.com/photo/a-couple-sitting-on-a-sofa-7983199/',
    height: 840,
  },
  'shared-moment': {
    photographer: 'Los Muertos Crew',
    source: 'https://www.pexels.com/photo/a-couple-laughing-together-8230200/',
    height: 840,
  },
  'sunlit-walk': {
    photographer: 'Pavel Danilyuk',
    source: 'https://www.pexels.com/photo/a-couple-holding-hands-8551497/',
    height: 840,
  },
  'soft-light': {
    photographer: 'Diana ✨',
    source: 'https://www.pexels.com/photo/relaxing-white-linen-sheets-in-soft-light-28513850/',
    height: 840,
  },
  'pleasure-objects': {
    photographer: 'cottonbro studio',
    source: 'https://www.pexels.com/photo/hands-holding-silicone-sex-toys-6763675/',
    height: 840,
  },
  'woven-rope': {
    photographer: 'Engin Akyurt',
    source: 'https://www.pexels.com/photo/brown-rope-on-white-background-4554334/',
    height: 840,
  },
  'coffee-hands': {
    photographer: 'Ketut Subiyanto',
    source: 'https://www.pexels.com/photo/two-men-sitting-and-holding-hands-4658139/',
    height: 840,
  },
} as const;

export const SEX_RELATIONSHIP_ARTICLE_PHOTOS = {
  libido: 'at-home',
  'sexual-response-cycle': 'soft-light',
  'body-image': 'quiet-connection',
  missionary: 'soft-light',
  'doggy-style': 'soft-light',
  side: 'soft-light',
  communication: 'shared-moment',
  'sexual-boundaries': 'coffee-hands',
  masturbation: 'soft-light',
  monogamy: 'sunlit-walk',
  polyamory: 'at-home',
  'open-relationship': 'shared-moment',
  'sex-toy': 'pleasure-objects',
  vibrator: 'pleasure-objects',
  dildo: 'pleasure-objects',
  'strap-on': 'pleasure-objects',
  kink: 'woven-rope',
  bdsm: 'woven-rope',
  bondage: 'woven-rope',
  aftercare: 'coffee-hands',
  consent: 'coffee-hands',
  negotiation: 'coffee-hands',
  'sti-guide': 'coffee-hands',
} as const satisfies Record<string, keyof typeof SEX_RELATIONSHIP_PHOTOGRAPHS>;

export function sexRelationshipArticlePhoto(slug: string) {
  return Object.prototype.hasOwnProperty.call(SEX_RELATIONSHIP_ARTICLE_PHOTOS, slug)
    ? SEX_RELATIONSHIP_ARTICLE_PHOTOS[slug as keyof typeof SEX_RELATIONSHIP_ARTICLE_PHOTOS]
    : undefined;
}
