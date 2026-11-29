/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';

const { setField, transition } = vi.hoisted(() => ({ setField: vi.fn(), transition: vi.fn() }));

vi.mock('../RichTextEditor', () => ({
  RichTextEditor: ({
    value,
    onChange,
    editable,
  }: {
    value: string;
    onChange: (json: Record<string, unknown>, html: string) => void;
    editable: boolean;
  }) => (
    <textarea
      aria-label="Page main text editor"
      value={value}
      disabled={!editable}
      onChange={(event) => onChange({ type: 'doc' }, event.target.value)}
    />
  ),
}));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { TooltipProvider } from '@/components/ui/tooltip';
const render = (ui: React.ReactNode, path = '/admin/content/cms_pages') =>
  rtlRender(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <TooltipProvider>{ui}</TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: true, isModerator: false, loading: false }),
}));
vi.mock('../KnowledgeEditorialPanel', () => ({
  KnowledgeEditorialPanel: ({ kind, entityId }: { kind: string; entityId: string }) => (
    <p>
      Review {kind}:{entityId}
    </p>
  ),
}));
vi.mock('@/hooks/useVenueOrganisation', () => ({ useVenueOrganisation: () => ({ data: null }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useCMSWorkflow', () => ({
  useCMSWorkflow: () => ({
    metadata: null,
    loading: false,
    transition,
    setReviewLevel: vi.fn(),
  }),
}));
vi.mock('@/hooks/useCMSMedia', () => ({
  useCMSMedia: () => ({
    getAttachments: vi.fn().mockResolvedValue([]),
    attachMedia: vi.fn(),
    detachMedia: vi.fn(),
  }),
}));
vi.mock('@/hooks/useContentRevisions', () => ({
  useContentRevisions: () => ({
    revisions: [],
    loading: false,
    load: vi.fn(),
    revertFields: vi.fn(),
  }),
  revisionDiffs: () => [],
}));
vi.mock('@/components/cms/media/MediaPickerDialog', () => ({ default: () => null }));
vi.mock('../EditorSidebar', () => ({ EditorSidebar: () => null }));
vi.mock('@/hooks/useCMSEditor', () => ({
  useCMSEditor: ({ itemId }: { itemId: string | null }) => ({
    state: {
      data: { body_html: '<p>Existing page text</p>' },
      originalData: {},
      isDirty: false,
      itemId,
      errors: {},
      isSaving: false,
      isLoading: false,
      activeGroup: 'basic',
    },
    setField,
    setFields: vi.fn(),
    save: vi.fn(),
    reset: vi.fn(),
    refresh: vi.fn(),
    setActiveGroup: vi.fn(),
    updateMetadata: vi.fn(),
    contentType: null,
    loading: false,
    onChange: vi.fn(),
    onSave: vi.fn(),
    onReset: vi.fn(),
    metadata: null,
    onUpdateMetadata: vi.fn(),
  }),
}));

import { CMSEditorLayout } from '../CMSEditorLayout';

describe('CMSEditorLayout', () => {
  it.each(['unified_tags', 'personalities'])(
    'opens private review for the saved %s record without live-save controls',
    async (kind) => {
      render(
        <CMSEditorLayout contentType={kind} itemId="record-id" onClose={vi.fn()} />,
        `/admin/content/${kind}?editorTab=editorial`,
      );
      expect(await screen.findByText(`Review ${kind}:record-id`)).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Editorial review' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.queryByRole('button', { name: 'Save', exact: true })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close editor' })).toBeVisible();
    },
  );

  it('disables the live publish shortcut when reviewing a private draft from a CMS queue', async () => {
    render(
      <CMSEditorLayout
        contentType="unified_tags"
        itemId="record-id"
        queue={{ items: [{ contentType: 'unified_tags', itemId: 'record-id' }], index: 0 }}
        onClose={vi.fn()}
      />,
      '/admin/content/unified_tags?editorTab=editorial',
    );
    await screen.findByText('Review unified_tags:record-id');
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    expect(transition).not.toHaveBeenCalled();
  });
  it('renders', () => {
    const { container } = render(
      <CMSEditorLayout contentType="venues" itemId={null} onClose={vi.fn()} onSaved={vi.fn()} />,
    );
    expect(container).toBeTruthy();
  });

  it('loads page main text and binds rich-text edits to the saved HTML field', async () => {
    render(<CMSEditorLayout contentType="cms_pages" itemId={null} onClose={vi.fn()} />);

    const editor = await screen.findByRole('textbox', { name: 'Page main text editor' });
    expect(editor).toHaveValue('<p>Existing page text</p>');
    expect(editor).toBeEnabled();

    fireEvent.change(editor, { target: { value: '<p>Updated page text</p>' } });
    expect(setField).toHaveBeenCalledWith('body_html', '<p>Updated page text</p>');
  });

  it('names tabs by task and exposes the group key for tests', async () => {
    render(<CMSEditorLayout contentType="cms_pages" itemId={null} onClose={vi.fn()} />);
    const seo = await screen.findByRole('tab', { name: 'Search & sharing' });
    expect(seo).toHaveAttribute('data-field-group', 'seo');
    expect(screen.getByRole('tab', { name: 'Content' })).toHaveAttribute(
      'data-field-group',
      'basic',
    );
  });
});
