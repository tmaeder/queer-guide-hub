// NumberFormat construction is much more expensive than formatting a value.
// Share immutable formatter configuration across rows and renders. Bound the
// cache so uncommon locale/currency combinations cannot accumulate forever.
const MAX_FORMATTERS = 64;
const formatters = new Map<string, Intl.NumberFormat>();

export function getNumberFormatter(
  locale?: string,
  options?: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = JSON.stringify([locale, options]);
  const cached = formatters.get(key);
  if (cached) {
    // Refresh recency so frequently used display formats survive rare ones.
    formatters.delete(key);
    formatters.set(key, cached);
    return cached;
  }

  // Construct before eviction: invalid options must still throw and must not
  // discard a useful cached formatter.
  const formatter = new Intl.NumberFormat(locale, options);
  if (formatters.size >= MAX_FORMATTERS) {
    const oldest = formatters.keys().next().value;
    if (oldest !== undefined) formatters.delete(oldest);
  }
  formatters.set(key, formatter);
  return formatter;
}
