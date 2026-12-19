/**
 * City the homepage features when the visitor's region has no city (no geo, no
 * profile). Its own module, with no imports, so the edge preload
 * (functions/_lib/homeHeroPreload.ts) can read it without pulling React in.
 */
export const HOME_FALLBACK_CITY_SLUG = 'zuerich';
