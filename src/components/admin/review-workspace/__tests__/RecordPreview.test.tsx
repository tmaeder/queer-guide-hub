/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RecordPreview } from '../RecordPreview';

describe('RecordPreview', () => {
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
    expect(flagged[0]).toHaveTextContent('Review · Accessibility');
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
