/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/hooks/useAdminEditMode', () => ({
  useAdminEditMode: () => ({ isAdmin: true, editMode: true }),
}));

const save = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useInlineSave', () => ({
  useInlineSave: () => ({ save, saving: false }),
}));

const mobile = vi.hoisted(() => ({ value: false }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }));

import { TooltipProvider } from '@/components/ui/tooltip';

import { ContentListTable } from '../ContentListTable';
import { getContentType } from '@/config/contentTypes';

describe('ContentListTable', () => {
  it('renders empty', () => {
    const { container } = render(
      <ContentListTable
        contentTypeId="venues"
        config={null as never}
        items={[]}
        loading={false}
        totalCount={0}
        page={1}
        rowsPerPage={25}
        setPage={vi.fn()}
        setRowsPerPage={vi.fn()}
        sortField="updated_at"
        sortDir="desc"
        handleSort={vi.fn()}
        extraColumns={[]}
        selected={new Set()}
        allSelected={false}
        someSelected={false}
        toggleSelect={vi.fn()}
        toggleSelectAll={vi.fn()}
        debouncedSearch=""
        onClearSearch={vi.fn()}
        onEdit={vi.fn()}
        onCreate={vi.fn()}
      />,
    );
    expect(container).toBeTruthy();
    expect(container.querySelector('[data-testid="content-data-surface"]')).toHaveClass(
      'bg-card',
      'shadow-soft',
    );
  });

  /**
   * The badge exists because `archive.label` was declared in twelve registry
   * files and rendered nowhere — the only signal a row was archived was the row
   * action flipping Archive→Restore. A negative control is included: an
   * identical row that is NOT archived must not get the badge, or the test
   * would pass on a component that badges everything.
   */
  const baseProps = {
    contentTypeId: 'venues',
    loading: false,
    totalCount: 2,
    page: 1,
    rowsPerPage: 25,
    setPage: vi.fn(),
    setRowsPerPage: vi.fn(),
    // SortField is `string`, not nullable — passing null here is what the
    // pre-existing case at the top of this file does, and it is a baseline
    // typecheck error. Not repeating it.
    sortField: 'updated_at',
    sortDir: 'desc' as const,
    handleSort: vi.fn(),
    extraColumns: [],
    selected: new Set<string>(),
    allSelected: false,
    someSelected: false,
    toggleSelect: vi.fn(),
    toggleSelectAll: vi.fn(),
    debouncedSearch: '',
    onClearSearch: vi.fn(),
    onEdit: vi.fn(),
    onCreate: vi.fn(),
  };

  const config = {
    id: 'venues',
    tableName: 'venues',
    titleField: 'name',
    label: { singular: 'Venue', plural: 'Venues' },
    color: '#000',
    icon: (() => null) as never,
    fields: [],
    lifecycle: {
      type: 'venue',
      archive: { column: 'review_status', value: 'archived', label: 'Archived' },
    },
  } as never;

  const item = (id: string, title: string, review_status: string) => ({
    id,
    title,
    contentType: 'venues',
    contentTypeLabel: 'Venues',
    contentTypeColor: '#000',
    raw: { id, name: title, review_status },
  });

  it('badges an archived row with the registry label, and leaves a live row alone', () => {
    const { getByText, getAllByTestId } = render(
      <TooltipProvider>
        <ContentListTable
          {...baseProps}
          config={config}
          items={[item('1', 'Archived Bar', 'archived'), item('2', 'Live Bar', 'approved')]}
        />
      </TooltipProvider>,
    );
    expect(getByText('Archived Bar')).toBeTruthy();
    expect(getByText('Live Bar')).toBeTruthy();
    // Exactly one badge: the archived row's. Two would mean the predicate is
    // matching everything; zero would mean it is rendering nothing.
    expect(getAllByTestId('archived-badge').map((b) => b.textContent)).toEqual(['Archived']);
  });

  it('stacks rows as labelled cards on phones and stays a table on desktop', () => {
    const renderTable = () =>
      render(
        <TooltipProvider>
          <ContentListTable {...baseProps} config={config} items={[item('1', 'Bar', 'approved')]} />
        </TooltipProvider>,
      );
    mobile.value = true;
    const phone = renderTable();
    const table = phone.container.querySelector('table');
    expect(table).toHaveClass('admin-table-cards');
    expect(phone.container.querySelector('td[data-slot="select"]')).toBeTruthy();
    expect(phone.container.querySelector('td[data-primary]')).toHaveTextContent('Bar');
    expect(phone.container.querySelector('td[data-label="Status"]')).toBeTruthy();
    expect(phone.container.querySelector('td[data-label="Updated"]')).toBeTruthy();
    phone.unmount();
    // Negative control: a component that always stacks would pass the half above.
    mobile.value = false;
    expect(renderTable().container.querySelector('table')).not.toHaveClass('admin-table-cards');
  });

  it('shows the status inside the selection control instead of a column', () => {
    const toggleSelect = vi.fn();
    const rows = [
      { ...item('1', 'Waiting', 'pending'), status: 'pending' },
      { ...item('2', 'Picked', 'rejected'), status: 'rejected' },
    ];
    const { container } = render(
      <TooltipProvider>
        <ContentListTable
          {...baseProps}
          config={config}
          items={rows}
          selected={new Set(['venues-2'])}
          toggleSelect={toggleSelect}
        />
      </TooltipProvider>,
    );
    expect(screen.queryByRole('columnheader', { name: 'Status' })).toBeNull();
    const waiting = screen.getByRole('checkbox', { name: 'Select Waiting' });
    expect(waiting).toHaveAccessibleDescription('Pending');
    // A selected row shows the tick alone, but still announces its status.
    expect(screen.getByRole('checkbox', { name: 'Select Picked' })).toHaveAccessibleDescription(
      'Rejected',
    );
    const marks = container.querySelectorAll('[data-status-tone]');
    expect([...marks].map((m) => m.getAttribute('data-status-tone'))).toEqual(['review']);
    fireEvent.click(waiting);
    expect(toggleSelect).toHaveBeenCalledWith('venues-1');
  });

  it('uses the type-specific word rather than flattening to "Archived"', () => {
    // A ghost city is not an archived place — it is not a place. Collapsing the
    // per-type vocabulary would misdescribe the row.
    const ghostConfig = {
      ...(config as unknown as Record<string, unknown>),
      lifecycle: {
        type: 'city',
        archive: { column: 'shell_status', value: 'ghost', label: 'Not a place' },
      },
    } as never;
    const { queryAllByText, getAllByTestId } = render(
      <TooltipProvider>
        <ContentListTable
          {...baseProps}
          config={ghostConfig}
          items={[
            {
              id: '1',
              title: 'Nowhere',
              contentType: 'cities',
              contentTypeLabel: 'Cities',
              contentTypeColor: '#000',
              raw: { id: '1', name: 'Nowhere', shell_status: 'ghost' },
            },
          ]}
        />
      </TooltipProvider>,
    );
    expect(getAllByTestId('archived-badge').map((b) => b.textContent)).toEqual(['Not a place']);
    expect(queryAllByText('Archived')).toHaveLength(0);
  });

  it('keeps rows passive and reserves the full editor for the explicit Edit action', () => {
    const onEdit = vi.fn();
    render(
      <TooltipProvider>
        <ContentListTable
          {...baseProps}
          onEdit={onEdit}
          config={config}
          items={[item('2', 'Live Bar', 'approved')]}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByText('Live Bar'));
    expect(onEdit).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Live Bar' }), {
      key: 'Enter',
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledWith('venues', '2');
  });

  it.each(['click', 'keyboard'])('opens writable event status via %s', async (input) => {
    const eventConfig = getContentType('events')!;
    render(
      <TooltipProvider>
        <ContentListTable
          {...baseProps}
          contentTypeId="events"
          config={eventConfig}
          items={[
            {
              id: 'e1',
              title: 'Community Night',
              status: 'published',
              contentType: 'events',
              contentTypeLabel: 'Event',
              contentTypeColor: '#000',
              raw: { id: 'e1', title: 'Community Night', status: 'published' },
            },
          ]}
        />
      </TooltipProvider>,
    );

    expect(await screen.findByRole('button', { name: /^Edit Title/ })).toBeInTheDocument();

    // The status has no column on desktop; the row menu sets it. Events name it
    // "Event status": the event's lifecycle, not publication.
    save.mockResolvedValue({ success: true });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Community Night' }), {
      key: 'Enter',
    });
    const trigger = screen.getByRole('menuitem', { name: 'Event status' });
    if (input === 'click') fireEvent.click(trigger);
    else fireEvent.keyDown(trigger, { key: 'Enter' });

    const cancelled = await screen.findByRole('menuitemradio', { name: 'Cancelled' });
    // The parent menu clips overflow, so the submenu must render outside it.
    expect(trigger.closest('[role="menu"]')).not.toContainElement(cancelled);
    fireEvent.click(cancelled);
    expect(save).toHaveBeenCalledWith({
      field: expect.objectContaining({ name: 'status' }),
      value: 'cancelled',
    });
  });

  it('renders computed properties without a false editing affordance', async () => {
    const venueConfig = getContentType('venues')!;
    const needsAttention = venueConfig.fields.find((field) => field.name === 'needs_attention')!;
    render(
      <TooltipProvider>
        <ContentListTable
          {...baseProps}
          config={venueConfig}
          extraColumns={[needsAttention]}
          items={[
            {
              ...item('2', 'Live Bar', 'approved'),
              raw: { id: '2', name: 'Live Bar', review_status: 'approved', needs_attention: true },
            },
          ]}
        />
      </TooltipProvider>,
    );

    expect(await screen.findByRole('button', { name: /^Edit Name/ })).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit Needs Attention/ })).toBeNull();
  });

  describe('empty state create button', () => {
    const emptyConfig = (canCreate?: boolean) =>
      ({
        id: 'landmarks',
        tableName: 'cms_landmarks',
        titleField: 'name',
        label: { singular: 'Landmark', plural: 'Landmarks' },
        color: '#000',
        icon: (() => null) as never,
        fields: [],
        ...(canCreate === undefined ? {} : { canCreate }),
      }) as never;

    const renderEmpty = (config: never) =>
      render(
        <TooltipProvider>
          <ContentListTable {...baseProps} totalCount={0} items={[]} config={config} />
        </TooltipProvider>,
      );

    it('offers Create by default', () => {
      renderEmpty(emptyConfig());
      expect(screen.getByRole('button', { name: /Create Landmark/ })).toBeInTheDocument();
    });

    it('hides Create for a type that cannot create', () => {
      renderEmpty(emptyConfig(false));
      expect(screen.queryByRole('button', { name: /Create Landmark/ })).not.toBeInTheDocument();
      expect(screen.getByText('No landmarks yet')).toBeInTheDocument();
    });
  });
});
