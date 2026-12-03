import type { EditorialImage } from './editorialImages';

export interface PublicPagePhoto extends EditorialImage {
  source: string;
  srcSet: string;
}

function pexels(id: number, author: string, slug: string, alt: string): PublicPagePhoto {
  const path = `/images/editorial/pexels-${id}`;
  return {
    src: `${path}-1600.webp`,
    srcSet: `${path}-800.webp 800w, ${path}-1600.webp 1600w`,
    alt,
    credit: `${author} / Pexels`,
    source: `https://www.pexels.com/photo/${slug}-${id}/`,
  };
}

export const PUBLIC_PHOTOS = {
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
} satisfies Record<string, PublicPagePhoto>;

const PAGE_PHOTOS: Record<string, PublicPagePhoto> = {
  meet: PUBLIC_PHOTOS.friends,
  culture: PUBLIC_PHOTOS.pride,
  competitions: PUBLIC_PHOTOS.performance,
  'email-updates': PUBLIC_PHOTOS.conversation,
  submit: PUBLIC_PHOTOS.teamwork,
  about: PUBLIC_PHOTOS.pride,
  'about-hub': PUBLIC_PHOTOS.pride,
  donate: PUBLIC_PHOTOS.community,
  vision: PUBLIC_PHOTOS.pride,
  values: PUBLIC_PHOTOS.teamwork,
  press: PUBLIC_PHOTOS.camera,
  blog: PUBLIC_PHOTOS.camera,
  sustainability: PUBLIC_PHOTOS.forest,
  contact: PUBLIC_PHOTOS.teamwork,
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
