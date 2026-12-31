// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import de from '@/i18n/locales/de.json';
import ru from '@/i18n/locales/ru.json';
import { SearchFailure, ZeroState } from '../ZeroState';

const state = vi.hoisted(() => ({ locale: {} as Record<string, string> }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback: string) => state.locale[key] ?? fallback,
  }),
}));

const diagnostic = "Search is temporarily unavailable. We've been notified.";
const callbacks = {
  onSuggest: vi.fn(),
  onAsk: vi.fn(),
  onAdjustFilters: vi.fn(),
  onRetry: vi.fn(),
  onBrowse: vi.fn(),
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('typed search service failure presentation', () => {
  for (const [language, search] of [
    ['German', de.search],
    ['Russian', ru.search],
  ] as const) {
    it(`shows the ${language} unavailable title and retry without claiming notification`, () => {
      state.locale = Object.fromEntries(
        Object.entries(search)
          .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
          .map(([key, value]) => [`search.${key}`, value]),
      );
      render(
        <ZeroState
          query="Berlin"
          errorKind="unavailable"
          error={diagnostic}
          hasFilters={false}
          {...callbacks}
        />,
      );
      const alert = screen.getByRole('alert');
      expect(within(alert).getByRole('heading', { name: search.unavailableTitle })).toBeTruthy();
      expect(alert.textContent).not.toContain(diagnostic);
      expect(alert.textContent).not.toContain(search.unavailableBody);
      fireEvent.click(within(alert).getByRole('button', { name: search.retry }));
      expect(callbacks.onRetry).toHaveBeenCalledTimes(1);
    });

    it(`keeps partial results and localizes the ${language} inline unavailable alert`, () => {
      state.locale = {
        'search.unavailableTitle': search.unavailableTitle,
        'search.retry': search.retry,
        'search.unavailableBody': search.unavailableBody,
      };
      render(
        <>
          <article>Existing Berlin result</article>
          <SearchFailure
            errorKind="unavailable"
            error={diagnostic}
            inline
            onRetry={callbacks.onRetry}
          />
        </>,
      );
      expect(screen.getByText('Existing Berlin result')).toBeTruthy();
      const alert = screen.getByRole('alert');
      expect(within(alert).getByText(search.unavailableTitle)).toBeTruthy();
      expect(alert.textContent).not.toContain(diagnostic);
      expect(alert.textContent).not.toContain(search.unavailableBody);
      fireEvent.click(within(alert).getByRole('button', { name: search.retry }));
      expect(callbacks.onRetry).toHaveBeenCalledTimes(1);
    });
  }

  it('preserves client error details and the distinct localized generic title', () => {
    state.locale = { 'search.error': de.search.error, 'search.retry': de.search.retry };
    const { rerender } = render(
      <SearchFailure
        errorKind="client_error"
        error="Invalid city filter"
        onRetry={callbacks.onRetry}
      />,
    );
    expect(screen.getByRole('heading', { name: de.search.error })).toBeTruthy();
    expect(screen.getByText('Invalid city filter')).toBeTruthy();
    rerender(
      <SearchFailure
        errorKind="client_error"
        error="Invalid city filter"
        inline
        onRetry={callbacks.onRetry}
      />,
    );
    expect(screen.getByText('Invalid city filter')).toBeTruthy();
    rerender(
      <SearchFailure errorKind="client_error" error={null} inline onRetry={callbacks.onRetry} />,
    );
    expect(screen.getByText(de.search.error)).toBeTruthy();
  });
});
