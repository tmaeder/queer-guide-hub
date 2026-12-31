/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/hooks/useSearchIntelligence', () => ({
  callSearchIntelligence: vi
    .fn()
    .mockResolvedValue({
      success: true,
      data: [{ entity_type: 'event', entity_id: 'event-id', title: '(untitled)', score: 0 }],
    }),
}));
vi.mock('@/lib/visibilityScore', () => ({
  assertVisibilityResult: (x: unknown) => x,
  recomputeVisibilityScore: (x: unknown) => x,
  scoreLabel: () => 'medium',
  VISIBILITY_AXES: ['tags', 'geo', 'images', 'dates', 'text', 'synonyms', 'queries'],
}));

import { IngestionQualityTab } from '../IngestionQualityTab';

describe('IngestionQualityTab', () => {
  it('identifies unnamed records by type and ID', async () => {
    const { container } = render(<IngestionQualityTab />);
    expect(await screen.findByText('event · event-id')).toBeInTheDocument();
    expect(container.textContent).not.toContain('(untitled)');
  });
});
