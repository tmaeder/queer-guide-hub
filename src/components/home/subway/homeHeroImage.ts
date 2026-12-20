/**
 * The homepage hero photo's responsive attributes. HomeCityFeature renders
 * with them and functions/_lib/homeHeroPreload.ts preloads with them; the
 * preload only helps if the browser picks the same srcset candidate for both.
 */
export const HOME_HERO_SIZES = '(min-width: 1600px) 800px, (min-width: 1024px) 51vw, 92vw';
/** The `cover` role's default widths in <Image>, pinned here so they cannot drift. */
export const HOME_HERO_WIDTHS = [320, 480, 640, 800, 1200];
/** City the homepage features when the visitor's region has no city. */
export const HOME_FALLBACK_CITY_SLUG = 'zuerich';
