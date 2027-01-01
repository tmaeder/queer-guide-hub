/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { contentTypeRegistry } from '@/config/contentTypes';

const staff = vi.hoisted(() => ({ effectiveRole: 'admin' as 'admin' | 'moderator' }));
vi.mock('@/components/admin/shell/AdminShell', () => ({ useAdminShell: () => staff }));
vi.mock('@xyflow/react', () => ({
  ReactFlow: ({
    nodes,
    onNodeClick,
    children,
  }: {
    nodes: { id: string; data: { label: string } }[];
    onNodeClick: (event: unknown, node: { id: string }) => void;
    children: React.ReactNode;
  }) => (
    <div>
      {nodes.map((node) => (
        <button key={node.id} onClick={() => onNodeClick(null, node)}>
          {node.data.label}
        </button>
      ))}
      {children}
    </div>
  ),
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
  MarkerType: { ArrowClosed: 'arrowclosed' },
}));
import ContentTypeMap from '../ContentTypeMap';

const open = () =>
  render(
    <MemoryRouter>
      <ContentTypeMap />
    </MemoryRouter>,
  );

describe('Content type map', () => {
  it('links visible types, including types excluded from mixed content', () => {
    staff.effectiveRole = 'admin';
    open();
    const directory = within(screen.getByRole('region', { name: 'Content type directory' }));
    expect(directory.queryByRole('link', { name: 'Event categories' })).toBeNull();
    expect(directory.getAllByRole('link')).toHaveLength(
      Object.keys(contentTypeRegistry).filter(
        (id) =>
          ![
            'event_categories',
            'accessibility_attributes',
            'event_amenities',
            'event_services',
            'cultural_edges',
            'cultural_assignments',
            'feedback',
          ].includes(id),
      ).length,
    );
    expect(directory.getByRole('link', { name: 'Cultural records' })).toHaveAttribute(
      'href',
      '/admin/content/cultural_nodes',
    );
  });
  it('hides admin-only types and references from moderators', () => {
    staff.effectiveRole = 'moderator';
    open();
    expect(screen.queryByRole('link', { name: 'Cultural records' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Publishers & podcast shows' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Competition editions' })).toBeVisible();
    staff.effectiveRole = 'admin';
  });
  it('shows selected references and filters directory by search', () => {
    staff.effectiveRole = 'admin';
    open();
    expect(screen.queryByLabelText('Content type details')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Competition results' }));
    expect(screen.getByRole('link', { name: 'Manage Competition results' })).toHaveAttribute(
      'href',
      '/admin/content/competition_episode_results',
    );
    expect(screen.getByRole('button', { name: 'References Competition entrants' })).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: 'Find content type' }), {
      target: { value: 'podcast' },
    });
    const directory = within(screen.getByRole('region', { name: 'Content type directory' }));
    expect(directory.getAllByRole('link')).toHaveLength(1);
    expect(directory.getAllByRole('heading')).toHaveLength(1);
    expect(directory.getByRole('link', { name: 'Publishers & podcast shows' })).toBeVisible();
  });
});
