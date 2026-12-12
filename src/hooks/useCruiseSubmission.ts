import { useMutation, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';
import {
  CRUISE_SUBMISSION_CONTENT_TYPE,
  buildCruiseSubmissionData,
  type CruiseBasics,
  type CruiseSubmissionData,
  type CruiseSubmissionDraft,
} from '@/lib/cruiseSubmission';

/**
 * Stores a cruise as a community submission. It is NOT staged into the event
 * pipeline: source-community-submissions only picks up content types it maps
 * to a target table, and 'cruise' is deliberately not one of them. An admin
 * takes it over with accept_cruise_submission.
 */
export function useSubmitCruise() {
  return useMutation({
    mutationFn: async (args: {
      userId: string;
      basics: CruiseBasics;
      draft: CruiseSubmissionDraft;
    }) => {
      const { error } = await supabase.from('community_submissions').insert({
        content_type: CRUISE_SUBMISSION_CONTENT_TYPE,
        data: buildCruiseSubmissionData(args.basics, args.draft),
        submitted_by: args.userId,
      });
      if (error) throw new Error(error.message);
    },
  });
}

export interface CruiseSubmissionCandidate {
  id: string;
  title: string;
  slug: string | null;
  start_date: string;
  end_date: string | null;
  event_type: string | null;
  city: string | null;
  venue_name: string | null;
  has_sailing: boolean;
  ship_name: string | null;
  reasons: string[];
}

/** Existing events this submission may describe (admin only). */
export function useCruiseSubmissionCandidates(submissionId: string | null) {
  return useQuery({
    queryKey: ['cruise-submission-candidates', submissionId],
    enabled: !!submissionId,
    queryFn: async (): Promise<CruiseSubmissionCandidate[]> => {
      const { data, error } = await untypedRpc('cruise_submission_candidates', {
        p_submission_id: submissionId,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as CruiseSubmissionCandidate[];
    },
  });
}

export interface CruiseSubmissionRow {
  id: string;
  status: string;
  submitted_at: string;
  data: CruiseSubmissionData;
  promoted_to_id: string | null;
}

/** The stored submission, read under admin RLS. */
export function useCruiseSubmission(submissionId: string | null) {
  return useQuery({
    queryKey: ['cruise-submission', submissionId],
    enabled: !!submissionId,
    queryFn: async (): Promise<CruiseSubmissionRow | null> => {
      const { data, error } = await supabase
        .from('community_submissions')
        .select('id, status, submitted_at, data, promoted_to_id')
        .eq('id', submissionId as string)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as unknown as CruiseSubmissionRow | null) ?? null;
    },
  });
}

export interface CruisePortCity {
  city_id: string;
  city_name: string;
  city_slug: string | null;
  latitude: number | null;
  longitude: number | null;
  country_id: string | null;
  country_name: string | null;
  country_code: string | null;
  country_slug: string | null;
  risk: {
    high_risk: boolean;
    criminalized: boolean;
    death_penalty: 'confirmed' | 'possible' | 'none';
  } | null;
}

/** Country and legal risk for the port cities of a submission (admin preview). */
export function useCruisePortCities(cityIds: string[]) {
  const ids = [...new Set(cityIds)].sort();
  return useQuery({
    queryKey: ['cruise-port-cities', ids],
    enabled: ids.length > 0,
    queryFn: async (): Promise<CruisePortCity[]> => {
      const { data, error } = await untypedRpc('cruise_submission_port_cities', {
        p_city_ids: ids,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as CruisePortCity[];
    },
  });
}
