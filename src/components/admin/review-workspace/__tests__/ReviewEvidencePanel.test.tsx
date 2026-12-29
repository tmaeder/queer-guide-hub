import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { ReviewEvidencePanel } from '../ReviewEvidencePanel';
import { reviewCitations, reviewHttpUrl } from '../reviewEvidence';
import { ReviewListRow } from '../ReviewListRow';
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
  it('shows group request messages and applicant identity beside the decision', () => {
    state.context = {
      data: {
        record: { name: 'Hiking group' },
        signals: [],
        related: { label: 'Applicant', record: { display_name: 'Sam Rivera' } },
      },
    };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'group-requests',
          meta: { message: 'I would like to join the weekend hikes.', group_name: 'Hiking group' },
        }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Review request' })).toHaveTextContent(
      'I would like to join the weekend hikes.',
    );
    expect(screen.getByRole('region', { name: 'Applicant' })).toHaveTextContent('Sam Rivera');
  });
  it('shows feedback text without requiring technical details or an entity record', () => {
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'feedback',
          meta: { description: 'The search resets my city selection.' },
        }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Review request' })).toHaveTextContent(
      'The search resets my city selection.',
    );
  });
  it('shows both tag identities and the record being merged', () => {
    state.context = {
      data: {
        record: { name: 'Canonical tag' },
        signals: [],
        related: {
          label: 'Tag to merge',
          record: { name: 'Duplicate tag', description: 'A different definition' },
        },
      },
    };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'tag-merges',
          meta: { canonical_name: 'Canonical tag', duplicate_name: 'Duplicate tag' },
        }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Tag merge direction' })).toHaveTextContent(
      'Duplicate tag',
    );
    expect(screen.getByRole('region', { name: 'Tag merge direction' })).toHaveTextContent(
      'Canonical tag',
    );
    expect(screen.getByRole('region', { name: 'Tag to merge' })).toHaveTextContent(
      'A different definition',
    );
  });
  it('keeps classification reasons visible with the source record', () => {
    state.context = { data: { record: { name: 'Churchill' }, signals: [] } };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'venue-kind',
          meta: { proposal: { reason: 'matches_city_name' } },
        }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Classification proposal' })).toHaveTextContent(
      'matching place name alone',
    );
  });
  it('distinguishes same-name proposals by field and language in the worklist', () => {
    render(
      <ReviewListRow
        item={{ ...item, content_type: 'venues', meta: { field: 'editorial_hook', locale: 'fr' } }}
        active={false}
        onSelect={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Community centre, Venue, editorial hook · FR' }),
    ).toHaveTextContent('editorial hook · FR');
  });
  it('shows nested enrichment proposals as current and proposed values, with target language', () => {
    state.context = { data: { record: { description: 'Current live description' }, signals: [] } };
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'tag-enrichment',
          meta: {
            suggestion_type: 'translation',
            locale: 'pt',
            current_value: { value: 'Original source' },
            proposed_value: { field: 'description', value: 'Descrição proposta' },
          },
        }}
      />,
    );
    expect(screen.getByLabelText('Proposal target')).toHaveTextContent(
      'Description · PT translation',
    );
    expect(screen.getByText('Current').parentElement).toHaveTextContent('Current live description');
    expect(screen.getByText('Proposed').parentElement).toHaveTextContent('Descrição proposta');
  });
  it('keeps a new tag proposal visible when there is no field or current record', () => {
    render(
      <ReviewEvidencePanel
        item={{
          ...item,
          queue_type: 'tag-enrichment',
          meta: {
            suggestion_type: 'tag',
            proposed_value: { name: 'same-sex desire', slug: 'same-sex-desire' },
          },
        }}
      />,
    );
    expect(screen.getByRole('region', { name: 'What would change' })).toHaveTextContent(
      'same-sex desire',
    );
  });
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

describe('historical Swiss directory service context', () => {
  const proposal = {
    ...item,
    queue_type: 'tags',
    source: 'entity-tag-rules-v1',
    entity_table: 'organization',
    entity_id: 'branch-40',
    title: 'hepatitis-testing',
  } as ReviewItem;
  const record = {
    id: 'branch-40',
    name: 'SIPE Siders',
    address: 'Rue Rainer Maria Rilke 4',
    postal_code: '3960',
    website: 'https://www.sipe-vs.ch/',
    field_provenance: {
      source: {
        name: 'aids-ch',
        registry: 'repertoire-sante-sexuelle.ch',
        external_id: '40',
        fetched_at: '2026-08-31T04:25:03Z',
        url: 'https://aids.ch/en/addresses/',
        feed_url: 'https://private.example/secret',
      },
    },
    enrichment_status: {
      'aids-ch': {
        offered_tests: ['HIV', 'Hepatitis C'],
        service_channels: ['with an interpreter upon request'],
        healthcare_services: ['Medical abortion'],
      },
    },
  };
  it('shows only recorded hepatitis type, exact branch, import date and private/unverified warning', () => {
    state.context = { data: { record, signals: [] } };
    render(<ReviewEvidencePanel item={proposal} />);
    const evidence = screen.getByRole('region', {
      name: 'Historical registry evidence',
    });
    expect(evidence).toHaveTextContent('branch #40');
    expect(evidence).toHaveTextContent('Rue Rainer Maria Rilke 4');
    expect(evidence).toHaveTextContent('2026-08-31');
    expect(evidence).toHaveTextContent('Hepatitis C');
    expect(evidence).not.toHaveTextContent('Hepatitis A/B');
    expect(evidence).toHaveTextContent('unverified');
    expect(evidence).toHaveTextContent('not a current service confirmation');
    expect(evidence).not.toHaveTextContent('private.example');
    expect(screen.getByRole('link', { name: 'Original registry' })).toHaveAttribute(
      'href',
      'https://aids.ch/en/addresses/',
    );
  });
  it('preserves request and treatment type qualifiers', () => {
    state.context = { data: { record, signals: [] } };
    const { rerender } = render(
      <ReviewEvidencePanel item={{ ...proposal, title: 'interpreter-available' }} />,
    );
    expect(screen.getByRole('region', { name: 'Historical registry evidence' })).toHaveTextContent(
      'with an interpreter upon request',
    );
    rerender(<ReviewEvidencePanel item={{ ...proposal, title: 'abortion-care' }} />);
    const evidence = screen.getByRole('region', {
      name: 'Historical registry evidence',
    });
    expect(evidence).toHaveTextContent('Medical abortion');
    expect(evidence).not.toHaveTextContent('Surgical abortion');
    expect(evidence).toHaveTextContent('Counselling or referral is not proof');
  });
  it('does not reuse stale UI record or infer a test from unrelated service details', () => {
    state.context = {
      data: { record: { ...record, id: 'different-branch' }, signals: [] },
    };
    const { rerender } = render(<ReviewEvidencePanel item={proposal} />);
    expect(
      screen.queryByRole('region', { name: 'Historical registry evidence' }),
    ).not.toBeInTheDocument();
    state.context = {
      data: {
        record: {
          ...record,
          enrichment_status: {
            'aids-ch': {
              offered_tests: ['HIV'],
              offered_vaccinations: ['Hepatitis C'],
            },
          },
        },
        signals: [],
      },
    };
    rerender(<ReviewEvidencePanel item={proposal} />);
    expect(
      screen.queryByRole('region', { name: 'Historical registry evidence' }),
    ).not.toBeInTheDocument();
  });
});

it('compares regions up front, preserves group warnings and folds the raw finding', () => {
  render(
    <ReviewEvidencePanel
      item={{
        ...item,
        queue_type: 'general-review',
        meta: {
          review_type: 'city_link_conflict',
          details: {
            reason: 'region conflict',
            linked_city: 'Newark',
            linked_region: 'US-NJ',
            expected_region: 'US-DE',
            member_count: 6,
            restricted: true,
            mapping_source: 'Example',
          },
        },
      }}
    />,
  );
  expect(screen.getByText('Newark · US-NJ')).toBeVisible();
  expect(screen.getByText('Conflicting region')).toBeVisible();
  expect(screen.getByText(/Original finding: 6 records/)).toBeVisible();
  expect(screen.getByText(/Protected location/)).toBeVisible();
  expect(screen.getByText('Original finding').closest('details')).not.toHaveAttribute('open');
});

it('shows original and current public mapping counts without implying all original records remain affected', () => {
  state.context = {
    data: {
      record: { name: 'Long Island' },
      signals: [],
      cityMappingScope: {
        assessment: 'changed',
        original_count: 55,
        still_linked_count: 34,
        changed_link_count: 21,
        unavailable_count: 0,
        current_mapping_count: 34,
        evidence_current: false,
      },
    },
  };
  render(
    <ReviewEvidencePanel
      item={{
        ...item,
        queue_type: 'general-review',
        meta: {
          review_type: 'city_link_conflict',
          details: {
            reason: 'non settlement',
            linked_city: 'Long Island',
            member_type: 'event',
            member_count: 55,
            restricted: false,
            mapping_source: 'gaycities',
            evidence: 'snapshot',
          },
        },
      }}
    />,
  );
  expect(screen.getByText('Original finding: 55 records from gaycities.')).toBeVisible();
  expect(screen.getByText('34 of 55 original records still link to this city.')).toBeVisible();
  expect(screen.getByText(/21 changed links; 0 unavailable/)).toBeVisible();
  expect(screen.getByText(/This snapshot has changed/)).toBeVisible();
  expect(screen.queryByText(/One decision affects/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh mapping evidence' }));
  expect(state.reload).toHaveBeenCalledOnce();
});
