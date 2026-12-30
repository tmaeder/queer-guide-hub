export function isAdultVocabulary(url: string) {
  return URL.canParse(url) && /(^|\.)fetlife\.com\.?$/i.test(new URL(url).hostname);
}
