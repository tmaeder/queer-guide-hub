// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import RelationshipWorkspace, { TicketRelationship } from '../RelationshipWorkspace';

const { rpc, toastSuccess, toastError } = vi.hoisted(() => ({
  rpc: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'staff' } }) }));
vi.mock('@/hooks/useContactCenter', () => ({
  useContactCenterStaff: () => ({ data: [{ id: 'staff', name: 'Staff member' }] }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

const org = {
  id: 'guide-org',
  organization_id: 'guide-org',
  name: 'Pride association',
  slug: 'pride-association',
  relationship_id: null,
};
const relationship = {
  id: 'relationship-1',
  name: 'Pride association',
  stage: 'new',
  owner_id: 'staff',
  organization_id: org.id,
  organization_name: org.name,
  contacts: [
    {
      id: 'contact-1',
      name: 'Organiser',
      email: 'example@example.invalid',
      subscriber_id: 'subscriber-1',
      subscription_status: 'suppressed',
    },
  ],
  tickets: [],
  ticket_count: 0,
  activity: [],
  activity_count: 0,
  affiliate_partners: [],
  affiliate_merchants: [],
};

function LocationProbe() {
  const location = useLocation();
  return (
    <output hidden data-testid="crm-location">
      {location.search}
    </output>
  );
}
function mount(child: React.ReactNode, location: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter initialEntries={[location]}>
      <QueryClientProvider client={client}>
        {child}
        <LocationProbe />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, client };
}

beforeEach(() => {
  rpc.mockReset();
  toastSuccess.mockClear();
  toastError.mockClear();
});

it('creates a relationship from canonical directory ID and explicit ticket context', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data:
      method === 'crm_queue'
        ? { rows: [org], total: 1 }
        : method === 'crm_save'
          ? relationship.id
          : method === 'crm_detail'
            ? relationship
            : null,
    error: null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&org=guide-org&ticket=ticket-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Link this ticket' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_ticket: 'ticket-1',
        p_values: expect.objectContaining({ name: org.name, organization_id: org.id }),
      }),
    ),
  );
  const subscription = await screen.findByRole('link', { name: 'Marketing · suppressed' });
  expect(subscription).toHaveAttribute('href', expect.stringContaining('subscriber=subscriber-1'));
  expect(subscription.getAttribute('href')).not.toContain('example@');
});

it('manages linked contacts and activity inside the conversation', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data: method === 'inbox_contact_timeline' ? { rows: [], total: 0 } : relationship,
    error: null,
  }));
  mount(<TicketRelationship ticket="ticket-1" />, '/admin/postfach?ticket=ticket-1');
  const link = await screen.findByRole('link', { name: 'Full record' });
  expect(rpc).toHaveBeenCalledWith('crm_ticket_relationship', { p_ticket: 'ticket-1' });
  expect(link).toHaveAttribute('href', '/admin/postfach?view=crm&relationship=relationship-1');
  fireEvent.click(screen.getByRole('button', { name: /Pride association/ }));
  expect(await screen.findByLabelText('Private note')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add follow-up' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Contact timeline' })).toBeNull();
  expect(screen.getByText('example@example.invalid')).toBeVisible();
});

it('suggests sender matches but links only on explicit selection', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data: method === 'crm_queue' ? { rows: [org], total: 1 } : null,
    error: null,
  }));
  const { client } = mount(
    <TicketRelationship ticket="ticket-2" address="qa@example.invalid" />,
    '/admin/postfach?ticket=ticket-2',
  );
  fireEvent.click(await screen.findByRole('button', { name: /Find or add contact/ }));
  await screen.findByRole('button', { name: 'Link contact' });
  expect(screen.getByLabelText('Find conversation contact')).toHaveValue('qa@example.invalid');
  expect(rpc).toHaveBeenCalledWith(
    'crm_queue',
    expect.objectContaining({ p_query: 'qa@example.invalid' }),
  );
  expect(screen.getByTestId('crm-location').textContent).not.toContain('qa@example.invalid');
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ),
  ).not.toContain('qa@example.invalid');
  fireEvent.change(screen.getByLabelText('Find conversation contact'), {
    target: { value: 'private note phrase' },
  });
  expect(screen.queryByRole('button', { name: 'Link contact' })).toBeNull();
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_queue',
      expect.objectContaining({ p_query: 'private note phrase' }),
    ),
  );
  expect(screen.getByTestId('crm-location').textContent).not.toContain('private');
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ),
  ).not.toContain('private note phrase');
  expect(rpc.mock.calls.some(([name]) => name === 'crm_save')).toBe(false);
  fireEvent.click(await screen.findByRole('button', { name: 'Link contact' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_ticket: 'ticket-2',
        p_values: expect.objectContaining({ organization_id: org.id }),
      }),
    ),
  );
});

it('includes guide organisations before a CRM relationship exists', async () => {
  rpc.mockResolvedValue({
    data: { total: 1, rows: [{ ...org, roles: ['venue_operator'] }] },
    error: null,
  });
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&section=businesses');
  const start = await screen.findByRole('button', { name: /Pride association/ });
  fireEvent.click(start);
  await screen.findByLabelText('Private note');
  expect(screen.getByRole('link', { name: 'Edit business' })).toHaveAttribute(
    'href',
    '/admin/content/organizations?edit=guide-org',
  );
  expect(screen.getByRole('link', { name: 'Claims' })).toHaveAttribute(
    'href',
    expect.stringContaining('type=organizations&id=guide-org'),
  );
  expect(screen.getByLabelText('Private note')).toBeVisible();
  expect(rpc).not.toHaveBeenCalledWith('crm_save', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: /Work queue/ }));
  expect(screen.queryByRole('region', { name: 'Record' })).not.toBeInTheDocument();
});

it('shows next steps, switches closed records to all and preserves filters on return', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data:
      method === 'crm_queue'
        ? {
            rows: [
              { ...relationship, relationship_id: relationship.id, next_step: 'Confirm dates' },
            ],
            total: 1,
            counts: { all: 1 },
          }
        : relationship,
    error: null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&scope=mine');
  fireEvent.change(screen.getByLabelText('Stage filter'), { target: { value: 'closed' } });
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_queue',
      expect.objectContaining({ p_view: 'all', p_stage: 'closed' }),
    ),
  );
  fireEvent.click(await screen.findByText('Confirm dates'));
  expect(await screen.findByRole('button', { name: 'Edit record' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Work queue/ }));
  expect(screen.getByLabelText('Stage filter')).toHaveValue('closed');
  fireEvent.change(screen.getByLabelText('More filters'), { target: { value: 'open' } });
  expect(screen.getByLabelText('Stage filter')).toHaveValue('all');
});

it.each([
  ['members', '1 member'],
  ['businesses', '1 business'],
] as const)('uses a singular count for one result in %s', async (kind, label) => {
  rpc.mockResolvedValue({ data: { rows: [org], total: 1 }, error: null });
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&section=' + kind);
  expect(await screen.findByText(label)).toBeInTheDocument();
});

it('opens member accounts in context and starts relationships with the selected account', async () => {
  const member = {
    id: 'member-1',
    member_id: 'member-1',
    name: 'Alex',
    email: 'alex@example.invalid',
    has_profile: true,
  };
  rpc.mockImplementation(async (name: string) => ({
    data:
      name === 'crm_queue'
        ? { rows: [member], total: 42 }
        : name === 'crm_save'
          ? relationship.id
          : name === 'crm_detail'
            ? relationship
            : null,
    error: null,
  }));
  const { client } = mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&section=members');
  fireEvent.change(screen.getByLabelText('Search all records'), { target: { value: 'alex' } });
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_queue', expect.objectContaining({ p_query: 'alex' })),
  );
  fireEvent.change(await screen.findByLabelText('Page number'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Go' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_queue',
      expect.objectContaining({ p_query: 'alex', p_page: 1 }),
    ),
  );
  expect(screen.getByTestId('crm-location').textContent).not.toContain('alex');
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ),
  ).not.toContain('alex');
  fireEvent.click(await screen.findByRole('button', { name: /Alex/ }));
  const name = await screen.findByRole('link', { name: 'Manage account' });
  expect(name).toHaveAttribute('href', '/admin/postfach?view=crm&section=members&member=member-1');

  fireEvent.change(screen.getByLabelText('Private note'), { target: { value: 'Meet Friday' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_note', { p_id: relationship.id, p_body: 'Meet Friday' }),
  );
  fireEvent.click(screen.getByRole('button', { name: /Work queue/ }));
  expect(screen.getByLabelText('Search all records')).toHaveValue('alex');
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  expect(screen.getByTestId('crm-location').textContent).not.toContain('alex');
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_values: expect.objectContaining({ member_id: 'member-1', organization_id: null }),
      }),
    ),
  );
});

it('discards a legacy confidential q parameter without restoring or querying it', async () => {
  rpc.mockResolvedValue({ data: { rows: [org], total: 1 }, error: null });
  const { client } = mount(
    <RelationshipWorkspace />,
    '/admin/postfach?view=crm&section=businesses&q=private%20note%20phrase&page=7',
  );
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_queue',
      expect.objectContaining({ p_query: '', p_page: 0 }),
    ),
  );
  expect(screen.getByLabelText('Search all records')).toHaveValue('');
  const params = new URLSearchParams(screen.getByTestId('crm-location').textContent ?? '');
  expect(params.has('q')).toBe(false);
  expect(params.has('page')).toBe(false);
  expect(params.get('section')).toBe('businesses');
  expect(JSON.stringify(rpc.mock.calls)).not.toContain('private note phrase');
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ),
  ).not.toContain('private note phrase');
});

it('jumps across business pages and clears stale page numbers on search', async () => {
  rpc.mockResolvedValue({ data: { rows: [org], total: 8429 }, error: null });
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&section=businesses');
  fireEvent.change(await screen.findByLabelText('Page number'), { target: { value: '38' } });
  fireEvent.click(screen.getByRole('button', { name: 'Go' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_queue',
      expect.objectContaining({ p_query: '', p_page: 37 }),
    ),
  );
  fireEvent.change(screen.getByLabelText('Search all records'), { target: { value: 'Pride' } });
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_queue',
      expect.objectContaining({ p_query: 'Pride', p_page: 0 }),
    ),
  );
});

it('manages existing business contacts, follow-ups and ticket links inside directory', async () => {
  const ticket = {
    id: 't1',
    number: 178,
    subject: 'Test subject',
    sender: 'Alex',
    status: 'resolved',
    queue: 'general',
  };
  rpc.mockImplementation(async (method: string) => ({
    error: null,
    data:
      method === 'crm_queue'
        ? { rows: [{ ...org, relationship_id: relationship.id }], total: 1 }
        : method === 'crm_detail'
          ? { ...relationship, version: 4 }
          : method === 'contact_center_list'
            ? { tickets: [ticket], total: 1 }
            : null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&section=businesses');
  fireEvent.click(await screen.findByRole('button', { name: /Pride association/ }));
  await screen.findByLabelText('Private note');
  expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
  fireEvent.change(screen.getByLabelText('Contact name'), { target: { value: 'Jo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save contact' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_contact_save',
      expect.objectContaining({
        p_relationship: relationship.id,
        p_values: expect.objectContaining({ name: 'Jo' }),
      }),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add follow-up' }));
  fireEvent.change(screen.getByLabelText('Follow-up date'), { target: { value: '2027-01-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save follow-up' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_id: relationship.id,
        p_version: 4,
        p_values: expect.objectContaining({
          organization_id: org.id,
          owner_id: 'staff',
          follow_up_on: '2027-01-01',
        }),
      }),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Link ticket' }));
  fireEvent.change(screen.getByLabelText('Find ticket'), { target: { value: '178' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Link ticket 178' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_ticket_link', {
      p_id: relationship.id,
      p_ticket: 't1',
      p_remove: false,
    }),
  );
  expect(screen.getByRole('region', { name: 'Record' })).toBeVisible();
  // The link RPC returns no changed/revision distinction, including replay.
  // A stale admin may have linked this ticket already; never offer an inverse
  // action against another staff member's later decision.
  await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Ticket linked'));
  expect(toastSuccess.mock.calls.filter(([message]) => message === 'Ticket linked')).toEqual([
    ['Ticket linked'],
  ]);
});

it('confirms committed notes while the detail refresh is still pending', async () => {
  let saved = false;
  let release!: () => void;
  const refresh = new Promise<void>((resolve) => {
    release = resolve;
  });
  rpc.mockImplementation(async (method: string) => {
    if (method === 'crm_note') saved = true;
    if (method === 'crm_detail' && saved) await refresh;
    return {
      error: null,
      data:
        method === 'crm_queue'
          ? { rows: [{ ...org, relationship_id: relationship.id }], total: 1 }
          : method === 'crm_detail'
            ? relationship
            : null,
    };
  });
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&section=businesses');
  fireEvent.click(await screen.findByRole('button', { name: /Pride association/ }));
  await screen.findByLabelText('Private note');
  const note = screen.getByLabelText('Private note');
  fireEvent.change(note, { target: { value: 'Follow up tomorrow' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
  try {
    await waitFor(() => expect(note).toHaveValue(''));
    expect(rpc.mock.calls.filter(([name]) => name === 'crm_detail')).toHaveLength(2);
    expect(rpc.mock.calls.filter(([name]) => name === 'crm_queue')).toHaveLength(2);
    fireEvent.change(note, { target: { value: 'Second note' } });
    expect(screen.getByRole('button', { name: 'Add note' })).toBeEnabled();
  } finally {
    release();
  }
});

it('completes only the selected follow-up and keeps ownership and both identity links', async () => {
  const data = {
    ...relationship,
    version: 7,
    member_id: 'acct',
    follow_up_on: '2026-02-01',
    next_step: 'Confirm access',
  };
  rpc.mockImplementation(async (method: string) => ({
    error: null,
    data:
      method === 'crm_queue'
        ? { rows: [], total: 0, due: 1 }
        : method === 'crm_detail'
          ? data
          : relationship.id,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&relationship=relationship-1');
  fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_id: relationship.id,
        p_version: 7,
        p_values: expect.objectContaining({
          owner_id: 'staff',
          member_id: 'acct',
          organization_id: org.id,
          follow_up_on: null,
          next_step: '',
        }),
      }),
    ),
  );
});

it('resolves a previewed ticket inline with its current version', async () => {
  const ticket = {
    id: 'ticket-a',
    number: 124,
    version: 3,
    subject: 'Access request',
    queue: 'general',
    status: 'open',
    body: 'Check ramp',
  };
  rpc.mockImplementation(async (method: string) => ({
    error: null,
    data:
      method === 'crm_queue'
        ? { rows: [], total: 0 }
        : method === 'crm_detail'
          ? { ...relationship, tickets: [ticket], ticket_count: 1 }
          : method === 'contact_center_list'
            ? { tickets: [ticket] }
            : null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&relationship=relationship-1');
  fireEvent.click(await screen.findByText(/Ticket #124/));
  fireEvent.click(await screen.findByRole('button', { name: 'Resolve ticket' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('contact_center_update', {
      p_id: ticket.id,
      p_version: 3,
      p_patch: { status: 'resolved' },
    }),
  );
  expect(screen.getByRole('link', { name: 'Open in Inbox' })).toHaveAttribute(
    'href',
    '/admin/postfach?ticket=ticket-a',
  );
});

it('keeps private note drafts separate across record switches', async () => {
  const second = { ...relationship, id: 'r2', name: 'Second' };
  rpc.mockImplementation(async (method: string, args: Record<string, unknown>) => ({
    error: null,
    data:
      method === 'crm_queue'
        ? { rows: [relationship, second].map((r) => ({ ...r, relationship_id: r.id })), total: 2 }
        : args.p_id === 'r2'
          ? second
          : relationship,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&relationship=relationship-1');
  fireEvent.change(await screen.findByLabelText('Private note'), { target: { value: 'unsaved' } });
  fireEvent.click(screen.getByRole('button', { name: /Second/ }));
  expect(await screen.findByLabelText('Private note')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: /Pride association/ }));
  expect(await screen.findByLabelText('Private note')).toHaveValue('unsaved');
});

it('filters recorded messages before CRM activation and renders safe previews', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data:
      method === 'crm_queue'
        ? { rows: [org], total: 1 }
        : method === 'inbox_contact_timeline'
          ? {
              total: 1,
              rows: [
                {
                  id: 'mail',
                  category: 'messages',
                  kind: 'automatic',
                  status: 'delivered',
                  created_at: '2026-12-28',
                  recipient: 'qa@example.invalid',
                  subject: 'Welcome',
                  body: '<b>Plain text</b>',
                },
              ],
            }
          : null,
    error: null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&org=guide-org');
  fireEvent.click(await screen.findByRole('button', { name: 'Messages & email' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'inbox_contact_timeline',
      expect.objectContaining({ p_org: org.id, p_filter: 'messages', p_id: null }),
    ),
  );
  expect(await screen.findByText('Automated email')).toBeVisible();
  expect(screen.getByText('delivered')).toBeVisible();
  fireEvent.click(screen.getByText('View message'));
  expect(screen.getByText('<b>Plain text</b>')).toBeVisible();
  expect(rpc.mock.calls.some(([name]) => name === 'crm_save')).toBe(false);
});

it('shows current reminder even when set at creation without follow-up edits', async () => {
  rpc.mockImplementation(async (method: string) => ({
    error: null,
    data:
      method === 'crm_queue'
        ? { rows: [org], total: 1 }
        : method === 'inbox_contact_timeline'
          ? { rows: [], total: 0, reminder: { date: '2026-12-31', step: 'Confirm venue' } }
          : null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&org=guide-org');
  fireEvent.click(await screen.findByRole('button', { name: 'Follow-ups' }));
  expect(await screen.findByText('Confirm venue')).toBeVisible();
  expect(screen.getByText('Follow-up 2026-12-31')).toBeVisible();
  expect(screen.queryByText(/No activity entries/)).toBeNull();
});
