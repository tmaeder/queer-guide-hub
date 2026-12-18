/** OSM's unit and floor tags as one supplement line ("Unit 4, Floor 2"), or undefined. */
export function osmAddressExtra(tags: Record<string, string>): string | undefined {
  const parts = [
    tags['addr:unit'] ? `Unit ${tags['addr:unit']}` : '',
    tags['addr:floor'] ? `Floor ${tags['addr:floor']}` : '',
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : undefined
}
