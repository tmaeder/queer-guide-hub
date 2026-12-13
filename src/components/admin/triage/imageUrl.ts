const IMAGE_FIELD =
  /^(?:(?:curated|cover|hero|featured|thumbnail|profile)_)?(?:image|photo|portrait|logo)s?(?:_url)?$/;
const IMAGE_PATH = /\.(?:jpe?g|png|webp|gif|avif|svg)$/i;
const IMAGE_HOSTS = new Set(['img.queer.guide', 'images.unsplash.com']);

/**
 * An image in review is shown as a picture, not as its URL. Decided by the field
 * name when the caller knows it, otherwise by the URL itself (file type or a known
 * image host), so callers that pass only a value get previews too.
 */
export function isImageUrl(url: string, field?: string): boolean {
  if (field && IMAGE_FIELD.test(field)) return true;
  try {
    const parsed = new URL(url);
    return IMAGE_HOSTS.has(parsed.hostname) || IMAGE_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}
