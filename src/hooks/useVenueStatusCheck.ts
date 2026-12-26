import { useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from './useAuth';

export type VenueStatusAnswer = 'open' | 'closed' | 'not_sure';

export interface MyVenueStatusReport {
  /** False when the question is not offered (country, new account, venue decided). */
  eligible: boolean;
  answer?: VenueStatusAnswer | null;
  note?: string | null;
  link?: string | null;
}

export type VenueStatusFailure = 'invalid' | 'invalid_link' | 'unavailable' | 'rate_limited';

export class VenueStatusError extends Error {
  constructor(readonly reason: VenueStatusFailure) {
    super(reason);
  }
}

/** The signed-in member's own answer for a venue we only presume is closed. */
export function useVenueStatusCheck(venueId: string) {
  const { user } = useAuth();
  const client = useQueryClient();
  const queryKey = ['venue-status-check', venueId, user?.id];
  const query = useQuery({
    queryKey,
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedRpc<MyVenueStatusReport>('get_my_venue_status_report', {
        p_venue_id: venueId,
      });
      if (error) throw new Error(error.message);
      return data ?? { eligible: false };
    },
  });

  const submit = async (answer: VenueStatusAnswer, note: string, link: string) => {
    const { data, error } = await untypedRpc<{ ok: boolean; reason?: VenueStatusFailure }>(
      'submit_venue_status_report',
      { p_venue_id: venueId, p_answer: answer, p_note: note || null, p_link: link || null },
    );
    if (error) throw new Error(error.message);
    if (!data?.ok) throw new VenueStatusError(data?.reason ?? 'invalid');
    await client.invalidateQueries({ queryKey });
  };

  const withdraw = async () => {
    const { error } = await untypedRpc('withdraw_venue_status_report', { p_venue_id: venueId });
    if (error) throw new Error(error.message);
    await client.invalidateQueries({ queryKey });
  };

  return { ...query, submit, withdraw };
}

export interface VenueStatusEvidence {
  open: number;
  closed: number;
  not_sure: number;
  comments: {
    answer: VenueStatusAnswer;
    note: string | null;
    link: string | null;
    month: string;
  }[];
}

/** Admin only. Never says who answered. */
export function useVenueStatusEvidence(venueId: string | null) {
  return useQuery({
    queryKey: ['venue-status-evidence', venueId],
    enabled: !!venueId,
    queryFn: async () => {
      const { data, error } = await untypedRpc<VenueStatusEvidence>('admin_venue_status_reports', {
        p_venue_id: venueId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });
}
