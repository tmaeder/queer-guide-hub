/**
 * The page a news article or podcast episode should link out to.
 *
 * `news_articles.url` is the item's unique key, not always a page: for ~2,800
 * podcast episodes it is the MP3 behind an ad tracker (pscrb.fm, podtrac,
 * gum.fm…), and for ~2,150 it is the feed's GUID ("Buzzsprout-19723536",
 * "gid://art19-episode-locator/…"). Linking those sends a reader to a raw
 * audio download or nowhere. Use the item's own page when it is one, else the
 * show's own website, else nothing.
 */
const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;

function isWebPage(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') && !AUDIO_FILE.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export function newsOriginalPage(
  url: string | null | undefined,
  sourceWebsite: string | null | undefined,
): string | null {
  if (isWebPage(url)) return url;
  if (isWebPage(sourceWebsite)) return sourceWebsite;
  return null;
}
