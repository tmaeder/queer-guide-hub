import { describe, it, expect } from 'vitest';
import { newsArticleStateLabel } from '../newsArticleState';

describe('newsArticleStateLabel', () => {
  it('names the quality-check axis instead of printing raw values', () => {
    expect(newsArticleStateLabel({ quality_status: 'passed' })).toBe('Quality check: Passed');
    expect(newsArticleStateLabel({ quality_status: 'review' })).toBe('Quality check: Needs review');
    expect(newsArticleStateLabel({ quality_status: null })).toBe('Quality check: Not run');
  });

  it('lets record state win over the quality check', () => {
    expect(newsArticleStateLabel({ duplicate_of_id: 'x', quality_status: 'passed' })).toBe(
      'Merged into another article',
    );
    expect(newsArticleStateLabel({ archived_at: '2026-01-01', quality_status: 'passed' })).toBe(
      'Archived',
    );
  });
});
