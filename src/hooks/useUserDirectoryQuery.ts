import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { fetchMemberLocations, memberIdsByLocation } from '@/hooks/memberLocations';

export type Profile = {
  user_id: string;
  display_name?: string | null;
  avatar_url?: string | null;
  pronouns?: string | null;
  age_range?: string | null;
  /** Whole years, from member_ages: only for members who opted in and whose profile the viewer may see. */
  age?: number | null;
  verified_identity?: boolean | null;
  user_mode?: string | null;
  is_business?: boolean | null;
  bio?: string | null;
  /** City and country, from member_locations: only when the member shares it with the viewer. */
  location?: string | null;
  occupation?: string | null;
  education?: string | null;
  created_at?: string | null;
  gender_identity?: string | null;
  website?: string | null;
};

export interface UserFilters {
  searchQuery: string;
  location: string;
  ageRange: string;
  occupation: string;
  education: string;
  /** Shared interest tag ids (user_interests); any of them matches. */
  interests: string[];
  genderIdentity: string;
  isVerified: boolean;
  isBusiness: boolean;
  /** Only members whose profile photo shows a face (the on-device check's result). */
  facePhotoOnly: boolean;
  sortBy: 'newest' | 'oldest' | 'alphabetical' | 'match';
}

export const defaultUserFilters: UserFilters = {
  searchQuery: '',
  location: '',
  ageRange: 'all',
  occupation: '',
  education: 'all',
  interests: [],
  genderIdentity: 'all',
  isVerified: false,
  isBusiness: false,
  facePhotoOnly: false,
  sortBy: 'newest',
};

export const ageRanges = ['18-25', '26-35', '36-45', '46-55', '56-65', '65+'];

/** '26-35' -> {min:26,max:35}, '65+' -> {min:65,max:null}; null for 'all' or anything unknown. */
export function parseAgeRange(
  range: string | undefined,
): { min: number; max: number | null } | null {
  if (!range || range === 'all') return null;
  const plus = /^(\d+)\+$/.exec(range);
  if (plus) return { min: Number(plus[1]), max: null };
  const span = /^(\d+)-(\d+)$/.exec(range);
  if (span) return { min: Number(span[1]), max: Number(span[2]) };
  return null;
}
export const educationLevels = [
  'High School',
  'Some College',
  "Bachelor's",
  "Master's",
  'PhD',
  'Trade School',
];
export const genderIdentities = ['Man', 'Woman', 'Non-binary', 'Genderfluid', 'Agender', 'Other'];

interface UseUserDirectoryQueryArgs {
  filters: UserFilters;
  /** Defaults to true. */
  enabled?: boolean;
}

export const PROFILE_PAGE_SIZE = 60;

/**
 * Columns a signed-out visitor may read. `anon` holds a column-level SELECT grant on
 * `profiles` covering exactly this set (plus the presence columns `profile_status_v`
 * needs), so `select('*')` here would fail with `permission denied for table profiles`.
 *
 * `bio` is not rendered on the anon card — it backs the search `.or()` below, which is
 * visible signed-out. `location` is never selected here, signed in or not: it follows
 * privacy_settings.location_visibility and arrives through member_locations. Everything else the grid shows for anon is here;
 * the rest of the card sits behind `isAuthed` in UserDirectoryGrid.
 */
export const ANON_DIRECTORY_COLS =
  'user_id, display_name, avatar_url, bio, website, user_mode, is_business, verified_identity, created_at';

/**
 * The anon set plus the fields the signed-in card renders and its filter panel queries.
 *
 * Spelled out in full rather than composed as `${ANON_DIRECTORY_COLS}, ...`: postgrest-js
 * parses the select list at the TYPE level, and a template-literal type defeats that
 * parser — it degrades the result to `ParserError[]`, which then fails the `as Profile[]`
 * cast below. Keep both as plain literals.
 */
export const AUTHED_DIRECTORY_COLS =
  'user_id, display_name, avatar_url, bio, website, user_mode, is_business, verified_identity, created_at, pronouns, age_range, occupation, education, gender_identity';

export function useUserDirectoryQuery({ filters, enabled = true }: UseUserDirectoryQueryArgs) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['user-directory', filters, user?.id],
    enabled,
    queryFn: async () => {
      // postgrest-js parses the select list at the TYPE level, and it cannot parse a
      // *union* of two literals — passing `user ? AUTHED : ANON` directly degrades the
      // result to `ParserError[]`. Pinning the parameter to the anon literal keeps the
      // inference working and is the honest description of the contract: the anon columns
      // are the guaranteed subset, and a signed-in caller gets strictly more.
      const columns = (
        user ? AUTHED_DIRECTORY_COLS : ANON_DIRECTORY_COLS
      ) as typeof ANON_DIRECTORY_COLS;
      let query = supabase.from('profiles').select(columns).limit(PROFILE_PAGE_SIZE);

      if (filters.searchQuery) {
        const escaped = filters.searchQuery.replace(/[,()]/g, ' ').trim();
        if (escaped) {
          // Matches by place come from member_ids_by_location, which leaves out members
          // who hide their location. A failure there just drops the place matches.
          const byPlace = user ? ((await memberIdsByLocation(escaped)).data ?? []) : [];
          const clauses = [`display_name.ilike.%${escaped}%`, `bio.ilike.%${escaped}%`];
          if (byPlace.length > 0) clauses.push(`user_id.in.(${byPlace.join(',')})`);
          query = query.or(clauses.join(','));
        }
      }

      if (filters.location) {
        if (!user) return [];
        const { data: ids, error: idsError } = await memberIdsByLocation(filters.location);
        if (idsError) throw new Error(`Failed to load profiles: ${idsError.message}`);
        if (!ids || ids.length === 0) return [];
        query = query.in('user_id', ids);
      }

      // Age filters on the real age. Only members who opted in to showing it
      // can match; member_ids_by_age applies the same audience rule as the card.
      const ageBounds = parseAgeRange(filters.ageRange);
      if (ageBounds) {
        if (!user) return [];
        const { data: ids, error: idsError } = await untypedRpc<string[]>('member_ids_by_age', {
          p_min_age: ageBounds.min,
          p_max_age: ageBounds.max,
        });
        if (idsError) throw new Error(`Failed to load profiles: ${idsError.message}`);
        if (!ids || ids.length === 0) return [];
        query = query.in('user_id', ids);
      }

      // Members who picked any of these interests (shared picks only, and only
      // members whose interests the viewer may see: member_ids_by_interests).
      if (filters.interests.length > 0) {
        if (!user) return [];
        const { data: ids, error: idsError } = await untypedRpc<string[]>(
          'member_ids_by_interests',
          { p_tag_ids: filters.interests },
        );
        if (idsError) throw new Error(`Failed to load profiles: ${idsError.message}`);
        if (!ids || ids.length === 0) return [];
        query = query.in('user_id', ids);
      }

      if (filters.occupation) {
        query = query.ilike('occupation', `%${filters.occupation}%`);
      }

      if (filters.education && filters.education !== 'all') {
        query = query.eq('education', filters.education);
      }

      if (filters.genderIdentity && filters.genderIdentity !== 'all') {
        query = query.eq('gender_identity', filters.genderIdentity);
      }

      if (filters.isBusiness) {
        query = query.eq('is_business', true);
      }

      if (filters.isVerified) {
        query = query.eq('verified_identity', true);
      }

      // The photo check writes `qg-face=1` into the avatar URL's fragment when
      // it finds a face (src/lib/avatarLabels.ts). Photos uploaded before the
      // check existed carry no result and are left out by this filter.
      if (filters.facePhotoOnly) {
        query = query.like('avatar_url', '%qg-face=1%');
      }

      switch (filters.sortBy) {
        case 'oldest':
          query = query.order('created_at', { ascending: true, nullsFirst: false });
          break;
        case 'alphabetical':
          query = query.order('display_name', { ascending: true, nullsFirst: false });
          break;
        default:
          query = query.order('created_at', { ascending: false, nullsFirst: false });
      }

      const { data, error } = await query;
      if (error) {
        console.warn('Profile fetch error:', error);
        throw new Error(`Failed to load profiles: ${error.message}`);
      }

      let filteredData = (data ?? []) as Profile[];

      // Private members are hidden by RLS but still show a basic card to other
      // signed-in members (member_cards: name, avatar, mode, join date only).
      // Those cards carry none of the attribute filters' fields, so they join
      // only when no attribute filter is active.
      const attributeFilterActive =
        !!filters.location ||
        (filters.ageRange && filters.ageRange !== 'all') ||
        !!filters.occupation ||
        (filters.education && filters.education !== 'all') ||
        (filters.genderIdentity && filters.genderIdentity !== 'all') ||
        filters.isBusiness ||
        filters.isVerified ||
        filters.interests.length > 0;
      if (user && !attributeFilterActive) {
        const { data: cards, error: cardsError } = await untypedRpc<Partial<Profile>[]>(
          'member_cards',
          {
            p_search: filters.searchQuery || undefined,
            p_limit: PROFILE_PAGE_SIZE,
          },
        );
        if (!cardsError && cards) {
          const seen = new Set(filteredData.map((p) => p.user_id));
          const extra = cards.filter((c) => !seen.has(c.user_id!));
          filteredData = [...filteredData, ...(extra as Profile[])];
          const byCreated = (a: Profile, b: Profile) =>
            String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
          if (filters.sortBy === 'oldest') filteredData.sort((a, b) => byCreated(b, a));
          else if (filters.sortBy === 'alphabetical')
            filteredData.sort((a, b) =>
              String(a.display_name ?? '').localeCompare(String(b.display_name ?? '')),
            );
          else if (filters.sortBy !== 'match') filteredData.sort(byCreated);
        }
      }

      // Compatibility sort: re-order the already-filtered set by the shared
      // people-matching engine. Signed-in only; profiles the engine doesn't
      // rank (e.g. not discoverable) fall to the end in their existing order.
      if (filters.sortBy === 'match' && user) {
        const { data: ranked, error: rankError } = await supabase.rpc('people_discovery', {
          p_viewer: user.id,
          p_mode: 'locals',
          p_limit: 300,
        });
        if (!rankError && ranked) {
          const rankIndex = new Map<string, number>(
            (ranked as { user_id: string }[]).map((r, i) => [r.user_id, i]),
          );
          const at = (id: string) => rankIndex.get(id) ?? Number.MAX_SAFE_INTEGER;
          filteredData = [...filteredData].sort((a, b) => at(a.user_id) - at(b.user_id));
        }
      }

      // Ages for the cards. date_of_birth is not selectable here, so member_ages
      // derives the age server-side, only for members who opted in and whose
      // full profile this viewer may see. A failure just leaves ages off.
      if (user && filteredData.length > 0) {
        const { data: ages, error: agesError } = await untypedRpc<
          { user_id: string; age: number }[]
        >('member_ages', { p_user_ids: filteredData.map((p) => p.user_id) });
        if (!agesError && ages && ages.length > 0) {
          const ageById = new Map(ages.map((a) => [a.user_id, a.age]));
          filteredData = filteredData.map((p) =>
            ageById.has(p.user_id) ? { ...p, age: ageById.get(p.user_id) } : p,
          );
        }
      }

      // Locations for the cards, only where the member shares theirs with this viewer.
      if (user && filteredData.length > 0) {
        const locationById = await fetchMemberLocations(filteredData.map((p) => p.user_id));
        filteredData = filteredData.map((p) =>
          locationById.has(p.user_id) ? { ...p, location: locationById.get(p.user_id) } : p,
        );
      }

      return filteredData;
    },
    retry: 2,
    retryDelay: 1000,
    staleTime: 30_000,
  });
}
