import { useRef } from 'react';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { trackSearchEvent } from '@/lib/searchClient';
import { enqueueMutation } from '@/lib/offline/mutationQueue';
import { qk } from '@/lib/queryKeys';

/**
 * Adding a place to a trip is a strong intent signal — feed it to the
 * recommendation engine's bias vector via the same `/track` pipe used by
 * search (event_type 'save'). Custom places have no entity id, so skip them.
 */
function trackPlaceAdded(
  row: { venue_id?: string | null; event_id?: string | null; hotel_id?: string | null },
  userId: string | null,
  source: string,
) {
  const tracked = row.venue_id
    ? { type: 'venue', id: row.venue_id }
    : row.event_id
      ? { type: 'event', id: row.event_id }
      : row.hotel_id
        ? { type: 'hotel', id: row.hotel_id }
        : null;
  if (tracked) void trackSearchEvent('save', tracked, { source }, userId);
}

// ── Types ──────────────────────────────────────────────────────
export interface Trip {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  cover_image_url: string | null;
  start_date: string | null;
  end_date: string | null;
  currency: string;
  adult_count?: number | null;
  status: 'planning' | 'active' | 'completed' | 'archived';
  is_public: boolean;
  created_at: string;
  updated_at: string;
  // Geo anchor (required for new trips via app-level validation; legacy rows may be null pre-backfill)
  primary_city_id: string | null;
  primary_country_id: string | null;
  primary_city_name: string | null;
  primary_country_code: string | null;
  timezone: string | null;
}

export interface TripMember {
  id: string;
  trip_id: string;
  user_id: string;
  role: 'owner' | 'editor' | 'viewer';
  invited_at: string;
  accepted_at: string | null;
  profiles?: { display_name: string | null; avatar_url: string | null } | null;
}

export interface TripDay {
  id: string;
  trip_id: string;
  date: string;
  title: string | null;
  notes: string | null;
  sort_order: number;
}

export interface TripPlace {
  id: string;
  trip_id: string;
  day_id: string | null;
  venue_id: string | null;
  event_id: string | null;
  hotel_id: string | null;
  custom_name: string | null;
  custom_address: string | null;
  latitude: number | null;
  longitude: number | null;
  city_id: string | null;
  country_id: string | null;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number | null;
  notes: string | null;
  category: string | null;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  booking_status: 'intent' | 'booked' | 'completed';
  reservation_id: string | null;
  /** Lucide icon slug for `category='note'` rows (see noteIcons.ts). */
  icon?: string | null;
  /**
   * User override for the heuristic route-leg transport mode.
   *
   * Kept as the literal union rather than importing `TransportMode` from
   * `components/trips/tripLegs`: hooks must not depend on components. The two
   * are pinned together by `tripLegs.test.ts`, which fails if a mode exists in
   * one and not the other — and the DB CHECK
   * (`trip_places_arrive_mode_check`) is the third copy that has to agree.
   */
  arrive_mode?:
    'walk' | 'cycle' | 'transit' | 'drive' | 'rideshare' | 'rail' | 'ferry' | 'flight' | null;
  // Joined relations
  venues?: {
    id: string;
    name: string;
    category: string | null;
    images: string[] | null;
    address: string | null;
  } | null;
  events?: {
    id: string;
    title: string;
    event_type: string | null;
    start_date: string | null;
    end_date: string | null;
    images: string[] | null;
  } | null;
  hotels?: {
    id: string;
    name: string;
    star_rating: number | null;
    images: string[] | null;
    address: string | null;
  } | null;
  cities?: { id: string; name: string } | null;
  countries?: {
    id: string;
    name: string;
    code: string | null;
    equality_score: number | null;
  } | null;
}

export interface TripWithDetails extends Trip {
  trip_members: TripMember[];
  trip_days: TripDay[];
  trip_places: TripPlace[];
}

/**
 * Client-side mirror of the RLS write rule: owners and accepted editors can
 * change a trip; viewers get a read-only UI. RLS stays the source of truth —
 * this only decides which affordances render.
 */
export function canEditTrip(
  trip: Pick<TripWithDetails, 'owner_id' | 'trip_members'>,
  userId: string | null | undefined,
): boolean {
  if (!userId) return false;
  if (trip.owner_id === userId) return true;
  return trip.trip_members.some(
    (m) => m.user_id === userId && (m.role === 'owner' || m.role === 'editor'),
  );
}

/** Only the owner may delete a trip (RLS `trips_delete` checks `owner_id`). */
export function canDeleteTrip(
  trip: Pick<Trip, 'owner_id'>,
  userId: string | null | undefined,
): boolean {
  return Boolean(userId) && trip.owner_id === userId;
}

/** Thrown when a trip delete removed no row (not the owner, or already gone). */
export class TripNotDeletedError extends Error {
  constructor() {
    super('Trip was not deleted');
    this.name = 'TripNotDeletedError';
  }
}

/**
 * Shape accepted by `addPlacesBulk`. `trip_id`/`created_by` are filled by the
 * mutation; `booking_status`/`reservation_id` fall back to their column
 * defaults (intent / null), so callers building rows from search or
 * recommendation hits can omit them.
 */
export type TripPlaceInsert = Omit<
  TripPlace,
  | 'id'
  | 'created_at'
  | 'trip_id'
  | 'created_by'
  | 'venues'
  | 'events'
  | 'hotels'
  | 'cities'
  | 'countries'
  | 'booking_status'
  | 'reservation_id'
> &
  Partial<Pick<TripPlace, 'booking_status' | 'reservation_id'>>;

type CreateTripInput = {
  title: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  currency?: string;
  adult_count?: number;
  cover_image_url?: string;
  // Geo anchor — required for new trips (enforced client-side in CreateTripDialog)
  primary_city_id: string;
  primary_country_id: string;
  primary_city_name?: string;
  primary_country_code?: string;
  timezone?: string;
  /**
   * Provenance for generated trips. /trips/discover stores the picks and the
   * seed that produced a line (`vibe:nightlife`, `pace:steady`, `seed:41`) so a
   * trip can be traced back to the line it came from — and so a shared line can
   * be regenerated exactly. Both columns already exist on `public.trips`.
   */
  vibe_tags?: string[];
  traveler_type?: string;
};

type UpdateTripInput = Partial<CreateTripInput> & {
  status?: Trip['status'];
  is_public?: boolean;
};

export type TripListItem = Trip & {
  /** Current user's accepted membership role, used to keep write actions off viewer-only trips. */
  membership_role?: TripMember['role'];
  member_count: number;
  place_count: number;
  day_count: number;
  /**
   * Minimum LGBTQ+ equality score across countries touched by this trip.
   * `null` when no places have countries resolved yet. Used by TripCard
   * to render a safety badge without a second round-trip.
   */
  min_equality_score: number | null;
};

// ── List user's trips ──────────────────────────────────────────
export function useTrips() {
  const { user } = useAuth();

  return useQuery({
    queryKey: qk.trip.list(user?.id),
    queryFn: async (): Promise<TripListItem[]> => {
      // Get trips where user is a member
      const { data: memberRows, error: memberErr } = await supabase
        .from('trip_members')
        .select('trip_id, role')
        .eq('user_id', user!.id)
        .not('accepted_at', 'is', null);

      if (memberErr) throw memberErr;
      const tripIds = memberRows?.map((m) => m.trip_id) || [];
      const roleByTrip = new Map(memberRows?.map((member) => [member.trip_id, member.role]) ?? []);
      if (tripIds.length === 0) return [];

      const { data, error } = await supabase
        .from('trips')
        .select('*, trip_members(id), trip_days(id), trip_places(id, countries(equality_score))')
        .in('id', tripIds)
        .order('updated_at', { ascending: false });

      if (error) throw error;
      return (data || []).map((t: Record<string, unknown>) => {
        const scores: number[] = ((t.trip_places as Array<Record<string, unknown>>) || [])
          .map(
            (p: Record<string, unknown>) =>
              (p.countries as Record<string, unknown>)?.equality_score,
          )
          .filter((s: unknown): s is number => typeof s === 'number');
        const min_equality_score = scores.length ? Math.min(...scores) : null;
        return {
          ...t,
          membership_role: roleByTrip.get(String(t.id)),
          member_count: t.trip_members?.length || 0,
          place_count: t.trip_places?.length || 0,
          day_count: t.trip_days?.length || 0,
          min_equality_score,
          trip_members: undefined,
          trip_places: undefined,
          trip_days: undefined,
        };
      });
    },
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
  });
}

// ── Single trip with full details ──────────────────────────────
export function useTrip(tripId: string | undefined) {
  const { user, loading } = useAuth();
  const query = useQuery({
    queryKey: [...qk.trip.detail(tripId), user?.id],
    queryFn: async (): Promise<TripWithDetails> => {
      // maybeSingle (not single): a nonexistent/unauthorized trip id must not
      // produce an HTTP 406 — the browser logs it as a console error, which
      // trips the packing-empty-trip e2e error guard. Missing row still throws
      // so consumers keep their error states.
      const { data: trip, error } = await supabase
        .from('trips')
        .select('*')
        .eq('id', tripId!)
        .maybeSingle();
      if (error) throw error;
      if (!trip) throw Object.assign(new Error('Trip not found'), { code: 'PGRST116' });

      // Parallel fetch related data
      const [membersRes, daysRes, placesRes] = await Promise.all([
        supabase
          .from('trip_members')
          .select('*, profiles:user_id(display_name, avatar_url)')
          .eq('trip_id', tripId!),
        supabase
          .from('trip_days')
          .select('*')
          .eq('trip_id', tripId!)
          .order('date', { ascending: true }),
        supabase
          .from('trip_places')
          .select(
            `
            *,
            venues:venue_id(id, name, category, images, address),
            events:event_id(id, title, event_type, start_date, end_date, images),
            hotels:hotel_id(id, name, star_rating, images, address),
            cities(id, name),
            countries(id, name, code, equality_score)
          `,
          )
          .eq('trip_id', tripId!)
          .order('sort_order', { ascending: true }),
      ]);

      if (membersRes.error) throw membersRes.error;
      if (daysRes.error) throw daysRes.error;
      if (placesRes.error) throw placesRes.error;

      return {
        ...trip,
        trip_members: (membersRes.data || []) as TripMember[],
        trip_days: (daysRes.data || []) as TripDay[],
        trip_places: (placesRes.data || []) as TripPlace[],
      };
    },
    enabled: !!tripId && !!user,
    staleTime: 2 * 60 * 1000,
  });
  return { ...query, isLoading: !!tripId && (loading || query.isLoading) };
}

// ── Mutations ──────────────────────────────────────────────────
export function useTripMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const createTrip = useMutation({
    mutationFn: async (input: CreateTripInput) => {
      const { data, error } = await supabase
        .from('trips')
        .insert({ ...input, owner_id: user!.id })
        .select()
        .single();
      if (error) throw error;
      return data as Trip;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
    },
  });

  const creationRequest = useRef<{ payload: string; id: string } | undefined>(undefined);
  const createTripWithStops = useMutation({
    mutationFn: async ({
      trip,
      stops,
      requestId,
    }: {
      trip: CreateTripInput;
      stops: (TripPlaceInsert & { day_date?: string })[];
      requestId?: string;
    }) => {
      if (!user) throw new Error('Not signed in');
      const payload = JSON.stringify([user.id, trip, stops, requestId]);
      if (creationRequest.current?.payload !== payload) {
        creationRequest.current = { payload, id: requestId ?? crypto.randomUUID() };
      }
      const request = creationRequest.current;
      const rpc =
        trip.adult_count === undefined ? 'create_trip_with_stops' : 'create_personalized_trip';
      const { data, error } = await untypedRpc<string>(rpc, {
        p_id: request.id,
        p_trip: trip,
        p_stops: stops,
      });
      if (error) throw error;
      if (!data) throw new Error('Trip creation returned no ID');
      if (creationRequest.current === request) creationRequest.current = undefined;
      return { id: data, title: trip.title, primary_city_name: trip.primary_city_name ?? null };
    },
    onSuccess: (_data, { stops }) => {
      for (const stop of stops) trackPlaceAdded(stop, user?.id ?? null, 'trip_add_bulk');
      return queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
    },
  });

  const reorderStops = useMutation({
    networkMode: 'always',
    mutationFn: async ({
      tripId,
      changes,
    }: {
      tripId: string;
      changes: {
        id: string;
        old_day_id: string | null;
        old_sort_order: number;
        day_id: string | null;
        sort_order: number;
      }[];
    }) => {
      if (!navigator.onLine) throw new Error('Connect to the internet to move stops');
      const { error } = await untypedRpc('reorder_trip_stops', {
        p_trip: tripId,
        p_changes: changes,
      });
      if (error) throw error;
    },
    onSettled: (_data, _error, { tripId }) =>
      queryClient.invalidateQueries({ queryKey: qk.trip.detail(tripId) }),
  });

  const updateTrip = useMutation({
    mutationFn: async ({ id, ...input }: UpdateTripInput & { id: string }) => {
      const { data, error } = await supabase
        .from('trips')
        .update(input)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data as Trip;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: qk.trip.detail(data.id) });
      queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
    },
  });

  const deleteTrip = useMutation({
    mutationFn: async (id: string) => {
      // RLS lets only the owner delete. A blocked delete is not an error in
      // Postgres — it removes 0 rows — so ask for the deleted ids and fail
      // when there are none, or the UI reports a deletion that never happened.
      const { data, error } = await supabase.from('trips').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new TripNotDeletedError();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
    },
  });

  const addPlace = useMutation({
    mutationFn: async (
      input: TripPlaceInsert & { trip_id: string; created_by?: string | null },
    ) => {
      const { data, error } = await supabase
        .from('trip_places')
        .insert({ ...input, created_by: user!.id })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: qk.trip.detail(data.trip_id) });
      queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
      queryClient.invalidateQueries({ queryKey: ['user-trip-places'] });
      trackPlaceAdded(data, user?.id ?? null, 'trip_add');
    },
  });

  // Bulk-insert several places in a single round-trip with ONE cache
  // invalidation. Looping `addPlace` thrashes the `qk.trip.detail(id)` query (N
  // refetches) and hits the DB N times — used by the saves→trip bridge and
  // engine-backed suggestions where the user adds many places at once.
  const addPlacesBulk = useMutation({
    mutationFn: async ({ tripId, rows }: { tripId: string; rows: TripPlaceInsert[] }) => {
      if (rows.length === 0) return { tripId, inserted: 0 };
      const { error } = await supabase
        .from('trip_places')
        .insert(rows.map((r) => ({ ...r, trip_id: tripId, created_by: user!.id })));
      if (error) throw error;
      for (const r of rows) trackPlaceAdded(r, user?.id ?? null, 'trip_add_bulk');
      return { tripId, inserted: rows.length };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: qk.trip.detail(data.tripId) });
      queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
    },
  });

  const updatePlace = useMutation({
    networkMode: 'always',
    // `trip_id` (optional) routes the offline queue + optimistic cache patch;
    // it is stripped before the UPDATE (never rewrites the column).
    mutationFn: async ({
      id,
      trip_id,
      onlyIfUnlinked,
      ...input
    }: {
      id: string;
      trip_id?: string;
      onlyIfUnlinked?: boolean;
      [key: string]: unknown;
    }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (onlyIfUnlinked) throw new Error('Linking a reservation requires a connection');
        if (!user) throw new Error('Not signed in');
        await enqueueMutation(user.id, 'trip_places', id, trip_id ?? null, input);
        return { trip_id: trip_id ?? null };
      }
      const update = supabase.from('trip_places').update(input).eq('id', id);
      if (trip_id) update.eq('trip_id', trip_id);
      if (onlyIfUnlinked) update.is('reservation_id', null).neq('booking_status', 'completed');
      const { data, error } = await update.select('trip_id').single();
      if (error) throw error;
      return data;
    },
    onMutate: async ({ id, trip_id, onlyIfUnlinked, ...input }) => {
      if (!trip_id || onlyIfUnlinked) return {};
      await queryClient.cancelQueries({ queryKey: qk.trip.detail(trip_id) });
      const key = [...qk.trip.detail(trip_id), user?.id];
      const prev = queryClient.getQueryData<TripWithDetails>(key);
      queryClient.setQueryData<TripWithDetails>(key, (old) =>
        old
          ? {
              ...old,
              trip_places: old.trip_places.map((p) => (p.id === id ? { ...p, ...input } : p)),
            }
          : old,
      );
      return { prev, key };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.prev && ctx.key) queryClient.setQueryData(ctx.key, ctx.prev);
      if (vars.onlyIfUnlinked && vars.trip_id) {
        void queryClient.invalidateQueries({ queryKey: qk.trip.detail(vars.trip_id) });
      }
    },
    onSuccess: (data) => {
      if (data.trip_id && (typeof navigator === 'undefined' || navigator.onLine)) {
        queryClient.invalidateQueries({ queryKey: qk.trip.detail(data.trip_id) });
      }
    },
  });

  const removePlace = useMutation({
    mutationFn: async ({ id, tripId }: { id: string; tripId: string }) => {
      const { error } = await supabase.from('trip_places').delete().eq('id', id);
      if (error) throw error;
      return { tripId };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: qk.trip.detail(data.tripId) });
      queryClient.invalidateQueries({ queryKey: qk.trip.lists() });
      queryClient.invalidateQueries({ queryKey: ['user-trip-places'] });
    },
  });

  const updateDay = useMutation({
    mutationFn: async ({ id, ...input }: { id: string; title?: string; notes?: string }) => {
      const { data, error } = await supabase
        .from('trip_days')
        .update(input)
        .eq('id', id)
        .select('trip_id')
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: qk.trip.detail(data.trip_id) });
    },
  });

  return {
    createTrip,
    createTripWithStops,
    reorderStops,
    updateTrip,
    deleteTrip,
    addPlace,
    addPlacesBulk,
    updatePlace,
    removePlace,
    updateDay,
  };
}
