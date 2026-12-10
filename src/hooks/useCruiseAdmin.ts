import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import type {
  CruiseBookingStatus,
  CruiseCrowd,
  CruiseRegion,
  CruiseSailingType,
} from '@/lib/cruise';

/** Editable sailing fields, as the CMS panel holds them. */
export interface CruiseSailingDraft {
  organization_id: string | null;
  organization_name: string | null;
  ship_name: string;
  cruise_line: string;
  sailing_type: CruiseSailingType | '';
  crowd: CruiseCrowd | '';
  nights: string;
  return_city_id: string | null;
  return_city_name: string | null;
  region: CruiseRegion | '';
  booking_status: CruiseBookingStatus;
  /** 'YYYY-MM-DD' or '' */
  status_checked_at: string;
  price_includes: string[];
}

export interface CruisePortDraft {
  key: string;
  day_number: string;
  port_date: string;
  is_sea_day: boolean;
  city_id: string | null;
  city_name: string | null;
  country_name: string | null;
  arrive_time: string;
  depart_time: string;
  is_overnight: boolean;
  status: 'scheduled' | 'cancelled' | 'substituted';
  note: string;
}

export interface CruiseAdminData {
  eventType: string | null;
  exists: boolean;
  sailing: CruiseSailingDraft;
  ports: CruisePortDraft[];
}

export const EMPTY_SAILING: CruiseSailingDraft = {
  organization_id: null,
  organization_name: null,
  ship_name: '',
  cruise_line: '',
  sailing_type: '',
  crowd: '',
  nights: '',
  return_city_id: null,
  return_city_name: null,
  region: '',
  booking_status: 'on_sale',
  status_checked_at: '',
  price_includes: [],
};

let portKey = 0;
export const newPortKey = () => `p${++portKey}`;

const time = (v: unknown) => (typeof v === 'string' ? v.slice(0, 5) : '');

/** Everything the panel edits for one event, read under admin RLS. */
export function useCruiseAdmin(eventId: string) {
  return useQuery({
    queryKey: ['admin-cruise', eventId],
    enabled: !!eventId,
    queryFn: async (): Promise<CruiseAdminData> => {
      const [ev, sail, ports] = await Promise.all([
        untypedFrom('events').select('event_type').eq('id', eventId).maybeSingle(),
        untypedFrom('cruise_sailings').select('*').eq('event_id', eventId).maybeSingle(),
        untypedFrom('cruise_ports').select('*').eq('event_id', eventId).order('seq'),
      ]);
      for (const r of [ev, sail, ports]) if (r.error) throw new Error(r.error.message);
      const s = sail.data as Record<string, unknown> | null;
      const p = (ports.data ?? []) as Array<Record<string, unknown>>;

      const cityIds = [
        ...new Set(
          [...p.map((x) => x.city_id), s?.return_city_id].filter(
            (x): x is string => typeof x === 'string',
          ),
        ),
      ];
      const cities = new Map<string, { name: string; country: string | null }>();
      if (cityIds.length > 0) {
        // Two plain reads, not an embed: cities.country_id carries no FK since
        // the geo-spine rollback, so PostgREST cannot join it.
        const { data, error } = await untypedFrom('cities')
          .select('id, name, country_id')
          .in('id', cityIds);
        if (error) throw new Error(error.message);
        const rows = (data ?? []) as Array<{ id: string; name: string; country_id: string | null }>;
        const countryIds = [
          ...new Set(rows.map((r) => r.country_id).filter((x): x is string => !!x)),
        ];
        const countryNames = new Map<string, string>();
        if (countryIds.length > 0) {
          const res = await untypedFrom('countries').select('id, name').in('id', countryIds);
          if (res.error) throw new Error(res.error.message);
          for (const c of (res.data ?? []) as Array<{ id: string; name: string }>)
            countryNames.set(c.id, c.name);
        }
        for (const c of rows)
          cities.set(c.id, {
            name: c.name,
            country: c.country_id ? (countryNames.get(c.country_id) ?? null) : null,
          });
      }
      let orgName: string | null = null;
      if (typeof s?.organization_id === 'string') {
        const { data } = await untypedFrom('organizations')
          .select('name')
          .eq('id', s.organization_id)
          .maybeSingle();
        orgName = (data as { name: string } | null)?.name ?? null;
      }

      const sailing: CruiseSailingDraft = s
        ? {
            organization_id: (s.organization_id as string | null) ?? null,
            organization_name: orgName,
            ship_name: (s.ship_name as string | null) ?? '',
            cruise_line: (s.cruise_line as string | null) ?? '',
            sailing_type: s.sailing_type as CruiseSailingType,
            crowd: s.crowd as CruiseCrowd,
            nights: s.nights == null ? '' : String(s.nights),
            return_city_id: (s.return_city_id as string | null) ?? null,
            return_city_name:
              typeof s.return_city_id === 'string'
                ? (cities.get(s.return_city_id)?.name ?? null)
                : null,
            region: s.region as CruiseRegion,
            booking_status: s.booking_status as CruiseBookingStatus,
            status_checked_at:
              typeof s.status_checked_at === 'string' ? s.status_checked_at.slice(0, 10) : '',
            price_includes: (s.price_includes as string[] | null) ?? [],
          }
        : EMPTY_SAILING;

      return {
        eventType: (ev.data as { event_type: string } | null)?.event_type ?? null,
        exists: !!s,
        sailing,
        ports: p.map((x) => {
          const city = typeof x.city_id === 'string' ? cities.get(x.city_id) : undefined;
          return {
            key: newPortKey(),
            day_number: String(x.day_number ?? ''),
            port_date: (x.port_date as string | null) ?? '',
            is_sea_day: !!x.is_sea_day,
            city_id: (x.city_id as string | null) ?? null,
            city_name: city?.name ?? null,
            country_name: city?.country ?? null,
            arrive_time: time(x.arrive_time),
            depart_time: time(x.depart_time),
            is_overnight: !!x.is_overnight,
            status: (x.status as CruisePortDraft['status']) ?? 'scheduled',
            note: (x.note as string | null) ?? '',
          };
        }),
      };
    },
  });
}

/** Problems that would make the save fail or publish a wrong itinerary. */
export function validateCruiseDraft(s: CruiseSailingDraft, ports: CruisePortDraft[]): string[] {
  const errors: string[] = [];
  if (!s.sailing_type) errors.push('Choose a sailing type.');
  if (!s.crowd) errors.push('Choose a crowd.');
  if (!s.region) errors.push('Choose a region.');
  if (s.nights && !/^\d+$/.test(s.nights)) errors.push('Nights must be a whole number.');
  ports.forEach((p, i) => {
    if (!p.is_sea_day && !p.city_id)
      errors.push(`Port ${i + 1}: choose a city or mark it as a sea day.`);
    if (p.day_number && !/^\d+$/.test(p.day_number))
      errors.push(`Port ${i + 1}: day must be a whole number.`);
  });
  return errors;
}

export function cruiseSavePayload(s: CruiseSailingDraft, ports: CruisePortDraft[]) {
  return {
    p_sailing: {
      organization_id: s.organization_id,
      ship_name: s.ship_name,
      cruise_line: s.cruise_line,
      sailing_type: s.sailing_type,
      crowd: s.crowd,
      nights: s.nights,
      return_city_id: s.return_city_id,
      region: s.region,
      booking_status: s.booking_status,
      status_checked_at: s.status_checked_at || null,
      price_includes: s.price_includes,
    },
    p_ports: ports.map((p) => ({
      day_number: p.day_number,
      port_date: p.port_date || null,
      is_sea_day: p.is_sea_day,
      city_id: p.is_sea_day ? null : p.city_id,
      arrive_time: p.arrive_time || null,
      depart_time: p.depart_time || null,
      is_overnight: p.is_overnight,
      status: p.status,
      note: p.note,
    })),
  };
}

function invalidate(qc: ReturnType<typeof useQueryClient>, eventId: string) {
  void qc.invalidateQueries({ queryKey: ['admin-cruise', eventId] });
  void qc.invalidateQueries({ queryKey: ['cruise-sailing', eventId] });
  void qc.invalidateQueries({ queryKey: ['cruise-list'] });
}

/** Saves sailing + itinerary in one transaction (admin_save_cruise). */
export function useSaveCruise(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (draft: { sailing: CruiseSailingDraft; ports: CruisePortDraft[] }) => {
      const { error } = await untypedRpc('admin_save_cruise', {
        p_event_id: eventId,
        ...cruiseSavePayload(draft.sailing, draft.ports),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(qc, eventId),
  });
}

/** Removes the cruise data; ports cascade. The event itself stays. */
export function useDeleteCruise(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await untypedFrom('cruise_sailings').delete().eq('event_id', eventId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(qc, eventId),
  });
}

/** Organisation search for the operator field. */
export function useOrganizationSearch(term: string) {
  const q = term.trim();
  return useQuery({
    queryKey: ['admin-org-search', q],
    enabled: q.length >= 2,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await untypedFrom('organizations')
        .select('id, name')
        .is('duplicate_of_id', null)
        .ilike('name', `%${q}%`)
        .order('name')
        .limit(8);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });
}
