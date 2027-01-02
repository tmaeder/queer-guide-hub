import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import i18n from '@/i18n';
import de from '@/i18n/locales/de.json';
import { StatusLegend } from '../StatusLegend';

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe('StatusLegend', () => {
  it('names every mark, in the order live to other', () => {
    render(<StatusLegend />);
    const items = within(screen.getByRole('list', { name: 'Status marks' })).getAllByRole(
      'listitem',
    );
    expect(
      items.map((item) => [
        item.querySelector('.status-mark')?.getAttribute('data-status-tone'),
        item.textContent,
      ]),
    ).toEqual([
      ['live', 'Live'],
      ['review', 'Needs review'],
      ['blocked', 'Rejected or cancelled'],
      ['off', 'Draft or archived'],
      ['none', 'Other status'],
    ]);
  });

  it('keeps the English console independent of the public language', async () => {
    i18n.addResourceBundle('de', 'translation', de, true, true);
    await act(() => i18n.changeLanguage('de'));
    render(<StatusLegend language="en" />);
    expect(screen.getByText('Needs review')).toBeInTheDocument();
    expect(i18n.language).toBe('de');
  });

  it('follows a language change without a reload', async () => {
    i18n.addResourceBundle('de', 'translation', de, true, true);
    render(<StatusLegend />);
    await act(() => i18n.changeLanguage('de'));
    expect(screen.getByRole('list', { name: 'Statuszeichen' })).toBeInTheDocument();
    expect(screen.getByText('Zu prüfen')).toBeInTheDocument();
    expect(screen.queryByText('Needs review')).not.toBeInTheDocument();
  });
});
