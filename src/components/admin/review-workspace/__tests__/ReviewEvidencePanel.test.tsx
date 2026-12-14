import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { ReviewEvidencePanel } from '../ReviewEvidencePanel';
import { reviewCitations, reviewHttpUrl } from '../reviewEvidence';
const state = vi.hoisted(() => ({ context: {} as Record<string, unknown>, reload: vi.fn() }));
vi.mock('@/hooks/useReviewContext', () => ({
  useReviewContext: () => ({ ...state.context, refetch: state.reload }),
}));
const item = {
  queue_type: 'liveness',
  title: 'Community centre',
  created_at: '2026-10-20T12:00:00Z',
  confidence_score: 0.8,
  meta: {},
} as ReviewItem;
beforeEach(() => {
  state.context = {};
  state.reload.mockReset();
});
describe('review evidence', () => {
  it('shows the actual curated city image and coordinates when reviewing geography or media', () => {
    state.context = {
      data: {
        record: {
          name: 'Example city',
          curated_image_url: 'https://example.org/curated.jpg',
          image_url: 'https://example.org/old.jpg',
          latitude: 47.37,
          longitude: 8.54,
        },
        location: 'Switzerland',
        signals: [],
      },
    };
    render(<ReviewEvidencePanel item={{ ...item, queue_type: 'geography' }} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://example.org/curated.jpg');
    expect(screen.getByText('47.37')).toBeInTheDocument();
    expect(screen.getByText('8.54')).toBeInTheDocument();
  });
  it('shows the current identity, quoted sources and timestamped signals on the decision page', () => {
    state.context = {
      data: {
        record: {
          name: 'Community centre',
          address: '42 Main Street',
          website: 'https://example.org',
        },
        location: 'Zürich, Switzerland',
        signals: [
          {
            signal_kind: 'http_status',
            verdict: 'dead',
            observed_at: '2026-10-20',
            details: { status: 404 },
          },
        ],
      },
    };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          meta: {
            citations: [
              { url: 'https://example.org/update', quote: 'We have moved to 42 Main Street.' },
            ],
          },
        }}
      />,
    );
    expect(screen.getByText('Record details · Zürich, Switzerland')).toBeVisible();
    expect(screen.getByText('42 Main Street')).toBeVisible();
    expect(screen.getByText(/We have moved/)).toBeVisible();
    fireEvent.click(screen.getByText(/Existence signals/));
    expect(screen.getByText(/404/)).toBeVisible();
    expect(screen.getByText(/does not prove closure/)).toBeVisible();
  });
  it('makes unavailable evidence explicit and supports retrying a failed live read', () => {
    state.context = { isError: true };
    render(<ReviewEvidencePanel item={item} />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.queryByRole('region', { name: 'Source evidence' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(state.reload).toHaveBeenCalledOnce();
  });
  it('distinguishes live values from the proposal snapshot', () => {
    state.context = { data: { record: { category: 'bar' }, location: null, signals: [] } };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'quality-other',
          meta: { field: 'category', current_value: 'club', proposed_value: 'cafe' },
        }}
      />,
    );
    expect(screen.getByText('Current').parentElement).toHaveTextContent('bar');
    expect(screen.getByText('Proposed').parentElement).toHaveTextContent('cafe');
  });
  it('does not treat arbitrary metadata or unsafe links as sources', () => {
    expect(reviewHttpUrl('javascript:alert(1)')).toBeNull();
    expect(reviewHttpUrl('https://user:secret@example.org')).toBeNull();
    expect(
      reviewCitations({
        unrelated: 'https://example.org',
        evidence: { url: 'javascript:alert(1)' },
      }),
    ).toEqual([]);
    expect(
      reviewCitations({ citations: [{ url: 'https://example.org', quote: 'Source quotation' }] }),
    ).toHaveLength(1);
  });
  it('states the country check in one sentence with a link to the pin', () => {
    state.context = {
      data: { record: { latitude: 0, longitude: -160 }, location: null, signals: [] },
    };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'geography',
          meta: { checks: { country_match: false, country_code: 'US', polygon_country: null } },
        }}
      />,
    );
    expect(screen.getByText(/The pin is in no country/)).toHaveTextContent('Filed under US');
    expect(screen.getByRole('link', { name: /View pin on map/ })).toHaveAttribute(
      'href',
      expect.stringContaining('mlat=0&mlon=-160'),
    );
  });
});

it('previews cover photos from proposal snapshots when record is unavailable', () => {
  render(
    <ReviewEvidencePanel
      item={{
        ...item,
        queue_type: 'quality-other',
        meta: {
          field: 'cover_image_url',
          current_value: 'https://example.org/current.jpg',
          proposed_value: { value: 'https://example.org/proposed.jpg' },
        },
      }}
    />,
  );
  expect(screen.getAllByRole('img').map((img) => img.getAttribute('src'))).toEqual([
    'https://example.org/current.jpg',
    'https://example.org/proposed.jpg',
  ]);
  fireEvent.click(screen.getAllByRole('button', { name: 'Cover image url' })[1]);
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByRole('link', { name: /Open original/ })).toHaveAttribute(
    'href',
    'https://example.org/proposed.jpg',
  );
});

it('shows failed photo loading explicitly and recovers for next proposal', () => {
  const photoItem = {
    ...item,
    meta: { field: 'cover_image_url', proposed_value: 'https://example.org/broken.jpg' },
  };
  const { rerender } = render(<ReviewEvidencePanel item={photoItem} />);
  fireEvent.error(screen.getByRole('img'));
  expect(screen.getByText(/Image could not be loaded/)).toBeVisible();
  rerender(
    <ReviewEvidencePanel
      item={{
        ...photoItem,
        meta: { ...photoItem.meta, proposed_value: 'https://example.org/next.jpg' },
      }}
    />,
  );
  expect(screen.getByRole('img')).toHaveAttribute('src', 'https://example.org/next.jpg');
});
