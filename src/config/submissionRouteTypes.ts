/** Route matching needs identifiers, not the submission forms and CMS fields. */
export const SUBMISSION_ROUTE_TYPES = [
  'venue',
  'organization',
  'event',
  'product',
  'personality',
  'hotel',
  'tag',
  'news',
  'place',
] as const;
