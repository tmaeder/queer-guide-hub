import type { EditorialImage } from './editorialImages';

export interface PublicPagePhoto extends EditorialImage {
  source: string;
  srcSet: string;
  objectPosition?: string;
}

function pexels(id: number, author: string, slug: string | null, alt: string): PublicPagePhoto {
  const path = `/images/editorial/pexels-${id}`;
  return {
    src: `${path}-1600.webp`,
    srcSet: `${path}-800.webp 800w, ${path}-1600.webp 1600w`,
    alt,
    credit: `${author} / Pexels`,
    source: `https://www.pexels.com/photo/${slug ? `${slug}-` : ''}${id}/`,
  };
}

export const PUBLIC_PHOTOS = {
  vision: {
    src: '/images/editorial/anastasiia-nelen-2MTbDD8rD8-1600.webp',
    srcSet:
      '/images/editorial/anastasiia-nelen-2MTbDD8rD8-800.webp 800w, /images/editorial/anastasiia-nelen-2MTbDD8rD8-1600.webp 1600w',
    alt: 'People walking through a railway station beneath a large rainbow banner.',
    credit: 'Anastasiia Nelen / Unsplash',
    source: 'https://unsplash.com/photos/_2MTbDD8rD8',
    objectPosition: '50% 25%',
  },
  values: {
    src: '/images/editorial/sushil-nash-LY--vxKePtE-1600.webp',
    srcSet:
      '/images/editorial/sushil-nash-LY--vxKePtE-800.webp 800w, /images/editorial/sushil-nash-LY--vxKePtE-1600.webp 1600w',
    alt: 'Two people embracing at an outdoor gathering, wearing rainbow accessories.',
    credit: 'Sushil Nash / Unsplash',
    source: 'https://unsplash.com/photos/LY--vxKePtE',
    objectPosition: '50% 35%',
  },
  contact: {
    src: '/images/editorial/courtney-coles-IY5H034OsTs-1600.webp',
    srcSet:
      '/images/editorial/courtney-coles-IY5H034OsTs-800.webp 800w, /images/editorial/courtney-coles-IY5H034OsTs-1600.webp 1600w',
    alt: 'Two people facing each other beside a sunlit brick wall.',
    credit: 'courtney coles / Unsplash',
    source: 'https://unsplash.com/photos/IY5H034OsTs',
  },
  dragKings: {
    src: '/images/editorial/evie-martinez-LfTRT9qycJM-1600.webp',
    srcSet:
      '/images/editorial/evie-martinez-LfTRT9qycJM-800.webp 800w, /images/editorial/evie-martinez-LfTRT9qycJM-1600.webp 1600w',
    alt: 'A profile portrait in a fitted white outfit against a purple backdrop.',
    credit: 'Evie Martinez / Unsplash',
    source: 'https://unsplash.com/photos/LfTRT9qycJM',
    objectPosition: '50% 35%',
  },
  transPageants: {
    src: '/images/editorial/jordyn-st-john-lCGXNCELlnU-1600.webp',
    srcSet:
      '/images/editorial/jordyn-st-john-lCGXNCELlnU-800.webp 800w, /images/editorial/jordyn-st-john-lCGXNCELlnU-1600.webp 1600w',
    alt: 'A crystal-set silver tiara displayed against a dark blue background.',
    credit: 'Jordyn St. John / Unsplash',
    source: 'https://unsplash.com/photos/lCGXNCELlnU',
  },
  gayTitles: {
    src: '/images/editorial/martin-martz-BGCUUbEXKDA-1600.webp',
    srcSet:
      '/images/editorial/martin-martz-BGCUUbEXKDA-800.webp 800w, /images/editorial/martin-martz-BGCUUbEXKDA-1600.webp 1600w',
    alt: 'Folds of rainbow fabric illuminated against a dark background.',
    credit: 'Martin Martz / Unsplash',
    source: 'https://unsplash.com/photos/BGCUUbEXKDA',
  },
  leatherTitles: {
    ...pexels(
      18731362,
      'James L',
      null,
      'Black rubber gloves holding a gas mask under red lighting.',
    ),
    objectPosition: '50% 35%',
  },
  guides: pexels(
    10288848,
    'Tina Simakova',
    null,
    'Neon signs hanging above a street in Soho at dusk.',
  ),
  newsArchive: {
    src: '/images/editorial/mick-de-paola-cO5ladUEJOE-1600.webp',
    srcSet:
      '/images/editorial/mick-de-paola-cO5ladUEJOE-800.webp 800w, /images/editorial/mick-de-paola-cO5ladUEJOE-1600.webp 1600w',
    alt: 'A smiling person holding a parasol among people at a Pride gathering.',
    credit: 'Mick De Paola / Unsplash',
    source: 'https://unsplash.com/photos/cO5ladUEJOE',
  },
  travelCompany: pexels(
    8735506,
    'RDNE Stock project',
    null,
    'Two people holding hands beside a rainbow-painted lifeguard tower on a beach.',
  ),
  prideCalendar: {
    src: '/images/editorial/margaux-bellott-r5tmUSupJwA-1600.webp',
    srcSet:
      '/images/editorial/margaux-bellott-r5tmUSupJwA-800.webp 800w, /images/editorial/margaux-bellott-r5tmUSupJwA-1600.webp 1600w',
    alt: 'Rainbow flags held above a crowded city street during a Pride march.',
    credit: 'Margaux Bellott / Unsplash',
    source: 'https://unsplash.com/photos/r5tmUSupJwA',
  },
  festivals: {
    src: '/images/editorial/divya-agrawal-1w9JTNg6wiw-1600.webp',
    srcSet:
      '/images/editorial/divya-agrawal-1w9JTNg6wiw-800.webp 800w, /images/editorial/divya-agrawal-1w9JTNg6wiw-1600.webp 1600w',
    alt: 'Silhouettes gathering beneath rainbow umbrellas in the rain at night.',
    credit: 'Divya Agrawal / Unsplash',
    source: 'https://unsplash.com/photos/1w9JTNg6wiw',
  },
  organizations: {
    src: '/images/editorial/suzi-kim-AjE4QMAT608-1600.webp',
    srcSet:
      '/images/editorial/suzi-kim-AjE4QMAT608-800.webp 800w, /images/editorial/suzi-kim-AjE4QMAT608-1600.webp 1600w',
    alt: 'A large rainbow flag displayed across the columns of a stone building.',
    credit: 'Suzi Kim / Unsplash',
    source: 'https://unsplash.com/photos/AjE4QMAT608',
    objectPosition: '50% 60%',
  },
  dragSeries: {
    ...pexels(
      17533394,
      'David Kouakou',
      null,
      'A performer wearing a sequined costume and a blue-and-white feathered headdress.',
    ),
    objectPosition: '50% 90%',
  },
  dragPageants: {
    ...pexels(
      34177926,
      'Yuriko Salazar Luna',
      null,
      'A performer wearing a lavender wig and a sparkling silver costume.',
    ),
    objectPosition: '50% 25%',
  },
  pride: pexels(
    12251921,
    'Charly De Blas',
    'crowd-raising-holding-rainbow-flags',
    'Rainbow flags raised above a Pride parade crowd.',
  ),
  community: pexels(
    12233053,
    'Mick De Paola',
    'people-gathering-in-a-event-with-flags',
    'People gathering beneath rainbow flags at a Pride celebration.',
  ),
  books: pexels(
    14747971,
    'Bo Ponomari',
    'books-on-shelves',
    'Rows of books on wooden library shelves.',
  ),
  code: pexels(
    34804003,
    'Daniil Komov',
    'modern-workspace-with-laptop-and-code-display',
    'A laptop displaying code beside a notebook and mug.',
  ),
  teamwork: pexels(
    3184428,
    'fauxels',
    'photo-of-people-touching-each-other-s-hands',
    'A group joining hands in a shared high-five.',
  ),
  camera: pexels(
    20381801,
    'Nguyen Huy',
    'camera-on-table',
    'A camera resting on a sunlit wooden table.',
  ),
  members: pexels(
    10617583,
    'cottonbro studio',
    null,
    'Three people standing together, with a smiling person in the foreground.',
  ),
  groups: {
    src: '/images/editorial/sushil-nash-Yqicb6HS5w-1600.webp',
    srcSet:
      '/images/editorial/sushil-nash-Yqicb6HS5w-800.webp 800w, /images/editorial/sushil-nash-Yqicb6HS5w-1600.webp 1600w',
    alt: 'People talking together at an outdoor evening gathering.',
    credit: 'Sushil Nash / Unsplash',
    source: 'https://unsplash.com/photos/_Yqicb6HS5w',
  },
  document: pexels(
    7841506,
    'RDNE Stock project',
    'close-up-shot-of-a-person-writing-on-a-contract',
    'A hand holding a pen while writing on a printed document.',
  ),
  friends: pexels(
    4921520,
    'RDNE Stock project',
    'group-of-friends-hanging-out-on-a-cafe',
    'Friends sharing coffee and conversation around a café table.',
  ),
  performance: pexels(
    4722580,
    'cottonbro studio',
    'drag-queen-on-a-stage',
    'A drag performer with a silver wig and black dress posing before red stage curtains.',
  ),
  conversation: pexels(
    20636856,
    'Mâide Arslan',
    'friends-talking-at-a-table-outside-a-cafe',
    'Two people talking over coffee at an outdoor café.',
  ),
  forest: pexels(
    32449304,
    'Lana Kravchenko',
    'lush-green-forest-landscape-in-summer',
    'A green forest beneath a blue summer sky.',
  ),
  // Verein Querverbindung portrait (/verein). Playful, everyday, no parade imagery.
  vereinHero: pexels(
    7035345,
    'RDNE Stock project',
    'fashion-art-summer-friends',
    'Two friends laughing and pulling faces in front of a brightly painted wall.',
  ),
  vereinAssembly: pexels(
    5036258,
    'cottonbro studio',
    'man-in-green-sweater-sitting-beside-woman-in-red-and-white-stripe-shirt',
    'Friends lounging together on a patterned sofa.',
  ),
  vereinBoard: pexels(
    6784700,
    'RDNE Stock project',
    'fashion-art-creative-relaxation',
    'Two people sitting on a pink sofa in a pastel-coloured room.',
  ),
  vereinMembers: pexels(
    6785013,
    'RDNE Stock project',
    'fashion-sunglasses-people-art',
    'Two friends in sunglasses taking a selfie outdoors on a sunny day.',
  ),
} satisfies Record<string, PublicPagePhoto>;

const PAGE_PHOTOS: Record<string, PublicPagePhoto> = {
  'competitions/drag-kings': PUBLIC_PHOTOS.dragKings,
  'competitions/trans-pageants': PUBLIC_PHOTOS.transPageants,
  'competitions/gay-titles': PUBLIC_PHOTOS.gayTitles,
  'competitions/leather-titles': PUBLIC_PHOTOS.leatherTitles,
  guides: PUBLIC_PHOTOS.guides,
  'news/all': PUBLIC_PHOTOS.newsArchive,
  'meet/travel': PUBLIC_PHOTOS.travelCompany,
  pride: PUBLIC_PHOTOS.prideCalendar,
  festivals: PUBLIC_PHOTOS.festivals,
  organizations: PUBLIC_PHOTOS.organizations,
  'competitions/drag-series': PUBLIC_PHOTOS.dragSeries,
  'competitions/drag-pageants': PUBLIC_PHOTOS.dragPageants,
  'meet/members': PUBLIC_PHOTOS.members,
  'meet/groups': PUBLIC_PHOTOS.groups,
  meet: PUBLIC_PHOTOS.friends,
  culture: PUBLIC_PHOTOS.pride,
  competitions: PUBLIC_PHOTOS.performance,
  'email-updates': PUBLIC_PHOTOS.conversation,
  submit: PUBLIC_PHOTOS.teamwork,
  about: PUBLIC_PHOTOS.pride,
  'about-hub': PUBLIC_PHOTOS.pride,
  donate: PUBLIC_PHOTOS.community,
  vision: PUBLIC_PHOTOS.vision,
  values: PUBLIC_PHOTOS.values,
  press: PUBLIC_PHOTOS.camera,
  blog: PUBLIC_PHOTOS.camera,
  sustainability: PUBLIC_PHOTOS.forest,
  contact: PUBLIC_PHOTOS.contact,
  legal: PUBLIC_PHOTOS.books,
  terms: PUBLIC_PHOTOS.document,
  privacy: PUBLIC_PHOTOS.code,
  cookies: PUBLIC_PHOTOS.code,
  dmca: PUBLIC_PHOTOS.camera,
  accessibility: PUBLIC_PHOTOS.teamwork,
  technical: PUBLIC_PHOTOS.code,
  docs: PUBLIC_PHOTOS.code,
  pricing: PUBLIC_PHOTOS.teamwork,
  mcp: PUBLIC_PHOTOS.code,
  cli: PUBLIC_PHOTOS.code,
  styleguide: PUBLIC_PHOTOS.books,
  brand: PUBLIC_PHOTOS.camera,
  app: PUBLIC_PHOTOS.code,
  extension: PUBLIC_PHOTOS.code,
  methodology: PUBLIC_PHOTOS.books,
  sources: PUBLIC_PHOTOS.books,
};

export function publicPagePhoto(slug: string, parentSlug?: string | null) {
  return PAGE_PHOTOS[slug] ?? (parentSlug ? PAGE_PHOTOS[parentSlug] : undefined);
}
