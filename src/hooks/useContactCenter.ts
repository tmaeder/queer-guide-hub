import { useId } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { untypedFrom, untypedRpc, untypedSupabase } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import type { ContactTicket, ContactRule, ContactEvent } from '@/lib/contactCenter';
import type { StaffReply } from '@/components/admin/StaffReplyDialog';

export function useContactCenter(
  filters: {
    search: string;
    revision: number;
    view: string;
    queue: string;
    source: string;
    page: number;
  },
  selectedId: string | null = null,
) {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ['contact-center', user?.id];
  const searchSession = useId();
  const { view, queue, source, page } = filters;
  const list = useQuery({
    queryKey: [...key, 'tickets', searchSession, filters.revision, view, queue, source, page],
    gcTime: 0,
    enabled: !!user,
    refetchInterval: 30_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('contact_center_list', {
          p_search: filters.search,
          p_view: filters.view,
          p_queue: filters.queue,
          p_source: filters.source,
          p_page: filters.page,
        })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Could not load tickets.');
      return data as { tickets: ContactTicket[]; total: number; counts: Record<string, number> };
    },
  });
  const selectedTicket = useQuery({
    queryKey: [...key, 'selected', selectedId],
    enabled: !!user && !!selectedId,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<{ tickets: ContactTicket[] }>(
        'contact_center_list',
        { p_view: 'all', p_ticket: selectedId },
      );
      if (error) throw new Error(error.message);
      if (!data?.tickets[0]) throw new Error('Ticket no longer available.');
      return data.tickets[0];
    },
  });
  const rules = useQuery({
    queryKey: [...key, 'rules'],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedFrom('contact_center_rules')
        .select('*')
        .order('response_hours');
      if (error) throw error;
      return data as unknown as ContactRule[];
    },
  });
  const staff = useContactCenterStaff();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['admin-crm', user?.id, 'history'] });
    return client.invalidateQueries({ queryKey: key });
  };
  const update = useMutation({
    mutationFn: async ({
      ticket,
      patch,
    }: {
      ticket: ContactTicket;
      patch: Record<string, string | null>;
    }) => {
      const { error } = await untypedRpc('contact_center_update', {
        p_id: ticket.id,
        p_version: ticket.version,
        p_patch: patch,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (error) => {
      toast.error(error.message);
      void refresh();
    },
  });
  return { user, list, selectedTicket, rules, staff, update, refresh };
}
export function useContactCenterStaff() {
  const { user } = useAuth();
  const key = ['contact-center', user?.id];
  return useQuery({
    queryKey: [...key, 'staff'],
    enabled: !!user,
    queryFn: async () => {
      const { data: roles, error } = await untypedFrom('user_roles')
        .select('user_id')
        .eq('role', 'admin');
      if (error) throw error;
      const ids = [...new Set((roles ?? []).map((r) => String(r.user_id)))];
      if (!ids.length) return [];
      const profiles = await untypedFrom('profiles')
        .select('user_id,display_name,username')
        .in('user_id', ids);
      if (profiles.error) throw profiles.error;
      return (profiles.data ?? []).map((p) => ({
        id: String(p.user_id),
        name: String(p.display_name || p.username || p.user_id),
      }));
    },
  });
}

export function useContactConversation(ticket: ContactTicket) {
  const client = useQueryClient();
  const { user } = useAuth();
  const key = ['contact-center', user?.id, 'conversation', ticket.id];
  const events = useQuery({
    queryKey: key,
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await untypedFrom('contact_center_events')
        .select('*')
        .eq('ticket_id', ticket.id)
        .order('created_at');
      if (error) throw error;
      return data as unknown as ContactEvent[];
    },
  });
  const replies = useQuery({
    queryKey: [...key, 'replies'],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await untypedRpc<StaffReply[]>('contact_center_replies', {
        p_ticket: ticket.id,
      });
      if (error) throw new Error(error.message);
      return (data ?? []).filter(
        (r) => r.source_type === ticket.source_type && r.source_id === ticket.source_id,
      );
    },
  });
  const note = useMutation({
    mutationFn: async (body: string) => {
      const { error } = await untypedRpc('contact_center_note', { p_id: ticket.id, p_body: body });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success('Note saved');
      void client.invalidateQueries({ queryKey: ['admin-crm', user?.id, 'history'] });
      void client.invalidateQueries({ queryKey: key });
    },
  });
  return { events, replies, note };
}

export function useContactContext(ticketId: string, search: string) {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ['contact-center', user?.id];
  const context = useQuery({
    queryKey: [...key, 'context', ticketId],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedRpc<import('@/lib/contactCenter').ContactContext>(
        'contact_center_context_get',
        { p_ticket: ticketId },
      );
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const content = useQuery({
    queryKey: [...key, 'content', ticketId, search],
    enabled: !!user,
    queryFn: async ({ signal }) => {
      const { data, error } = await untypedSupabase
        .rpc('contact_center_content', { p_ticket: ticketId, p_query: search })
        .abortSignal(signal);
      if (error) throw new Error(error.message);
      return data as import('@/lib/contactCenter').ContactContent[];
    },
  });
  const link = useMutation({
    mutationFn: async ({ doc, remove }: { doc: string; remove: boolean }) => {
      const { error } = await untypedRpc('contact_center_link', {
        p_ticket: ticketId,
        p_doc: doc,
        p_remove: remove,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const invitations = useQuery({
    queryKey: [...key, 'invitations', ticketId],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedRpc<ManagementInvitation[]>(
        'contact_center_invitations',
        {
          p_ticket: ticketId,
        },
      );
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const invite = useMutation({
    mutationFn: async (item: ManagementInvitation) => {
      const { error } = item.can_invite_sender
        ? await untypedRpc('contact_center_invite_sender', {
            p_ticket: ticketId,
            p_doc: item.doc_id,
            p_email: item.email,
            p_replace: item.invitation_id ?? null,
          })
        : item.invitation_id
          ? await untypedRpc('contact_center_resend_invitation', {
              p_ticket: ticketId,
              p_invitation: item.invitation_id,
            })
          : await untypedRpc('contact_center_invite', {
              p_ticket: ticketId,
              p_doc: item.doc_id,
              p_email: item.email,
            });
      if (error) throw new Error(error.message);
    },
    onSuccess: (_, item) =>
      toast.success(
        item.invitation_id ? 'Replacement invitation queued' : 'Management invitation queued',
      ),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['claim-outreach'] }),
      ]),
  });
  return { context, content, link, invitations, invite };
}

export interface ManagementInvitation {
  entity_id: string;
  kind: string;
  linked: boolean;
  managed: boolean;
  owner_email: string | null;
  doc_id: string;
  title: string;
  city: string | null;
  email: string;
  can_send: boolean;
  can_invite_sender?: boolean;
  private_invitation?: boolean;
  invitation_id: string | null;
  origin: 'outreach' | 'self_service' | null;
  can_resend: boolean;
  status: 'sent' | 'claimed' | 'expired' | 'declined' | 'bounced' | null;
  delivery: string | null;
  claim: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  responded_at: string | null;
  expires_at: string | null;
}

interface OwnerAccount {
  id: string;
  email: string;
  username: string | null;
}

export function useDirectOwnership(ticket: string, item: ManagementInvitation) {
  const client = useQueryClient();
  const lookup = useMutation({
    mutationFn: async (email: string) => {
      const { data, error } = await untypedRpc<OwnerAccount>('contact_center_owner_account', {
        p_email: email.trim(),
      });
      if (error || !data) throw new Error(error?.message || 'Account unavailable.');
      return data;
    },
  });
  const assign = useMutation({
    mutationFn: async (account: OwnerAccount) => {
      const { error } = await untypedRpc('contact_center_assign_listing', {
        p_ticket: ticket,
        p_doc: item.doc_id,
        p_entity: item.entity_id,
        p_user: account.id,
        p_email: account.email,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => toast.success('Listing assigned to verified account'),
    onSettled: () =>
      Promise.all(
        ['contact-center', 'listing-ownership', 'claim-outreach'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
  return { lookup, assign };
}
