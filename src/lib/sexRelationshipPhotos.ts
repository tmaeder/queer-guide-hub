export const SEX_RELATIONSHIP_PHOTOGRAPHS = {
  'quiet-connection': {
    platform: 'Pexels',
    photographer: 'cottonbro studio',
    source: 'https://www.pexels.com/photo/close-up-shot-of-a-romantic-couple-5705636/',
    height: 840,
  },
  'at-home': {
    platform: 'Pexels',
    photographer: 'Kampus Production',
    source: 'https://www.pexels.com/photo/a-couple-sitting-on-a-sofa-7983199/',
    height: 840,
  },
  'shared-moment': {
    platform: 'Pexels',
    photographer: 'Los Muertos Crew',
    source: 'https://www.pexels.com/photo/a-couple-laughing-together-8230200/',
    height: 840,
  },
  'sunlit-walk': {
    platform: 'Pexels',
    photographer: 'Pavel Danilyuk',
    source: 'https://www.pexels.com/photo/a-couple-holding-hands-8551497/',
    height: 840,
  },
  'soft-light': {
    platform: 'Pexels',
    photographer: 'Diana ✨',
    source: 'https://www.pexels.com/photo/relaxing-white-linen-sheets-in-soft-light-28513850/',
    height: 840,
  },
  'pleasure-objects': {
    platform: 'Pexels',
    photographer: 'cottonbro studio',
    source: 'https://www.pexels.com/photo/hands-holding-silicone-sex-toys-6763675/',
    height: 840,
  },
  'metal-cuffs': {
    platform: 'Unsplash',
    photographer: 'Pars Sahin',
    source: 'https://unsplash.com/photos/p4t2qWPQ6VM',
    height: 840,
  },
  'woven-rope': {
    platform: 'Pexels',
    photographer: 'Engin Akyurt',
    source: 'https://www.pexels.com/photo/brown-rope-on-white-background-4554334/',
    height: 840,
  },
  'coffee-hands': {
    platform: 'Pexels',
    photographer: 'Ketut Subiyanto',
    source: 'https://www.pexels.com/photo/two-men-sitting-and-holding-hands-4658139/',
    height: 840,
  },
} as const;

export const SEX_RELATIONSHIP_SECTIONS = [
  {
    id: 'well-being',
    links: ['libido', 'sexual-response-cycle', 'body-image'],
    category: 'sexual-health',
    photo: 'at-home' as const,
  },
  {
    id: 'positions',
    links: ['missionary', 'doggy-style', 'side'],
    category: 'sex-positions',
    photo: 'soft-light' as const,
  },
  {
    id: 'advice',
    links: ['communication', 'sexual-boundaries', 'masturbation'],
    category: 'practices-play',
    photo: 'shared-moment' as const,
  },
  {
    id: 'relationships',
    links: ['monogamy', 'polyamory', 'open-relationship'],
    category: 'relationship-structures',
    photo: 'sunlit-walk' as const,
  },
  {
    id: 'toys',
    links: ['sex-toy', 'vibrator', 'dildo', 'strap-on'],
    category: 'gear-aesthetics',
    photo: 'pleasure-objects' as const,
  },
  {
    id: 'kink-bdsm',
    links: ['kink', 'bdsm', 'bondage', 'aftercare'],
    category: 'bdsm-power-exchange',
    photo: 'metal-cuffs' as const,
  },
  {
    id: 'consent-safer-sex',
    links: ['consent', 'negotiation', 'sti-guide'],
    category: 'safer-sex',
    photo: 'coffee-hands' as const,
  },
];
