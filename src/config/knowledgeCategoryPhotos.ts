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
    alt: 'Two adults sharing a quiet conversation on a sofa',
    credit: 'Alena Darmel · Pexels',
    source: 'https://www.pexels.com/photo/a-couple-whispering-to-each-other-7641894/',
  },
  'culture-community': {
    file: 'categories/culture-community',
    alt: 'People gathering with rainbow flags and a heart-shaped sign',
    credit: 'Diana Reyes · Pexels',
    source: 'https://www.pexels.com/photo/person-holding-flag-and-placard-during-parade-12666793/',
  },
  'dating-connection': {
    file: 'categories/dating-connection',
    alt: 'Two men talking and holding hands across a cafe table',
    credit: 'Ketut Subiyanto · Pexels',
    source: 'https://www.pexels.com/photo/two-men-holding-hands-4658118/',
  },
  'drag-performance': {
    file: 'categories/drag-performance',
    alt: 'A drag performer on a stage in a Lisbon nightclub',
    credit: 'Mariana Gomes · Pexels',
    source: 'https://www.pexels.com/photo/a-drag-queen-performing-on-stage-6184641/',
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
    alt: 'An artist painting a portrait in a studio',
    credit: 'Vitaly Gariev · Pexels',
    source: 'https://www.pexels.com/photo/artistic-portrait-drawing-session-in-studio-36697974/',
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
    alt: 'Two people walking along a green park path',
    credit: 'Cara Denison · Pexels',
    source: 'https://www.pexels.com/photo/two-friends-walking-in-a-park-during-spring-37506902/',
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
    alt: 'Soft folds in pale satin fabric',
    credit: 'Tamanna Rumee · Pexels',
    source: 'https://www.pexels.com/photo/a-creased-sating-fabric-in-close-up-photography-7988397/',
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
    alt: 'A quiet cafe corner with warm lighting and upholstered chairs',
    credit: 'atiss260 · Pexels',
    source: 'https://www.pexels.com/photo/cozy-cafe-interior-with-ambient-lighting-33597710/',
  },
  'safer-sex': {
    file: 'categories/safer-sex',
    alt: 'A softly lit bedroom with pale linen and an open doorway',
    credit: 'PNW Production · Pexels',
    source: 'https://www.pexels.com/photo/white-linen-covering-the-bed-8251678/',
  },
  'safety-consent': {
    file: 'categories/safety-consent',
    alt: 'Two people listening and talking face to face in a bright room',
    credit: 'George Milton · Pexels',
    source: 'https://www.pexels.com/photo/positive-diverse-women-chatting-in-light-room-6953856/',
  },
  'sex-kink': {
    file: 'categories/sex-kink',
    alt: 'A relaxed hand resting on a softly textured leather surface',
    credit: 'Yan Krukau · Pexels',
    source: 'https://www.pexels.com/photo/a-person-s-hand-on-a-leather-surface-5793790/',
  },
  'sex-positions': {
    file: 'categories/sex-positions',
    alt: 'Two people clasping their hands together',
    credit: 'Ketut Subiyanto · Pexels',
    source: 'https://www.pexels.com/photo/men-holding-hands-4830964/',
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
    alt: 'Friends laughing and talking around a cafe table',
    credit: 'Vitaly Gariev · Pexels',
    source:
      'https://www.pexels.com/photo/friends-enjoying-coffee-and-conversing-at-a-cafe-36729758/',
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
    alt: 'Adults sitting in a circle and talking in a support group',
    credit: 'Tima Miroshnichenko · Pexels',
    source: 'https://www.pexels.com/photo/people-sharing-in-a-group-therapy-5711170/',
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
    alt: 'A dancer performing a headstand on a busy dance floor',
    credit: 'swayproduktions · Pexels',
    source: 'https://www.pexels.com/photo/woman-dancing-on-dance-floor-14275463/',
    position: '50% 65%',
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
