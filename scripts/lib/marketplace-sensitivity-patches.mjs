export function patchMarketplaceSensitivityPrompt(source) {
  const importText = 'readRelevanceResult, relevanceDisposition, type RelevanceResult'
  const start = source.indexOf('  const userPrompt = `Product:')
  const end = source.indexOf('\n  const ctrl', start)
  if (!source.includes(importText) || start < 0 || end < 0) throw new Error('Marketplace prompt contract changed')
  let patched = source.slice(0, start) + '  const userPrompt = buildLegacyRelevanceUserPrompt(item)' + source.slice(end)
  patched = patched.replace(importText, 'readRelevanceResult, relevanceDisposition, buildLegacyRelevanceUserPrompt, type RelevanceResult')
  if (!patched.includes('    const previews: unknown[] = []') || !patched.includes('        if (dryRun) continue')) throw new Error('Marketplace preview contract changed')
  patched = patched.replace('    const previews: unknown[] = []', '    const previews: unknown[] = []\n    const legacyPreviews: unknown[] = []')
  patched = patched.replace('        if (dryRun) continue', '        if (dryRun) { legacyPreviews.push({ staging_id: item.id, judgment: r, decision: disposition }); continue }')
  return patched.replace('jev_previews: previews', 'jev_previews: previews, legacy_previews: legacyPreviews')
}
