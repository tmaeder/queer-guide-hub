/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const transition = vi.fn();
let transitions: Array<{ from: string; to: string; label: string; requiredRoles: string[] }> = [];
vi.mock('@/hooks/useCMSWorkflow', () => ({
  useCMSWorkflow: () => ({
    availableTransitions: transitions,
    transition,
    isTransitioning: false,
    error: null,
  }),
}));
const upsert = vi.fn().mockResolvedValue({ error: null });
vi.mock('@/hooks/useCMSContentMetadata', () => ({
  upsertCMSContentMetadata: (...a: unknown[]) => upsert(...a),
  updateRowColumns: vi.fn().mockResolvedValue({ error: null }),
  insertContentActions: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/components/cms/CommentThread', () => ({ CommentThread: () => null }));

import { WorkflowPanel } from '../WorkflowPanel';

const state = () => screen.getByTestId('publication-state').textContent;

describe('WorkflowPanel publication state', () => {
  beforeEach(() => {
    transition.mockReset().mockResolvedValue(true);
    upsert.mockClear();
    transitions = [];
  });

  it('shows an existing published page with no sidecar as Published', () => {
    render(
      <WorkflowPanel
        contentType="cms_pages"
        itemId="p1"
        record={{ workflow_state: 'published' }}
        metadata={null}
        metadataStatus="loaded"
      />,
    );
    expect(state()).toContain('Published');
  });

  it('shows a live city as Published even with a stale draft sidecar', () => {
    render(
      <WorkflowPanel
        contentType="cities"
        itemId="c1"
        record={{ shell_status: 'real' }}
        metadata={{ workflow_state: 'draft' } as never}
        metadataStatus="loaded"
      />,
    );
    expect(state()).toContain('Published');
    expect(screen.getByText(/Live as soon as it is saved/)).toBeTruthy();
  });

  it('says "Status unavailable" rather than Draft when the sidecar read failed', () => {
    render(
      <WorkflowPanel contentType="feedback" itemId="f1" record={{}} metadataStatus="error" />,
    );
    expect(state()).toContain('Status unavailable');
  });

  it('a first visibility write on a draft organisation seeds draft, not the published default', async () => {
    render(
      <WorkflowPanel
        contentType="organizations"
        itemId="o1"
        record={{ status: 'draft' }}
        metadata={null}
        metadataStatus="loaded"
      />,
    );
    // Visibility is a Radix select; drive the handler through its trigger.
    const trigger = screen.getByRole('combobox');
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const opt = await screen.findByText('Private');
    fireEvent.click(opt);
    await waitFor(() => expect(upsert).toHaveBeenCalled());
    expect(upsert.mock.calls[0][2]).toMatchObject({
      workflow_state: 'draft',
      visibility_level: 'private',
    });
  });

  it('clicked Publish saves unsaved edits first, like ⌘Enter', async () => {
    transitions = [{ from: 'draft', to: 'published', label: 'Publish Now', requiredRoles: [] }];
    const ensureSaved = vi.fn().mockResolvedValue(true);
    render(
      <WorkflowPanel
        contentType="cms_pages"
        itemId="p1"
        record={{ workflow_state: 'draft' }}
        metadataStatus="loaded"
        ensureSaved={ensureSaved}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Publish Now/ }));
    await waitFor(() => expect(transition).toHaveBeenCalled());
    expect(ensureSaved.mock.invocationCallOrder[0]).toBeLessThan(
      transition.mock.invocationCallOrder[0],
    );
  });

  it('does not publish when the pre-publish save fails', async () => {
    transitions = [{ from: 'draft', to: 'published', label: 'Publish Now', requiredRoles: [] }];
    render(
      <WorkflowPanel
        contentType="cms_pages"
        itemId="p1"
        record={{ workflow_state: 'draft' }}
        metadataStatus="loaded"
        ensureSaved={vi.fn().mockResolvedValue(false)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Publish Now/ }));
    await new Promise((r) => setTimeout(r, 0));
    expect(transition).not.toHaveBeenCalled();
  });

  it('hides Unpublish on record-model types', () => {
    transitions = [
      { from: 'published', to: 'draft', label: 'Unpublish', requiredRoles: [] },
      { from: 'published', to: 'archived', label: 'Archive', requiredRoles: [] },
    ];
    render(
      <WorkflowPanel
        contentType="cities"
        itemId="c1"
        record={{ shell_status: 'real' }}
        metadataStatus="loaded"
      />,
    );
    expect(screen.queryByRole('button', { name: 'Unpublish' })).toBeNull();
    expect(screen.getByRole('button', { name: /Archive/ })).toBeTruthy();
  });
});
