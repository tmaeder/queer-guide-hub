/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';

const { setField, transition, roles, editorInputs, venueRecord, saveMock, dirtyState } = vi.hoisted(
  () => ({
    saveMock: vi.fn(),
    dirtyState: { value: false },
    venueRecord: { data: null as unknown },
    editorInputs: vi.fn(),
    setField: vi.fn(),
    transition: vi.fn(),
    roles: { isAdmin: true, isModerator: false, loading: false },
  }),
);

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
  useAdminRoles: () => roles,
}));
vi.mock('../KnowledgeEditorialPanel', () => ({
  KnowledgeEditorialPanel: ({ kind, entityId }: { kind: string; entityId: string }) => (
    <p>
      Review {kind}:{entityId}
    </p>
  ),
}));
vi.mock('@/hooks/useVenueOrganisation', () => ({ useVenueOrganisation: () => venueRecord }));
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
  useCMSEditor: (input: {
    contentType: string;
    itemId: string | null;
    initialValues?: Record<string, unknown>;
  }) => {
    editorInputs(input);
    const { itemId } = input;
    return {
      state: {
        data: { body_html: '<p>Existing page text</p>' },
        originalData: {},
        isDirty: dirtyState.value,
        itemId,
        errors: {},
        isSaving: false,
        isLoading: false,
        activeGroup: 'basic',
      },
      setField,
      setFields: vi.fn(),
      save: saveMock,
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
    };
  },
}));

import { CMSEditorLayout } from '../CMSEditorLayout';

describe('CMSEditorLayout', () => {
  it.each([
    ['tours', 'tour'],
    ['cruises', 'cruise'],
    ['festival_events', 'festival'],
  ])(
    'creates %s through the Events editor with the correct default type',
    (collection, eventType) => {
      editorInputs.mockClear();
      render(
        <CMSEditorLayout contentType={collection} itemId={null} onClose={vi.fn()} />,
        `/admin/content/${collection}`,
      );
      expect(editorInputs).toHaveBeenCalledWith(
        expect.objectContaining({
          contentType: 'events',
          initialValues: expect.objectContaining({ event_type: eventType }),
        }),
      );
    },
  );
  it('connects the active CMS tab to its rendered panel', () => {
    render(<CMSEditorLayout contentType="competition_entrants" itemId={null} onClose={vi.fn()} />);
    const tab = screen.getByRole('tab', { selected: true });
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', tab.getAttribute('aria-controls'));
  });

  it('opens an unlinked venue as an unsaved organisation holding that location', () => {
    editorInputs.mockClear();
    const draft = { name: 'Little Place', roles: ['venue'], _locations: [{ id: 'venue-1' }] };
    venueRecord.data = { organisationId: null, draft };
    render(<CMSEditorLayout contentType="venues" itemId="venue-1" onClose={vi.fn()} />);
    expect(editorInputs).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'organizations',
        itemId: null,
        initialValues: draft,
        initialGroup: 'location',
      }),
    );
  });

  it('requires explicit confirmation before creating a new organisation for an existing venue', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    dirtyState.value = true;
    venueRecord.data = {
      organisationId: null,
      draft: { name: 'Little Place', roles: ['venue'], _locations: [{ id: 'venue-1' }] },
    };
    try {
      render(<CMSEditorLayout contentType="venues" itemId="venue-1" onClose={vi.fn()} />);
      expect(
        screen.getByText(/Saving here creates and links a new organisation profile/),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(confirm).toHaveBeenCalledWith(
        expect.stringContaining('creates and links a new organisation'),
      );
      expect(saveMock).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(saveMock).toHaveBeenCalledTimes(1);
    } finally {
      confirm.mockRestore();
    }
  });

  it('opens a linked venue through its organisation', () => {
    editorInputs.mockClear();
    venueRecord.data = { organisationId: 'org-1' };
    const { container } = render(
      <CMSEditorLayout contentType="venues" itemId="venue-1" onClose={vi.fn()} />,
    );
    expect(container.querySelector('.transit-marker')).toHaveClass('bg-track-pink');
    expect(screen.getByRole('tablist')).toHaveClass(
      'flex-nowrap',
      'overflow-x-auto',
      'sm:flex-wrap',
      'h-auto',
    );
    expect(screen.getByRole('link', { name: 'CRM relationship' })).toHaveAttribute(
      'href',
      '/admin/postfach?view=crm&org=org-1',
    );
    expect(editorInputs).toHaveBeenCalledWith(
      expect.objectContaining({ contentType: 'organizations', itemId: 'org-1' }),
    );
  });

  beforeEach(() => {
    venueRecord.data = null;
    saveMock.mockReset().mockResolvedValue(true);
    dirtyState.value = false;
    Object.assign(roles, { isAdmin: true, isModerator: false, loading: false });
    transition.mockClear();
  });
  it('keeps live actions unavailable while private review permissions are loading', async () => {
    Object.assign(roles, { isAdmin: false, loading: true });
    render(
      <CMSEditorLayout contentType="unified_tags" itemId="record-id" onClose={vi.fn()} />,
      '/admin/content/unified_tags?editorTab=editorial',
    );
    expect(
      await screen.findByRole('status', { name: 'Loading review permissions' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Review unified_tags:record-id')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save$/ })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    expect(transition).not.toHaveBeenCalled();
  });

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
      expect(screen.queryByRole('button', { name: /^Save$/ })).not.toBeInTheDocument();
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
