import { describe, expect, it } from 'vitest';
import { groupBySection, type SocialAccount } from '@/lib/socialAccounts';

const link = (url: string, section?: string): SocialAccount => ({
  platform: 'Website',
  url,
  section,
});

describe('groupBySection', () => {
  it('keeps stored order and starts a new heading only when the section changes', () => {
    const groups = groupBySection([
      link('a'),
      link('b', 'Shop'),
      link('c', ' Shop '),
      link('d', 'Fan sites'),
      link('e', 'Shop'),
    ]);
    expect(groups.map((g) => [g.section, g.accounts.map((a) => a.url)])).toEqual([
      ['', ['a']],
      ['Shop', ['b', 'c']],
      ['Fan sites', ['d']],
      ['Shop', ['e']],
    ]);
  });
});
