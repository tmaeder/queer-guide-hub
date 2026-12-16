import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedRpc } from '@/integrations/supabase/untyped';
import {
  buildCruiseSubmissionData,
  type CruiseBasics,
  type CruiseSubmissionDraft,
  type ManagedCruise,
} from '@/lib/cruiseSubmission';

/**
 * Cruises the signed-in user may maintain: those run by an organisation the
 * user is the verified owner of (listing_owner_claims). The rights are checked
 * again on every write, so a revoked claim stops working at once.
 */
export function useManagedCruises() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['managed-cruises', user?.id],
    enabled: Boolean(user),
    queryFn: async (): Promise<ManagedCruise[]> => {
      const { data, error } = await untypedRpc<ManagedCruise[]>('my_managed_cruises');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

export interface ManagedCruiseChanges {
  booking_status?: string;
  price_min?: string;
  currency?: string;
  price_includes?: string[];
  ticket_url?: string;
  description?: string;
}

/** Live update of status, price, inclusions, link and description. */
export function useUpdateManagedCruise() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: {
      eventId: string;
      changes: ManagedCruiseChanges;
      expectedUpdatedAt: string;
    }) => {
      const { data, error } = await untypedRpc('update_managed_cruise', {
        p_event_id: args.eventId,
        p_changes: args.changes,
        p_expected_updated_at: args.expectedUpdatedAt,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_d, args) => {
      void qc.invalidateQueries({ queryKey: ['managed-cruises'] });
      void qc.invalidateQueries({ queryKey: ['cruise-sailing', args.eventId] });
      void qc.invalidateQueries({ queryKey: ['cruise-list'] });
    },
  });
}

/** Everything else (title, dates, ship, route) goes to review as a change request. */
export function useRequestCruiseChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: {
      eventId: string;
      basics: CruiseBasics;
      draft: CruiseSubmissionDraft;
    }) => {
      const { error } = await untypedRpc('request_cruise_change', {
        p_event_id: args.eventId,
        p_data: buildCruiseSubmissionData(args.basics, args.draft),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['managed-cruises'] }),
  });
}
