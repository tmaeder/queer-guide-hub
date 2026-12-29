import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import { SITUATIONS } from '../situations';

type Tree = { [key: string]: string | Tree };

const localeFiles = import.meta.glob<{ default: Tree }>('../../../i18n/locales/*.json', {
  eager: true,
});

function read(tree: Tree, path: string): string | undefined {
  const value = path
    .split('.')
    .reduce<string | Tree | undefined>(
      (node, part) => (typeof node === 'object' ? node[part] : undefined),
      tree,
    );
  return typeof value === 'string' ? value : undefined;
}

/** Every key SituationGuide reads for a situation, with its English fallback. */
const texts = SITUATIONS.flatMap((s) => {
  const key = `help.need.${s.id}`;
  return [
    [`${key}.label`, s.label],
    [`${key}.hint`, s.hint],
    ...(s.urgent ? [[`${key}.urgent`, s.urgent]] : []),
    ...s.steps.map((step, i) => [`${key}.step_${i + 1}`, step]),
    ...s.links.map((l) => [`help.need_link.${l.to.replace('/tags/', '')}`, l.label]),
    ...s.external.map((e) => [`help.need_service.${e.id}`, e.note]),
  ] as [string, string][];
});

describe('help situations', () => {
  it('keep the fallback text equal to en.json', () => {
    for (const [key, text] of texts) expect(read(en as Tree, key), key).toBe(text);
  });

  it.each(Object.entries(localeFiles))('state the same numbers in %s', (_file, locale) => {
    const numbers = (text: string) => (text.match(/\d+/g) ?? []).sort();
    for (const [key, text] of texts) {
      const translated = read(locale.default, key);
      expect(translated, key).toBeTruthy();
      expect(numbers(translated!), key).toEqual(numbers(text));
    }
  });
});
