// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import RelationshipWorkspace, { CrmDirectory, TicketRelationship } from '../RelationshipWorkspace';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'staff' } }) }));
vi.mock('@/hooks/useContactCenter', () => ({
  useContactCenterStaff: () => ({ data: [{ id: 'staff', name: 'Staff member' }] }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

const org = {
  id: 'guide-org',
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

function mount(child: React.ReactNode, location: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[location]}>
      <QueryClientProvider client={client}>{child}</QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => rpc.mockReset());

it('creates a relationship from canonical directory ID and explicit ticket context', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data:
      method === 'crm_list'
        ? { rows: [], total: 0, counts: { open: 0, mine: 0, due: 0, all: 0 } }
        : method === 'crm_organizations'
          ? [org]
          : method === 'crm_save'
            ? relationship.id
            : method === 'crm_detail'
              ? relationship
              : null,
    error: null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&org=guide-org&ticket=ticket-1');
  const create = screen.getByRole('button', { name: 'New relationship' });
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  expect(screen.getByLabelText('Relationship name')).toHaveValue('Pride association');
  fireEvent.change(screen.getByLabelText('Relationship owner'), { target: { value: 'staff' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create and link ticket' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_ticket: 'ticket-1',
        p_values: expect.objectContaining({
          name: org.name,
          organization_id: org.id,
          owner_id: 'staff',
        }),
      }),
    ),
  );
  const subscription = await screen.findByRole('link', { name: 'Marketing · suppressed' });
  expect(subscription).toHaveAttribute('href', expect.stringContaining('subscriber=subscriber-1'));
  expect(subscription.getAttribute('href')).not.toContain('example@');
});

it('opens CRM directly from an already linked ticket', async () => {
  rpc.mockResolvedValue({ data: { id: relationship.id, name: relationship.name }, error: null });
  mount(<TicketRelationship ticket="ticket-1" />, '/admin/postfach?ticket=ticket-1');
  const link = await screen.findByRole('link', { name: org.name });
  expect(rpc).toHaveBeenCalledWith('crm_ticket_relationship', { p_ticket: 'ticket-1' });
  expect(link).toHaveAttribute('href', '/admin/postfach?view=crm&relationship=relationship-1');
});

it('includes guide organisations before a CRM relationship exists', async () => {
  rpc.mockResolvedValue({
    data: { total: 1, rows: [{ ...org, roles: ['venue_operator'] }] },
    error: null,
  });
  mount(<CrmDirectory kind="businesses" />, '/admin/postfach?view=crm&section=businesses');
  const start = await screen.findByRole('button', { name: /Pride association/ });
  expect(screen.getByRole('link', { name: 'Edit business' })).toHaveAttribute(
    'href',
    '/admin/content/organizations?edit=guide-org',
  );
  expect(screen.getByRole('link', { name: 'Claims' })).toHaveAttribute(
    'href',
    expect.stringContaining('type=organizations&id=guide-org'),
  );
  fireEvent.click(start);
  expect(screen.getByLabelText('Private note')).toBeVisible();
  expect(rpc).not.toHaveBeenCalledWith('crm_save', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows next steps, switches closed records to all and preserves filters on return', async () => {
  rpc.mockImplementation(async (method: string) => ({
    data:
      method === 'crm_list'
        ? { rows: [{ ...relationship, next_step: 'Confirm dates' }], total: 1, counts: { all: 1 } }
        : relationship,
    error: null,
  }));
  mount(<RelationshipWorkspace />, '/admin/postfach?view=crm&scope=mine');
  fireEvent.change(screen.getByLabelText('Stage filter'), { target: { value: 'closed' } });
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_list',
      expect.objectContaining({ p_view: 'all', p_stage: 'closed' }),
    ),
  );
  fireEvent.click(await screen.findByText('Confirm dates'));
  expect(await screen.findByRole('button', { name: 'Edit relationship' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to pipeline' }));
  expect(screen.getByLabelText('Stage filter')).toHaveValue('closed');
  fireEvent.click(screen.getByRole('button', { name: /^Open/ }));
  expect(screen.getByLabelText('Stage filter')).toHaveValue('all');
});

it.each([
  ['members', '1 member'],
  ['businesses', '1 business'],
] as const)('uses a singular count for one result in %s', async (kind, label) => {
  rpc.mockResolvedValue({ data: { rows: [org], total: 1 }, error: null });
  mount(<CrmDirectory kind={kind} />, '/admin/postfach?view=crm&section=' + kind);
  expect(await screen.findByText(label)).toBeInTheDocument();
});

it('opens member accounts in context and starts relationships with the selected account', async () => {
  const member = { id: 'member-1', name: 'Alex', email: 'alex@example.invalid', has_profile: true };
  rpc.mockImplementation(async (name: string) => ({
    data:
      name === 'crm_members'
        ? { rows: [member], total: 42 }
        : name === 'crm_save'
          ? relationship.id
          : name === 'crm_detail'
            ? relationship
            : null,
    error: null,
  }));
  mount(<CrmDirectory kind="members" />, '/admin/postfach?view=crm&section=members&q=alex&page=1');
  const name = await screen.findByRole('link', { name: 'Manage account' });
  expect(name).toHaveAttribute(
    'href',
    '/admin/postfach?view=crm&section=members&q=alex&page=1&member=member-1',
  );
  fireEvent.click(screen.getByRole('button', { name: /Alex/ }));
  fireEvent.change(screen.getByLabelText('Private note'), { target: { value: 'Meet Friday' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_note', { p_id: relationship.id, p_body: 'Meet Friday' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.getByLabelText('Search members')).toHaveValue('alex');
  expect(screen.getByLabelText('Page number')).toHaveValue(2);
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith(
      'crm_save',
      expect.objectContaining({
        p_values: expect.objectContaining({ member_id: 'member-1', organization_id: null }),
      }),
    ),
  );
});

it('jumps across business pages and clears stale page numbers on search', async () => {
  rpc.mockResolvedValue({ data: { rows: [org], total: 8429 }, error: null });
  mount(<CrmDirectory kind="businesses" />, '/admin/postfach?view=crm&section=businesses');
  fireEvent.change(await screen.findByLabelText('Page number'), { target: { value: '38' } });
  fireEvent.click(screen.getByRole('button', { name: 'Go' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_businesses', { p_query: '', p_page: 37 }),
  );
  fireEvent.change(screen.getByLabelText('Search businesses'), { target: { value: 'Pride' } });
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_businesses', { p_query: 'Pride', p_page: 0 }),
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
      method === 'crm_businesses'
        ? { rows: [{ ...org, relationship_id: relationship.id }], total: 1 }
        : method === 'crm_detail'
          ? { ...relationship, version: 4 }
          : method === 'contact_center_list'
            ? { tickets: [ticket], total: 1 }
            : null,
  }));
  mount(<CrmDirectory kind="businesses" />, '/admin/postfach?view=crm&section=businesses');
  fireEvent.click(await screen.findByRole('button', { name: /Pride association/ }));
  const switchTo = (name: string) =>
    fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
  await screen.findByRole('link', { name: 'Full relationship' });
  switchTo('Contacts');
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
  switchTo('Follow-up');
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
  switchTo('Tickets');
  fireEvent.change(screen.getByLabelText('Find ticket'), { target: { value: '178' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Link ticket 178' }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('crm_ticket_link', {
      p_id: relationship.id,
      p_ticket: 't1',
      p_remove: false,
    }),
  );
  expect(screen.getByRole('dialog')).toBeVisible();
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
        method === 'crm_businesses'
          ? { rows: [{ ...org, relationship_id: relationship.id }], total: 1 }
          : method === 'crm_detail'
            ? relationship
            : null,
    };
  });
  mount(<CrmDirectory kind="businesses" />, '/admin/postfach?view=crm&section=businesses');
  fireEvent.click(await screen.findByRole('button', { name: /Pride association/ }));
  await screen.findByRole('link', { name: 'Full relationship' });
  const note = screen.getByLabelText('Private note');
  fireEvent.change(note, { target: { value: 'Follow up tomorrow' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add note' }));
  try {
    await waitFor(() => expect(note).toHaveValue(''));
    expect(rpc.mock.calls.filter(([name]) => name === 'crm_detail')).toHaveLength(2);
    expect(rpc.mock.calls.filter(([name]) => name === 'crm_businesses')).toHaveLength(1);
    fireEvent.change(note, { target: { value: 'Second note' } });
    expect(screen.getByRole('button', { name: 'Add note' })).toBeEnabled();
  } finally {
    release();
  }
});
