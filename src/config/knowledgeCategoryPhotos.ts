import type { EditorialPhoto } from './knowledgeEditorial';

/** One reviewed photograph per public category; sources and licences ship with the assets. */
export const KNOWLEDGE_CATEGORY_PHOTOS: Record<string, EditorialPhoto> = {
  accommodation: {
    file: 'categories/accommodation',
    alt: 'A hotel bed with white linen and a woven headboard',
    credit: 'Keegan Checks · Pexels',
    source: 'https://www.pexels.com/photo/cozy-boutique-hotel-room-with-rattan-headboard-39836709/',
  },
  'art-literature-zines': {
    file: 'categories/art-literature-zines',
    alt: 'A bright art studio filled with paintings and plants',
    credit: 'Taryn Elliott · Pexels',
    source: 'https://www.pexels.com/photo/an-art-studio-with-paintings-6184415/',
  },
  audiences: {
    file: 'categories/audiences',
    alt: 'People watching a concert and recording the stage on their phones',
    credit: 'Jakub Zerdzicki · Pexels',
    source:
      'https://www.pexels.com/photo/crowd-at-live-concert-capturing-moments-on-phones-38125616/',
  },
  'bdsm-power-exchange': {
    file: 'categories/bdsm-power-exchange',
    alt: 'A close-up of knots in a red rope',
    credit: 'Akshay Kumar · Pexels',
    source: 'https://www.pexels.com/photo/close-up-of-hanging-rope-node-5156155/',
  },
  'consent-negotiation': {
    file: 'categories/consent-negotiation',
    alt: 'Two people smiling and looking at one another in conversation',
    credit: 'Darina Belonogova · Pexels',
    source: 'https://www.pexels.com/photo/8334666/',
  },
  'culture-community': {
    file: 'categories/culture-community',
    alt: 'People gathered in a bar with warm red lighting',
    credit: 'cottonbro studio · Pexels',
    source: 'https://www.pexels.com/photo/10179578/',
    position: '50% 35%',
  },
  'dating-connection': {
    file: 'categories/dating-connection',
    alt: 'Two men talking and holding hands across a cafe table',
    credit: 'Ketut Subiyanto · Pexels',
    source: 'https://www.pexels.com/photo/two-men-holding-hands-4658118/',
  },
  'drag-performance': {
    file: 'categories/drag-performance',
    alt: 'A drag performer wearing a bright green wig and ruffled costume',
    credit: 'guilerbe · Pexels',
    source: 'https://www.pexels.com/photo/15201655/',
    position: '50% 25%',
  },
  'events-scene': {
    file: 'categories/events-scene',
    alt: 'An outdoor festival stage beneath a curved wooden canopy',
    credit: 'Aleksandr Fedorov · Pexels',
    source: 'https://www.pexels.com/photo/outdoor-music-festival-stage-in-buenos-aires-36428984/',
  },
  'expression-presentation': {
    file: 'categories/expression-presentation',
    alt: 'A makeup artist reflected in a round mirror',
    credit: 'Luis Becerra Fotógrafo · Pexels',
    source: 'https://www.pexels.com/photo/a-woman-putting-makeup-on-her-client-5732998/',
  },
  'family-chosen-family': {
    file: 'categories/family-chosen-family',
    alt: 'Friends raising their glasses around a dinner table',
    credit: 'Kampus Production · Pexels',
    source: 'https://www.pexels.com/photo/people-doing-a-toast-at-a-dinner-table-6314564/',
  },
  'fetishes-interests': {
    file: 'categories/fetishes-interests',
    alt: 'Black lace-up boots resting on a city pavement',
    credit: 'Sachith Ravishka Kodikara · Pexels',
    source:
      'https://www.pexels.com/photo/close-up-shot-of-a-person-wearing-black-leather-boots-6978975/',
  },
  'figures-icons': {
    file: 'categories/figures-icons',
    alt: 'A photographer seated beside a camera in a monochrome portrait',
    credit: 'rgsk97 · Pexels',
    source: 'https://www.pexels.com/photo/1080980/',
  },
  'gear-aesthetics': {
    file: 'categories/gear-aesthetics',
    alt: 'Close-up of a dark leather jacket in blue light',
    credit: 'Sai Krishna Sudevan · Pexels',
    source: 'https://www.pexels.com/photo/stylish-dark-leather-jacket-close-up-30703536/',
  },
  'gender-identity': {
    file: 'categories/gender-identity',
    alt: 'A person raising a trans flag outside a brick building',
    credit: 'Ducky · Pexels',
    source: 'https://www.pexels.com/photo/full-shot-of-a-person-raising-a-flag-13230416/',
    position: '50% 20%',
  },
  health: {
    file: 'categories/health',
    alt: 'Two people lying together on colourful fabric',
    credit: 'Gustavo Fring · Pexels',
    source: 'https://www.pexels.com/photo/7155668/',
  },
  'history-rights': {
    file: 'categories/history-rights',
    alt: 'The Stonewall Inn exterior with rainbow flags on Christopher Street in New York',
    credit: 'Azdrag · Wikimedia Commons (cropped & resized)',
    source: 'https://commons.wikimedia.org/wiki/File:Stonewall_Inn_and_Christopher_Park.jpg',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  },
  identity: {
    file: 'categories/identity',
    alt: 'Two people posing together with expressive eye makeup',
    credit: 'Polina Tankilevitch · Pexels',
    source: 'https://www.pexels.com/photo/non-binary-models-posing-7391007/',
  },
  'intersex-bodies': {
    file: 'categories/intersex-bodies',
    alt: 'Close-up of a hand resting against a neutral background',
    credit: 'Kindel Media · Pexels',
    source: 'https://www.pexels.com/photo/a-close-up-shot-of-a-hand-of-a-person-7298896/',
  },
  'kink-community': {
    file: 'categories/kink-community',
    alt: 'Two participants wearing leather caps and harnesses at a Paris Pride parade',
    credit: 'Anna SHAJI · Pexels',
    source: 'https://www.pexels.com/photo/leather-fashion-and-pride-parade-in-paris-40559200/',
  },
  'legal-rights': {
    file: 'categories/legal-rights',
    alt: 'Stone columns framing the entrance to the Supreme Court in Copenhagen',
    credit: 'Maksym Sunytsia · Pexels',
    source: 'https://www.pexels.com/photo/supreme-court-building-in-copenhagen-16759470/',
  },
  'marriage-partnership': {
    file: 'categories/marriage-partnership',
    alt: 'Two men kissing during their wedding ceremony',
    credit: 'Wallace Araujo · Pexels',
    source: 'https://www.pexels.com/photo/men-wearing-suit-kissing-in-front-of-people-3491999/',
  },
  'media-film-music': {
    file: 'categories/media-film-music',
    alt: 'A record player and illustrated vinyl sleeves',
    credit: 'Anastasia.Mesyanchikova · Pexels',
    source:
      'https://www.pexels.com/photo/a-close-up-shot-of-vinyl-records-and-a-record-player-9043622/',
  },
  'mental-health': {
    file: 'categories/mental-health',
    alt: 'A quiet woodland path beneath green trees',
    credit: 'Mikhail Peace · Pexels',
    source: 'https://www.pexels.com/photo/serene-forest-path-in-springtime-light-37554193/',
  },
  'movements-milestones': {
    file: 'categories/movements-milestones',
    alt: 'People carrying handmade signs during a Pride march in Mexico City',
    credit: 'Diana Reyes · Pexels',
    source:
      'https://www.pexels.com/photo/vibrant-lgbtq-pride-march-with-expressive-signs-32501264/',
  },
  'physical-digital-safety': {
    file: 'categories/physical-digital-safety',
    alt: 'A laptop displaying a padlock icon beside a plant',
    credit: 'Dan Nelson · Pexels',
    source: 'https://www.pexels.com/photo/a-laptop-over-a-round-table-4973899/',
  },
  'physical-reproductive': {
    file: 'categories/physical-reproductive',
    alt: 'A person stretching their arms during outdoor yoga',
    credit: 'Unni Rajan · Pexels',
    source: 'https://www.pexels.com/photo/outdoor-yoga-practice-in-tranquil-park-setting-37244211/',
    position: '50% 35%',
  },
  'places-scene': {
    file: 'categories/places-scene',
    alt: 'A narrow street between older city buildings',
    credit: 'Erkam Hayta · Pexels',
    source:
      'https://www.pexels.com/photo/aged-city-residential-district-with-typical-buildings-and-narrow-street-6460940/',
  },
  'political-activism': {
    file: 'categories/political-activism',
    alt: 'A participant holding a protest sign during Mexico City Pride',
    credit: 'Osvaldo Samuel Rendon · Pexels',
    source:
      'https://www.pexels.com/photo/lgbtq-pride-march-protester-holding-sign-in-mexico-city-29560355/',
  },
  'practices-play': {
    file: 'categories/practices-play',
    alt: 'Black play accessories arranged on a red background',
    credit: 'Anna Shvets · Pexels',
    source: 'https://www.pexels.com/photo/5187487/',
  },
  'questioning-labels': {
    file: 'categories/questioning-labels',
    alt: 'A person writing in a journal while sitting on a rug',
    credit: 'Anastasia Shuraeva · Pexels',
    source: 'https://www.pexels.com/photo/close-up-shot-of-person-writing-a-diary-7278584/',
  },
  'relationship-structures': {
    file: 'categories/relationship-structures',
    alt: 'Friends sitting together and talking on a sofa',
    credit: 'Polina Tankilevitch · Pexels',
    source: 'https://www.pexels.com/photo/friends-sitting-on-the-couch-8555903/',
  },
  'relationships-family': {
    file: 'categories/relationships-family',
    alt: 'Two women and a child sharing an embrace at home',
    credit: 'Tiger Lily · Pexels',
    source: 'https://www.pexels.com/photo/women-embracing-a-young-girl-8259860/',
  },
  'religion-belief': {
    file: 'categories/religion-belief',
    alt: 'A hand placing a lit candle among candles in a church',
    credit: 'Yavuz Eren Güngör · Pexels',
    source: 'https://www.pexels.com/photo/person-putting-candle-in-church-19616360/',
    position: '50% 45%',
  },
  'safe-spaces': {
    file: 'categories/safe-spaces',
    alt: 'Two people holding one another while resting together',
    credit: 'Kampus Production · Pexels',
    source: 'https://www.pexels.com/photo/7983232/',
  },
  'safer-sex': {
    file: 'categories/safer-sex',
    alt: 'Condoms arranged on a bright yellow background',
    credit: 'Anna Shvets · Pexels',
    source: 'https://www.pexels.com/photo/5187395/',
  },
  'safety-consent': {
    file: 'categories/safety-consent',
    alt: 'Two people listening and talking face to face in a bright room',
    credit: 'George Milton · Pexels',
    source: 'https://www.pexels.com/photo/positive-diverse-women-chatting-in-light-room-6953856/',
  },
  'sex-kink': {
    file: 'categories/sex-kink',
    alt: 'Black pleasure and play accessories arranged on a red background',
    credit: 'Anna Shvets · Pexels',
    source: 'https://www.pexels.com/photo/5187502/',
  },
  'sex-positions': {
    file: 'categories/sex-positions',
    alt: 'Two people lying close together on pillows',
    credit: 'Mizuno K · Pexels',
    source: 'https://www.pexels.com/photo/13334829/',
    position: '50% 40%',
  },
  'sexual-health': {
    file: 'categories/sexual-health',
    alt: 'Sunlight falling across textured green leaves',
    credit: '@candrasaldifa · Pexels',
    source: 'https://www.pexels.com/photo/close-up-of-lush-green-leaves-in-sunlight-37428532/',
  },
  'sexual-orientation': {
    file: 'categories/sexual-orientation',
    alt: 'Two men sharing a kiss outdoors beside a green hedge',
    credit: 'Ketut Subiyanto · Pexels',
    source: 'https://www.pexels.com/photo/two-men-kissing-outside-4834081/',
  },
  'slang-terminology': {
    file: 'categories/slang-terminology',
    alt: 'Two people smiling and talking together outdoors beside leafy trees',
    credit: 'RDNE Stock project · Pexels',
    source: 'https://www.pexels.com/photo/10503613/',
  },
  'sports-recreation': {
    file: 'categories/sports-recreation',
    alt: 'A basketball held beside an outdoor court',
    credit: 'Yakup YİĞİT · Pexels',
    source: 'https://www.pexels.com/photo/close-up-of-basketball-on-outdoor-court-37886681/',
  },
  subcultures: {
    file: 'categories/subcultures',
    alt: 'A person in a black crop top posing beside colourful street art',
    credit: 'Antonio Bracho · Pexels',
    source: 'https://www.pexels.com/photo/woman-posing-in-front-of-graffiti-19189046/',
    position: '50% 20%',
  },
  'substances-harm-reduction': {
    file: 'categories/substances-harm-reduction',
    alt: 'A hand holding a glass of water in warm sunlight',
    credit: 'cottonbro studio · Pexels',
    source:
      'https://www.pexels.com/photo/close-up-shot-of-a-person-holding-a-glass-of-water-5088444/',
  },
  'support-services': {
    file: 'categories/support-services',
    alt: 'A person resting their head in another person’s lap',
    credit: 'Gustavo Fring · Pexels',
    source: 'https://www.pexels.com/photo/8769877/',
  },
  'symbols-flags': {
    file: 'categories/symbols-flags',
    alt: 'Rainbow flags hanging outdoors in the light',
    credit: 'Abby Chung · Pexels',
    source: 'https://www.pexels.com/photo/rainbow-flags-1430959/',
  },
  'theory-scholarship': {
    file: 'categories/theory-scholarship',
    alt: 'A person reading while sitting on a colourful stack of books',
    credit: 'Merve Bayar · Pexels',
    source:
      'https://www.pexels.com/photo/a-person-sitting-on-a-stack-of-books-and-reading-10863551/',
    position: '50% 60%',
  },
  'trans-health': {
    file: 'categories/trans-health',
    alt: 'A smiling person holding a trans flag outdoors',
    credit: 'Petra Ryan · Pexels',
    source:
      'https://www.pexels.com/photo/outdoor-portrait-of-a-smiling-person-with-trans-flag-33605078/',
    position: '50% 45%',
  },
  'travel-destinations': {
    file: 'categories/travel-destinations',
    alt: 'A train crossing a stone viaduct in the Scottish Highlands',
    credit: 'alleksana · Pexels',
    source: 'https://www.pexels.com/photo/mountain-landscape-with-train-on-viaduct-10609938/',
  },
  'venues-nightlife': {
    file: 'categories/venues-nightlife',
    alt: 'Two people talking in a club under blue and red lighting',
    credit: 'Mikhail Nilov · Pexels',
    source: 'https://www.pexels.com/photo/8108568/',
  },
  'vibe-crowd': {
    file: 'categories/vibe-crowd',
    alt: 'A crowd enjoying a concert under blue stage lighting',
    credit: 'Filip Sestrenek · Pexels',
    source:
      'https://www.pexels.com/photo/energetic-crowd-enjoying-music-festival-at-night-40550135/',
  },
  'violence-hate': {
    file: 'categories/violence-hate',
    alt: 'A hand lighting candles at a candlelight vigil',
    credit: 'Reyhan 🖤 · Pexels',
    source: 'https://www.pexels.com/photo/candlelight-vigil-ritual-in-monochrome-36095623/',
  },
  'workplace-education-policy': {
    file: 'categories/workplace-education-policy',
    alt: 'Colleagues discussing their work around a shared table',
    credit: 'Theo Decker · Pexels',
    source:
      'https://www.pexels.com/photo/a-group-of-people-having-a-meeting-in-the-office-5945809/',
  },
};

/**
 * Categories whose photo is NOT shown on individual term pages. A mood photo
 * picked for the category (leaves for sexual health, a glass of water for
 * substances, anal plugs for sex & kink) says nothing true about a specific
 * term in it, and on these subjects a wrong picture misinforms. Category and
 * section pages still use the photo.
 */
export const NO_CATEGORY_PHOTO_ON_TERMS: ReadonlySet<string> = new Set([
  // Sex & kink
  'sex-kink',
  'sex-positions',
  'practices-play',
  'bdsm-power-exchange',
  'fetishes-interests',
  'gear-aesthetics',
  'kink-community',
  'safer-sex',
  'consent-negotiation',
  // Health & drugs
  'health',
  'sexual-health',
  'mental-health',
  'trans-health',
  'physical-reproductive',
  'intersex-bodies',
  'substances-harm-reduction',
]);

/** Whether a term page may fall back to its category's photo. */
export function showsCategoryPhotoOnTerm(
  categorySlug: string | null | undefined,
  isAdult: boolean,
): boolean {
  if (isAdult) return false;
  return !NO_CATEGORY_PHOTO_ON_TERMS.has(categorySlug ?? '');
}
