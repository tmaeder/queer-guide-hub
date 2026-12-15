/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EntityPreviewCard } from '../EntityPreviewCard';
import { ReviewDecisionHeader } from '@/components/admin/review-workspace/ReviewDecisionHeader';
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: vi.fn() }),
}));

describe('EntityPreviewCard', () => {
  it('uses the stored excerpt when the quality summary is blank', () => {
    render(
      <EntityPreviewCard
        item={{ queue_type: 'news-quality', entity_table: 'news_articles', meta: {} } as never}
        entityData={{ excerpt: 'Stored article summary', quality_decision: { excerpt: '   ' } }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Article quality findings' })).toHaveTextContent(
      'Stored article summary',
    );
  });
  it('shows the reviewed article summary instead of the raw byline and hides redundant confidence', () => {
    const item = {
      queue_type: 'news-quality',
      entity_table: 'news_articles',
      title: 'Inclusive school forms',
      confidence_score: 1,
      meta: {},
      suggested_action: 'approve',
    } as never;
    render(
      <>
        <ReviewDecisionHeader item={item} />
        <EntityPreviewCard
          item={item}
          entityData={{
            excerpt: 'Author bio and an unfinished opening paragraph',
            content: 'Full article text',
            quality_decision: {
              excerpt:
                'An LGBTQ+ parent describes changing school forms to include diverse families.',
              confidence: 0.88,
            },
          }}
        />
      </>,
    );
    const findings = screen.getByRole('region', { name: 'Article quality findings' });
    expect(findings).toHaveTextContent(
      'An LGBTQ+ parent describes changing school forms to include diverse families.',
    );
    expect(findings).not.toHaveTextContent('Author bio');
    expect(screen.queryByText(/Suggested:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/100% at detection/)).not.toBeInTheDocument();
  });
  it('shows the actual target of a tag suggestion using a singular source type', () => {
    render(
      <EntityPreviewCard
        item={
          {
            queue_type: 'tags',
            entity_table: 'event',
            title: 'berlin',
            meta: { reason: 'Check source' },
          } as never
        }
        entityData={{ name: 'Berlin Pride opening', description: 'Target event details' }}
      />,
    );
    expect(screen.getByText('Berlin Pride opening')).toBeVisible();
    expect(screen.getByText('Target event details')).toBeVisible();
    expect(screen.getByText('Check source')).toBeVisible();
  });
  it('shows identical article prose once and keeps differing proposed prose visible', () => {
    const item = {
      queue_type: 'news-quality',
      entity_table: 'news_articles',
      title: 'Article',
      meta: {},
    } as never;
    const { rerender } = render(
      <EntityPreviewCard
        item={item}
        entityData={{
          content: 'Current article text.',
          quality_decision: { reason: 'Check sourcing', cleaned_body: 'Current article text.' },
        }}
      />,
    );
    expect(screen.getAllByText('Current article text.')).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Article quality findings' })).not.toHaveTextContent(
      'Current article text.',
    );
    rerender(
      <EntityPreviewCard
        item={item}
        entityData={{
          content: 'Current article text.',
          quality_decision: { reason: 'Check sourcing', cleanedBody: 'Changed article text.' },
        }}
      />,
    );
    expect(
      screen.getByRole('region', { name: 'Proposed article text', hidden: true }),
    ).toHaveTextContent('Changed article text.');
    expect(screen.getAllByText('Current article text.')).toHaveLength(1);
  });
  it('shows actual guide prose for CMS publication review', () => {
    render(
      <EntityPreviewCard
        item={
          { queue_type: 'content', entity_table: 'guides', title: 'Guide draft', meta: {} } as never
        }
        entityData={{
          dek: 'Short guide introduction',
          intro_md: 'Guide prose under review',
          pick_count: 3,
          review_sections: ['Detailed guide section'],
          review_picks: [
            {
              name: 'Named guide pick',
              rationale: 'Evidence for the pick',
              safety_note: 'Access restriction',
            },
          ],
        }}
      />,
    );
    expect(screen.getByText('Guide prose under review')).toBeVisible();
    expect(screen.getByText('Guide picks')).toBeVisible();
    expect(screen.getByText('Detailed guide section')).toBeVisible();
    expect(screen.getByText('Named guide pick')).toBeVisible();
    expect(screen.getByText('Evidence for the pick')).toBeVisible();
    expect(screen.getByText('Access restriction')).toBeVisible();
  });
  it('keeps tag suggestions visible alongside their current target record', () => {
    render(
      <EntityPreviewCard
        item={
          {
            queue_type: 'tags',
            entity_table: 'venues',
            title: 'Local bar',
            meta: { suggested_tags: ['Live music'] },
          } as never
        }
        entityData={{ name: 'Local bar', description: 'Venue description' }}
      />,
    );
    expect(screen.getByText('Live music')).toBeVisible();
    expect(screen.getByText('Venue description')).toBeVisible();
  });
  it('shows the full article and quality findings before a news decision', () => {
    render(
      <EntityPreviewCard
        item={
          {
            queue_type: 'news-quality',
            entity_table: 'news_articles',
            title: 'Article',
            meta: {},
          } as never
        }
        entityData={{
          content: 'Full article under review.',
          quality_decision: { reason: 'Missing source attribution' },
        }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Article text', hidden: true })).not.toBeVisible();
    expect(screen.getByRole('region', { name: 'Article text', hidden: true })).toHaveTextContent(
      'Full article under review.',
    );
    expect(screen.getByRole('region', { name: 'Article quality findings' })).toHaveTextContent(
      'Missing source attribution',
    );
  });
  it('shows milestone dates from the live record', () => {
    render(
      <EntityPreviewCard
        item={
          {
            queue_type: 'milestone-review',
            entity_table: 'milestones',
            title: 'Milestone',
            meta: {},
          } as never
        }
        entityData={{ date: '1969-06-28', description: 'Milestone summary' }}
      />,
    );
    expect(screen.getByText('28 Jun 1969')).toBeVisible();
  });
  it('renders FallbackPreview when no entityData', () => {
    render(
      <EntityPreviewCard
        item={
          {
            subtitle: 'sub line',
            meta: {},
            entity_table: 'venues',
            content_type: 'venues',
          } as never
        }
        entityData={null}
      />,
    );
    expect(screen.getByText('sub line')).toBeInTheDocument();
  });

  it('renders meta fields as label/value rows', () => {
    render(
      <EntityPreviewCard
        item={
          {
            subtitle: null,
            meta: { city_name: 'Berlin', is_open: true },
            entity_table: 'venues',
            content_type: 'venues',
          } as never
        }
        entityData={null}
      />,
    );
    expect(screen.getByText('City name')).toBeInTheDocument();
    expect(screen.getByText('Berlin')).toBeInTheDocument();
    expect(screen.getByText('Is open')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
  });

  it("shows 'No preview' when no subtitle and no meta", () => {
    render(
      <EntityPreviewCard
        item={
          { subtitle: null, meta: null, entity_table: 'venues', content_type: 'venues' } as never
        }
        entityData={null}
      />,
    );
    expect(screen.getByText(/No preview data yet/)).toBeInTheDocument();
  });

  it('falls back to FallbackPreview for unknown entity types', () => {
    render(
      <EntityPreviewCard
        item={
          {
            subtitle: 'foo',
            meta: {},
            entity_table: 'weird_table',
            content_type: 'weird_table',
          } as never
        }
        entityData={{ name: 'X' } as never}
      />,
    );
    expect(screen.getByText('foo')).toBeInTheDocument();
  });
});
