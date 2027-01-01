import { describe, expect, it } from 'vitest';
import { SITUATIONS } from '../situations';

const files = import.meta.glob<{ help: Record<string, unknown> }>('../../../i18n/locales/*.json', {
  eager: true,
  import: 'default',
});
const locales = Object.fromEntries(
  Object.entries(files).map(([path, data]) => [path.match(/(\w+)\.json$/)![1], data.help]),
);

/** Names that stay the same in every language, so they have no key. */
const UNTRANSLATED_LINKS = ['pep', 'prep', 'doxy-pep', 'u-equals-u', 'chemsex', 'ghb'];

const expected: Record<string, string> = {};
for (const s of SITUATIONS) {
  const key = `need.${s.id}`;
  expected[`${key}.label`] = s.label;
  expected[`${key}.hint`] = s.hint;
  if (s.urgent) expected[`${key}.urgent`] = s.urgent;
  s.steps.forEach((step, i) => (expected[`${key}.step_${i + 1}`] = step));
  s.external.forEach((e, i) => (expected[`${key}.service_${i + 1}`] = e.note));
  for (const l of s.links) {
    const slug = l.to.split('/').pop()!;
    if (!UNTRANSLATED_LINKS.includes(slug)) expected[`need_links.${slug}`] = l.label;
  }
}

const read = (help: Record<string, unknown>, key: string) =>
  key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], help);

describe('help situations i18n', () => {
  it('en.json matches the fallbacks in situations.ts', () => {
    expect(Object.keys(locales)).toHaveLength(11);
    for (const [key, value] of Object.entries(expected)) {
      expect(read(locales.en, key), key).toBe(value);
    }
  });

  it.each(Object.keys(locales).filter((l) => l !== 'en'))('%s translates every sentence', (l) => {
    for (const [key, value] of Object.entries(expected)) {
      const translated = read(locales[l], key);
      expect(translated, key).toBeTruthy();
      if (value.split(' ').length > 2) expect(translated, key).not.toBe(value);
    }
  });
});
