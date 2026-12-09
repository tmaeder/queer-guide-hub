import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchAutocomplete } from '@/lib/searchClient';
import { supabase } from '@/integrations/supabase/client';

export type MembershipKategorie = 'aktiv' | 'foerder';
export type BeitragModus = 'standard' | 'reduziert' | 'erlassen';
export type MembershipStatus =
  'pending' | 'active' | 'lapsed' | 'cancelled' | 'rejected' | 'revoked';

export interface AssociationSettings {
  revocation_days: number;
  fee_aktiv_cents: number;
  fee_foerder_cents: number;
  fee_reduziert_cents: number;
  fiscal_year_end_month: number;
}

export interface MyMembership {
  id: string;
  kategorie: MembershipKategorie;
  status: MembershipStatus;
  beitrag_modus: BeitragModus;
  jahresbeitrag_cents: number;
  organisation_name: string | null;
  consent_public_name: boolean;
  paid_through: string | null;
  admitted_at: string | null;
  applied_at: string;
  ends_at: string | null;
  stripe_customer_id: string | null;
}

export interface BoardMembershipRow {
  id: string;
  user_id: string;
  display_name: string | null;
  email: string;
  kategorie: MembershipKategorie;
  status: MembershipStatus;
  beitrag_modus: BeitragModus;
  jahresbeitrag_cents: number;
  organisation_name: string | null;
  organization_id: string | null;
  organization_slug: string | null;
  consent_public_name: boolean;
  paid_through: string | null;
  last_payment_at: string | null;
  applied_at: string;
  admitted_at: string | null;
  revocable_until: string | null;
  decision_note: string | null;
  ends_at: string | null;
  revoked_at: string | null;
  refunded_at: string | null;
  has_subscription: boolean;
}

export interface MembershipApplication {
  kategorie: MembershipKategorie;
  beitrag_modus: BeitragModus;
  organisation_name?: string;
  consent_public_name: boolean;
  /** Supporting members: chosen annual amount in Rappen (minimum enforced server-side). */
  amount_cents?: number;
  /** Supporting members joining as an existing organisation record. */
  organization_id?: string;
}

/** CHF amount from Rappen, e.g. 5000 -> "CHF 50". */
export function formatChf(cents: number): string {
  const francs = cents / 100;
  return `CHF ${Number.isInteger(francs) ? francs : francs.toFixed(2)}`;
}

async function invokeOrThrow<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) throw new Error(error.message || 'Request failed');
  return data as T;
}

export function useAssociationSettings(enabled = true) {
  return useQuery({
    queryKey: ['association-settings'],
    enabled,
    queryFn: async (): Promise<AssociationSettings | null> => {
      const { data, error } = await supabase
        .from('association_settings' as never)
        .select(
          'revocation_days, fee_aktiv_cents, fee_foerder_cents, fee_reduziert_cents, fiscal_year_end_month',
        )
        .eq('id', true)
        .maybeSingle();
      if (error) throw error;
      return data as AssociationSettings | null;
    },
    staleTime: 10 * 60 * 1000,
  });
}

export function useMyMembership(enabled = true) {
  return useQuery({
    queryKey: ['my-association-membership'],
    enabled,
    queryFn: async (): Promise<MyMembership | null> => {
      // RLS returns only the caller's own row.
      const { data, error } = await supabase
        .from('association_memberships' as never)
        .select(
          'id, kategorie, status, beitrag_modus, jahresbeitrag_cents, organisation_name, consent_public_name, paid_through, admitted_at, applied_at, ends_at, stripe_customer_id',
        )
        .maybeSingle();
      if (error) throw error;
      return data as MyMembership | null;
    },
  });
}

export function useApplyForMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: MembershipApplication) =>
      invokeOrThrow<{ url: string | null; applied?: boolean }>('create-checkout-session', {
        kind: 'membership',
        ...input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-association-membership'] }),
  });
}

export function useMembershipPortal() {
  return useMutation({
    mutationFn: async () => {
      const data = await invokeOrThrow<{ url: string }>('association-membership', {
        action: 'portal',
      });
      return data.url;
    },
  });
}

export function useResignMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      invokeOrThrow<{ ends_at: string | null; status: MembershipStatus }>(
        'association-membership',
        {
          action: 'resign',
        },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-association-membership'] }),
  });
}

export function useSetMembershipConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, consent }: { id: string; consent: boolean }) => {
      // Column-level grant: consent is the only field a member may write.
      const { error } = await supabase
        .from('association_memberships' as never)
        .update({ consent_public_name: consent, updated_at: new Date().toISOString() } as never)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-association-membership'] }),
  });
}

export function useBoardMemberships() {
  return useQuery({
    queryKey: ['association-board-memberships'],
    queryFn: async (): Promise<BoardMembershipRow[]> => {
      const { data, error } = await supabase.rpc('association_membership_list' as never);
      if (error) throw error;
      return (data ?? []) as BoardMembershipRow[];
    },
  });
}

export function useDecideMembership() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; decision: 'confirm' | 'reject' | 'revoke'; note?: string }) =>
      invokeOrThrow<{ status: MembershipStatus }>('association-membership', {
        action: 'decide',
        ...input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['association-board-memberships'] }),
  });
}

export interface OrganisationSuggestion {
  id: string;
  title: string;
  city: string | null;
  country: string | null;
  slug: string | null;
}

/** Existing organisations matching what a supporting member types (public search index). */
export function useOrganisationSuggestions(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ['association-org-suggestions', q],
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<OrganisationSuggestion[]> => {
      const hits = await fetchAutocomplete(q, ['organization'], 6, signal);
      return hits.map((h) => ({
        id: h.id,
        title: String(h.title ?? h.name ?? ''),
        city: typeof h.city === 'string' ? h.city : null,
        country: typeof h.country === 'string' ? h.country : null,
        slug: typeof h.slug === 'string' ? h.slug : null,
      }));
    },
  });
}

/** After Stripe checkout: ask the server to confirm the paid session with Stripe and admit. */
export function useConfirmMembershipPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      invokeOrThrow<{ status: MembershipStatus; confirmed: boolean }>('association-membership', {
        action: 'confirm',
        session_id: sessionId,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-association-membership'] }),
  });
}
