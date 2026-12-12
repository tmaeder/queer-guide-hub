// Rules for i18n_write_signals() (migration 99991797071187_i18n_translation_atomic_merge).
//
// Machine translations used to be written by reading <field>_i18n, setting one locale in JS
// and writing the whole object back. Two locales landing together erased one another: a write
// that ADDS a key and DROPS another. That signature was 635 of 3,531 i18n writes in 6h on
// 2026-12-12; after the atomic merge it is 0, and any non-zero value is a writer that went back
// to read-modify-write. A purge only drops and a fill only adds, so neither is counted.

export function i18nWriteProblems(s) {
  const errors = [];
  const warnings = [];
  if (!s || s.probe_ok !== true) {
    errors.push('probe returned no data — i18n writes could not be checked');
    return { errors, warnings };
  }
  const writes = Number(s.writes ?? 0);
  if (writes === 0) {
    // The translation fill runs every 2 minutes, so a silent window means it stopped or
    // content_revisions stopped recording i18n columns. Zero lost writes over zero writes
    // is not a pass.
    warnings.push(`no machine *_i18n writes in ${s.window_hours ?? 6}h — the lost-update check measured nothing`);
  }
  const lost = Number(s.add_and_drop ?? 0);
  if (lost > 0) {
    const cols = (Array.isArray(s.by_column) ? s.by_column : [])
      .filter((c) => Number(c.add_and_drop ?? 0) > 0)
      .map((c) => `${c.column} ${c.add_and_drop}/${c.writes}`)
      .join(', ');
    errors.push(
      `${lost} of ${writes} *_i18n write(s) in ${s.window_hours ?? 6}h added one key and dropped another — ` +
        `a writer is doing read-modify-write again (${cols}). Use merge_i18n_translation / merge_listing_i18n.`,
    );
  }
  return { errors, warnings };
}
