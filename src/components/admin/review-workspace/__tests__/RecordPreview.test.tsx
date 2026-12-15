/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RecordPreview } from '../RecordPreview';

describe('RecordPreview', () => {
  it('shows identical summaries once while preserving a hidden-field fallback', () => {
    const record = {
      short_description: 'Community  gathering.',
      description: 'Community gathering.',
    };
    const { rerender } = render(<RecordPreview record={record} title="Event" flags={[]} />);
    expect(screen.getByText('Summary')).toBeVisible();
    expect(screen.queryByText('Short summary')).not.toBeInTheDocument();
    rerender(<RecordPreview record={record} title="Event" flags={[]} hide={['description']} />);
    expect(screen.getByText('Short summary')).toBeVisible();
    expect(screen.queryByText('Summary')).not.toBeInTheDocument();
  });
  it('preserves every flagged summary and its proposed change', () => {
    const { container } = render(
      <RecordPreview
        record={{ short_description: 'Community gathering.', description: 'Community gathering.' }}
        title="Event"
        flags={[
          {
            field: 'short_description',
            reason: 'Check summary.',
            proposed: 'Proposed short summary.',
          },
          { field: 'description', reason: 'Check description.', proposed: 'Proposed description.' },
        ]}
      />,
    );
    expect(container.querySelectorAll('[data-review-flag]')).toHaveLength(2);
    expect(screen.getByText('Proposed short summary.')).toBeVisible();
    expect(screen.getByText('Proposed description.')).toBeVisible();
  });
  it('marks the parts under review and still shows the rest of the record', () => {
    const { container } = render(
      <RecordPreview
        record={{ name: 'Bar Phoebe', category: 'bar', accessibility_attributes: [] }}
        title="Bar Phoebe"
        location="Berlin, Germany"
        flags={[
          { field: 'accessibility_attributes', reason: 'Proposed change.', proposed: ['ramp'] },
          { field: 'description', reason: 'Summary: 120–240 characters.' },
        ]}
      />,
    );
    const flagged = container.querySelectorAll('[data-review-flag]');
    expect(flagged).toHaveLength(2);
    expect(flagged[0]).toHaveTextContent('Accessibility');
    expect(flagged[0]).toHaveTextContent('Empty');
    expect(flagged[0]).toHaveTextContent('ramp');
    // A missing field is still shown, because the gap is what must be decided.
    expect(flagged[1]).toHaveTextContent('Summary: 120–240 characters.');
    expect(flagged[1]).toHaveTextContent('Empty');
    // Unflagged fields stay visible below.
    expect(screen.getByText('Category')).toBeInTheDocument();
    expect(screen.getByText('bar')).toBeInTheDocument();
  });
});

it.each([
  ['cover_image_url', 'https://images.example/old', 'https://images.example/new'],
  ['curated_image_url', null, { value: 'https://images.example/curated' }],
  ['cover_photo_url', null, { url: 'https://images.example/photo' }],
])('previews %s proposals inline', (field, current, proposed) => {
  render(
    <RecordPreview
      record={{ [field]: current }}
      title="Berlin"
      flags={[{ field, reason: 'Photo approval', proposed }]}
    />,
  );
  const images = screen.getAllByRole('img');
  expect(images).toHaveLength(current ? 2 : 1);
  expect(images.at(-1)).toHaveAttribute(
    'src',
    typeof proposed === 'string' ? proposed : 'value' in proposed ? proposed.value : proposed.url,
  );
});

it('keeps website proposals as links and rejects unsafe image URLs', () => {
  render(
    <RecordPreview
      record={{}}
      title="Berlin"
      flags={[
        { field: 'website', reason: 'Website', proposed: 'https://example.com' },
        { field: 'cover_image_url', reason: 'Photo', proposed: 'javascript:alert(1)' },
      ]}
    />,
  );
  expect(screen.getByRole('link')).toHaveAttribute('href', 'https://example.com/');
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});
