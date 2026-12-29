/**
 * Compare local migration filenames with actual applied history, not the
 * current or previous Git tree. A lower pending version is stranded even on
 * main; a lower already-applied version, or an unapplied version above the
 * remote maximum, is not. The remote snapshot is read only.
 */
export function findStrandedMigrations(files, remoteMap) {
  if (!(remoteMap instanceof Map)) return { status: 'unverified', maxApplied: null, stranded: [] }
  const applied = [...remoteMap.keys()].filter((v) => /^\d{14}$/.test(v) && v !== '00000000000000')
  const maxApplied = applied.reduce((max, v) => max === null || v > max ? v : max, null)
  if (maxApplied === null) return { status: 'verified', maxApplied, stranded: [] }
  const stranded = []
  for (const file of files) {
    // The shared remote-history reader deliberately drops the CLI baseline.
    // This exact schema snapshot is not a pending incremental migration.
    if (file === '00000000000000_baseline.sql') continue
    const match = file.match(/^(\d{14})_.+\.sql$/)
    if (!match) continue
    const version = match[1]
    if (version < maxApplied && !remoteMap.has(version)) stranded.push({ version, file })
  }
  stranded.sort((a, b) => a.file.localeCompare(b.file))
  return { status: 'verified', maxApplied, stranded }
}
