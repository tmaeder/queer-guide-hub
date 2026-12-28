const urlFields = new Set(['website', 'url', 'source_url', 'image_url']);

export function qualityInput(source: Record<string, unknown>) {
  const text: Record<string, unknown> = {};
  const issues: { field: string; severity: 'medium' | 'high'; message: string }[] = [];
  for (const [field, value] of Object.entries(source)) {
    if (field.endsWith('_id')) continue;
    if (!urlFields.has(field)) {
      text[field] = value;
      continue;
    }
    if (typeof value !== 'string' || !value.trim()) continue;
    // The model cannot observe redirects, reachability or domain ownership.
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) {
        issues.push({ field, severity: 'high', message: 'Use an HTTP or HTTPS web address.' });
      }
    } catch {
      issues.push({ field, severity: 'medium', message: 'Check the format of this web address.' });
    }
  }
  if (!Object.keys(text).length && !issues.length) {
    issues.push({
      field: Object.keys(source)[0] ?? 'record',
      severity: 'medium',
      message: 'No editorial text available. Check manually.',
    });
  }
  return { text, issues };
}

export function qualityOutput(output: unknown, input: ReturnType<typeof qualityInput>) {
  const audit = output as {
    quality_score: number;
    issues: { field: string; severity: string; message: string }[];
    suggestions?: { field: string; value: unknown }[];
  };
  if (
    !Number.isFinite(audit?.quality_score) || audit.quality_score < 0 ||
    audit.quality_score > 100 ||
    !Array.isArray(audit.issues) || !audit.issues.every((i) =>
      typeof i?.field === 'string' &&
      typeof i.message === 'string' && ['high', 'medium', 'low'].includes(i.severity)
    )
  ) return null;
  if (audit.issues.some((i) => i.severity === 'high' && !Object.hasOwn(input.text, i.field))) {
    return null;
  }
  const issues = audit.issues.filter((i) => Object.hasOwn(input.text, i.field));
  return {
    quality_score: audit.quality_score,
    issues: [...input.issues, ...issues],
    suggestions: Array.isArray(audit.suggestions)
      ? audit.suggestions.filter((s) =>
        typeof s?.value === 'string' && issues.some((i) => i.field === s.field)
      )
      : [],
  };
}
