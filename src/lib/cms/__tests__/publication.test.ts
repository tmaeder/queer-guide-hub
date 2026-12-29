import { describe, it, expect } from 'vitest';
import { livePath } from '@/lib/cmsLinks';
import {
  recordPublication,
  resolvePublication,
  sidecarSeedFromRecord,
  transitionAllowed,
} from '../publication';

describe('recordPublication', () => {
  it('reads a CMS page from its own workflow_state, not the sidecar', () => {
    expect(recordPublication('cms_pages', { workflow_state: 'published' })?.state).toBe(
      'published',
    );
  });

  it('treats a live city as published and keeps indexing separate', () => {
    const r = recordPublication('cities', { shell_status: 'real', seo_indexable: false });
    expect(r?.state).toBe('published');
    expect(r?.model).toBe('record');
    expect(r?.notes).toContain('Hidden from search engines');
  });

  it('distinguishes cancellation, editorial archive and public visibility', () => {
    const cancelled = recordPublication('events', { status: 'cancelled', is_public: true });
    expect(cancelled).toMatchObject({ state: 'published' });
    expect(cancelled?.notes).toContain('Event cancelled');
    expect(
      recordPublication('events', { status: 'active', review_status: 'archived', is_public: false })
        ?.state,
    ).toBe('archived');
    expect(recordPublication('events', { status: 'unconfirmed', is_public: true })).toMatchObject({
      state: 'published',
    });
    expect(recordPublication('events', { status: 'completed', is_public: true })?.state).toBe(
      'published',
    );
    expect(recordPublication('events', { status: 'active', is_public: false })).toMatchObject({
      state: 'draft',
      label: 'Not public',
    });
  });

  it('maps an active organisation to published', () => {
    expect(recordPublication('organizations', { status: 'active' })?.state).toBe('published');
    expect(recordPublication('organizations', { status: 'draft' })?.state).toBe('draft');
  });
});

describe('resolvePublication', () => {
  const base = { contentTypeId: 'cms_pages', itemId: 'p1' } as const;

  it('an existing published page without a sidecar is Published, not Draft', () => {
    const r = resolvePublication({
      ...base,
      row: { workflow_state: 'published' },
      metadata: null,
      metadataStatus: 'loaded',
    });
    expect(r).toMatchObject({ kind: 'resolved', state: 'published', source: 'record' });
  });

  it('a stale draft sidecar does not override a live record', () => {
    const r = resolvePublication({
      contentTypeId: 'cities',
      itemId: 'c1',
      row: { shell_status: 'real' },
      metadata: { workflow_state: 'draft' },
      metadataStatus: 'loaded',
    });
    expect(r).toMatchObject({ kind: 'resolved', state: 'published' });
  });

  it('distinguishes new, loading, error and missing for types without a row signal', () => {
    const t = { contentTypeId: 'unknown_type', row: {}, metadata: null } as const;
    expect(resolvePublication({ ...t, itemId: null, metadataStatus: 'loaded' }).kind).toBe('new');
    expect(resolvePublication({ ...t, itemId: 'x', metadataStatus: 'loading' }).kind).toBe(
      'loading',
    );
    expect(resolvePublication({ ...t, itemId: 'x', metadataStatus: 'error' }).kind).toBe('error');
    expect(resolvePublication({ ...t, itemId: 'x', metadataStatus: 'loaded' }).kind).toBe(
      'unknown',
    );
  });

  it('flags a review request without changing state', () => {
    const r = resolvePublication({
      contentTypeId: 'venues',
      itemId: 'v',
      row: {},
      metadata: { workflow_state: 'review' },
      metadataStatus: 'loaded',
    });
    expect(r).toMatchObject({ kind: 'resolved', state: 'published', inReview: true });
  });
});

describe('sidecarSeedFromRecord', () => {
  it('seeds an active organisation as published so the sync trigger is a no-op', () => {
    expect(sidecarSeedFromRecord('organizations', { status: 'active' })).toEqual({
      workflow_state: 'published',
      visibility_level: 'public',
    });
  });

  it('seeds a draft organisation as draft (the column default would publish it)', () => {
    expect(sidecarSeedFromRecord('organizations', { status: 'draft' })?.workflow_state).toBe(
      'draft',
    );
  });

  it('refuses to guess when the row carries no signal', () => {
    expect(sidecarSeedFromRecord('unknown_type', {})).toBeNull();
  });
});

describe('transitionAllowed', () => {
  it('record types only get archive/restore', () => {
    expect(transitionAllowed('record', 'published', 'draft')).toBe(false);
    expect(transitionAllowed('record', 'published', 'archived')).toBe(true);
    expect(transitionAllowed('record', 'archived', 'draft')).toBe(true);
    expect(transitionAllowed('workflow', 'draft', 'published')).toBe(true);
  });
});

it('does not offer a live event page link for hidden or archived records', () => {
  expect(livePath('events', { slug: 'event', status: 'active', is_public: true })).toBe(
    '/events/event',
  );
  expect(livePath('events', { slug: 'event', status: 'cancelled', is_public: true })).toBe(
    '/events/event',
  );
  expect(
    livePath('events', {
      slug: 'event',
      status: 'active',
      review_status: 'archived',
      is_public: false,
    }),
  ).toBeNull();
  expect(livePath('events', { slug: 'event', status: 'unconfirmed', is_public: true })).toBe(
    '/events/event',
  );
});
