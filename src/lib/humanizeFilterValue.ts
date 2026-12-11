/** "top_vers" / "bear-cub" → "Top Vers" / "Bear Cub", for filter options and chips. */
export function humanizeFilterValue(value: string) {
  return value.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
