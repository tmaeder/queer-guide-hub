/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const useCountryQualityHealth = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useCountryQualityHealth', () => ({ useCountryQualityHealth }));

import { CountryQualityPanel } from '../CountryQualityPanel';

const health = {
  probe_ok: true,
  generated_at: '2026-09-25T00:00:00Z',
  totals: { countries: 250, indexable: 241, publication_ready: 250, blocked: 0 },
  dimensions: { editorial: 66.2 },
  issues: {},
  backlogs: {
    editorial_review: 108,
    translation_review: 1330,
    image_review: 91,
    category_other: 0,
    region_review: 0,
    unresolved_geography: 0,
  },
  review_readiness: {
    editorial: { total: 108, ready: 108, blocked: 0, issues: { missing_evidence: 0 } },
    translation: { total: 1330, ready: 1328, blocked: 2, issues: { stale_source: 2 } },
    image: { total: 91, ready: 91, blocked: 0, issues: { missing_license: 0 } },
  },
  samples: [],
};

function renderPanel() {
  return render(
    <MemoryRouter>
      <CountryQualityPanel />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useCountryQualityHealth.mockReturnValue({
    data: health,
    error: null,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  });
});

describe('CountryQualityPanel review readiness', () => {
  it('shows ready and blocked counts with deterministic issue reasons', () => {
    renderPanel();

    expect(screen.getByText('Review readiness')).toBeTruthy();
    expect(screen.getByText('108 ready')).toBeTruthy();
    expect(screen.getByText('2 blocked')).toBeTruthy();
    expect(screen.getByText(/Stale source · 2/)).toBeTruthy();
  });

  it('fails closed when the readiness payload is unavailable', () => {
    useCountryQualityHealth.mockReturnValue({
      data: { ...health, review_readiness: undefined },
      error: null,
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    });

    renderPanel();

    expect(screen.getByText(/Readiness unavailable/)).toBeTruthy();
    expect(screen.queryByText('0 ready')).toBeNull();
  });
});
