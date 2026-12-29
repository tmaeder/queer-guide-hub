/**
 * DUP-4 — small page-specific fetchers / mutations extracted out of pages.
 * Grouped here rather than splitting into one hook file per page.
 */
import { useQuery } from '@tanstack/react-query';
import { mirrorRsvp } from '@/hooks/blueskyActivity';
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { fetchMemberLocations } from '@/hooks/memberLocations';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useAbortableQuery } from '@/hooks/useAbortableQuery';
import type { Tables } from '@/integrations/supabase/types';
import { logCmsAudit } from '@/lib/admin-audit';
import { UUID_RE } from '@/lib/uuid';
import { isAdminOnlyClosedVenue } from '@/lib/venueClosureLabel';

const STALE = 5 * 60_000;
const STALE_LONG = 30 * 60_000;

/** HotelDetail.tsx fallback when slug is a uuid. */
export function useHotelByIdFallback<T = unknown>(
  joinSpec: string,
  idOrSlug: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['hotel-by-id-fallback', idOrSlug, joinSpec],
    enabled: enabled && !!idOrSlug,
    staleTime: STALE,
    queryFn: async (): Promise<T | null> => {
      const { data } = await supabase
        .from('hotels')
        .select(joinSpec)
        .eq('id', idOrSlug as string)
        .maybeSingle();
      return (data as T | null) ?? null;
    },
  });
}

/** PersonalityDetail.tsx — fetch a published country slug by name. */
export function useCountrySlugByName(name: string | null | undefined) {
  return useQuery({
    queryKey: ['country-slug-by-name', name],
    enabled: !!name,
    staleTime: STALE_LONG,
    queryFn: async () => {
      const { data } = await supabase
        .from('countries')
        .select('slug')
        .eq('name', name as string)
        .eq('seo_indexable', true)
        .is('duplicate_of_id', null)
        .not('shell_status', 'in', '(ghost,merged)')
        .not('slug', 'is', null)
        .maybeSingle();
      return data?.slug ?? null;
    },
  });
}

/** SubmitForm.tsx — fetch country name by id. */
export async function fetchCountryNameById(id: string): Promise<string | null> {
  const { data } = await supabase.from('countries').select('name').eq('id', id).single();
  return (data?.name as string | undefined) ?? null;
}

/**
 * ProfessionDetail.tsx — personalities for one profession.
 *
 * Three things this query got wrong until 2026-08-14, all measured on prod:
 *
 * 1. No `visibility` filter. RLS does NOT contain this — the anon key can read
 *    16,060 personality rows of which 14,448 are `visibility='draft'`, so the
 *    page published them. /professions/drag queen rendered 25 draft rows out of
 *    52 ("10th place", "3rd place" — import junk), and /professions/adult
 *    performer rendered 571 drafts. 171 profession pages were affected.
 *    Explicit filters are mandatory here; see the same lesson in
 *    functions/_lib/detail.ts, which learned it for the crawler path.
 *
 * 2. No `is_adult` filter, while /personalities defaults to hiding adult
 *    performers and this surface has no toggle to opt in. It was listing 574 of
 *    them to anonymous visitors.
 *
 * 3. No profession filter and no limit. It fetched the WHOLE table and matched
 *    client-side, but PostgREST hard-caps at 1000 rows — verified, `limit=1500`
 *    and `limit=5000` both return exactly 1000 — so it saw 1,000 of 12,169 rows
 *    ordered by name and every profession late in the alphabet silently lost
 *    people. Filtering by visibility alone does not fix this: that is still
 *    1,612 rows, over the cap.
 *
 * The directory query matches exact occupation labels, approved aliases, and
 * explicitly assigned canonical roles before applying the public result limit.
 */
export function usePersonalitiesByProfession(profession?: string) {
  return useQuery({
    queryKey: ['personalities-with-profession', profession ?? null],
    staleTime: STALE,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_profession_people', {
        p_profession: profession,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * ProfessionDetail.tsx — canonical spelling of a /professions/:x slug.
 *
 * The 2026-09 German normalization rewrote `personalities.profession` corpus-wide,
 * so a bookmarked or indexed `/professions/Schauspieler%2Fin` now matches nobody.
 * A redirect table is not an option — there were 1,440 distinct legacy values — but
 * normalize_profession() maps all of them in one call and is already granted to
 * anon. Nothing in the app BUILDS these URLs (the route exists for external links
 * and crawlers only), so this is queried on the empty-result path and cached long.
 */
export function useCanonicalProfession(profession: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['canonical-profession', profession ?? null],
    enabled: enabled && !!profession,
    staleTime: STALE_LONG,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('normalize_profession', {
        p: profession as string,
      });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  });
}

/** AdminGroups.tsx — delete community group. */
export async function deleteCommunityGroup(id: string) {
  const { error } = await supabase.from('community_groups').delete().eq('id', id);
  return { error };
}

/** AdminMarketplace.tsx — delete marketplace listing. */
export async function deleteMarketplaceListing(id: string) {
  const { error } = await supabase.from('marketplace_listings').delete().eq('id', id);
  return { error };
}

/** AdminRedirects.tsx — fetch full redirect by id. */
export async function fetchRedirectById<T = unknown>(id: string): Promise<T | null> {
  const { data } = await supabase.from('redirects').select('*').eq('id', id).single();
  return (data as T | null) ?? null;
}

/** EventDetail.tsx — upsert attendance.
 *
 * D4: must specify `onConflict: 'event_id,user_id'` because the table's
 * primary key is `id` (auto-generated) while uniqueness is enforced by
 * the (event_id, user_id) constraint. Without onConflict, the second
 * call for the same (event, user) tries to INSERT a new row and hits a
 * 23505 unique violation surfaced as "Failed to update attendance".
 */
export async function upsertEventAttendance(payload: {
  event_id: string;
  user_id: string;
  status: 'going' | 'interested' | 'not_going';
}) {
  const { error } = await supabase
    .from('event_attendees')
    .upsert(payload, { onConflict: 'event_id,user_id' });
  if (!error) mirrorRsvp(payload.event_id, payload.status);
  return { error };
}

/** AdminReview.tsx — count news_articles in quality review. */
export async function fetchNewsQualityReviewCount(): Promise<number> {
  const { count, error } = await supabase
    .from('news_articles')
    .select('id', { count: 'exact', head: true })
    .eq('quality_status', 'review');
  return error ? 0 : (count ?? 0);
}

/** AdminReview.tsx — count entity_link_review pending rows. */
export async function fetchEntityLinkReviewCount(): Promise<number> {
  // entity_link_review isn't in the generated supabase types yet.
  const { count, error } = await untypedFrom('entity_link_review')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  return error ? 0 : (count ?? 0);
}

/** EventDetail.parts.tsx — slug→uuid fallback + attendees fetch. */
export async function fetchEventBySlugOrId<T extends { id: string }>(
  slug: string,
  selectFields: string,
  userId: string | undefined,
): Promise<
  | (T & {
      attendee_counts: { going: number; interested: number };
      user_attendance: string | null;
    })
  | null
> {
  // `status='cancelled'` is what the existence engine writes to archive an
  // event, and useEvents.tsx already filters the list on `status='active'` —
  // but this detail fetcher did not, so an archived event kept its public page.
  //
  // `neq` rather than `eq('active')`: the date lifecycle also writes 'completed'
  // for past events, and this corpus is ~99% past events that legitimately keep
  // their page.
  //
  // The `status.is.null` arm is not defensive noise: the column is NULLABLE
  // (default 'active'), and a bare `.neq()` drops NULL rows because NULL<>'x'
  // is NULL, not true. A NULL-status event would 404 forever with no way to
  // see why. It also keeps this agreeing with the marketplace RLS predicate,
  // which coalesces NULL to 'active'.
  // 'unconfirmed' is a recurring-series date beyond the publication horizon
  // (migration 99991797618787): hidden until a source lists it again, and the
  // crawler renderer already 404s it, so the SPA must agree.
  const NOT_CANCELLED = 'status.is.null,status.not.in.(cancelled,unconfirmed)';
  let { data, error } = await supabase
    .from('events')
    .select(selectFields)
    .eq('slug', slug)
    .or(NOT_CANCELLED)
    .single();
  if (error && /uuid|invalid|no rows/i.test(error.message || '')) {
    const fb = await supabase
      .from('events')
      .select(selectFields)
      .eq('id', slug)
      .or(NOT_CANCELLED)
      .single();
    data = fb.data;
    error = fb.error;
  }
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null;
    throw error;
  }
  if (!data) return null;
  const event = data as T;

  // Aggregate counts via SECURITY DEFINER RPC (event_attendees has restricted
  // SELECT — individual rows are not publicly readable).
  const { data: countsRows } = await supabase.rpc('event_attendee_counts', {
    event_ids: [event.id],
  });
  const row = countsRows?.[0] as { going_count: number; interested_count: number } | undefined;
  const attendee_counts = {
    going: row?.going_count ?? 0,
    interested: row?.interested_count ?? 0,
  };

  let user_attendance: string | null = null;
  if (userId) {
    const { data: own } = await supabase
      .from('event_attendees')
      .select('status')
      .eq('event_id', event.id)
      .eq('user_id', userId)
      .maybeSingle();
    user_attendance = own?.status ?? null;
  }

  return { ...event, attendee_counts, user_attendance };
}

/** PersonalityDetail.parts.tsx — public personality by slug, then by id.
 * Joins city.historical_names so the detail page can resolve period-correct
 * birthplaces (e.g. "Ost-Berlin, DDR") without a second round-trip. */
const PERSONALITY_DETAIL_SELECT =
  '*, birth_city:birth_city(id,name,name_de,name_en,historical_names,country:countries!country_id(code,name,flag_emoji))';

export async function fetchPublicPersonalityBySlugOrId<T = unknown>(
  slugOrId: string,
): Promise<T | null> {
  let { data, error } = await supabase
    .from('personalities')
    .select(PERSONALITY_DETAIL_SELECT)
    .eq('slug', slugOrId)
    .eq('visibility', 'public')
    .maybeSingle();
  if (!data && !error && UUID_RE.test(slugOrId)) {
    const fb = await supabase
      .from('personalities')
      .select(PERSONALITY_DETAIL_SELECT)
      .eq('id', slugOrId)
      .eq('visibility', 'public')
      .maybeSingle();
    data = fb.data;
    error = fb.error;
  }
  if (error) throw error;
  if (!data) return null;
  const { data: canonical, error: canonicalError } = await untypedFrom(
    'personality_public_profiles',
  )
    .select('resolved_image_url,canonical_tags,image_status,unresolved_tag_count')
    .eq('id', data.id)
    .maybeSingle();
  // The read model only enriches the row (resolved image, canonical tags). A
  // failure here must not take the whole page down: it used to throw, and the
  // page answers any error by redirecting to /personalities, so when anon lost
  // SELECT on a view this one reads, every signed-out visitor to every
  // personality page was bounced to the list. Fall back to the row instead.
  if (canonicalError) {
    console.error('personality_public_profiles read failed:', canonicalError);
  }
  const readModel = (canonicalError ? null : canonical) as {
    resolved_image_url?: string | null;
    canonical_tags?: string[] | null;
    image_status?: string | null;
    unresolved_tag_count?: number | null;
  } | null;
  return {
    ...data,
    image_url: readModel?.resolved_image_url ?? data.image_url,
    tags: readModel?.canonical_tags ?? [],
    image_status: readModel?.image_status ?? 'pending',
    unresolved_tag_count: readModel?.unresolved_tag_count ?? 0,
  } as unknown as T;
}

/** Admin data-sheet — personality by id WITHOUT the public visibility filter,
 * so editors can print draft/private/restricted records. Reuses the detail
 * select (joined birth_city + country) for a consistent shape. Staff-only in
 * practice: the route sits behind AdminRouteGuard and RLS still applies. */
export async function fetchAdminPersonalityById<T = unknown>(id: string): Promise<T | null> {
  const { data, error } = await supabase
    .from('personalities')
    .select(PERSONALITY_DETAIL_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as T | null;
}

/** VenueDetail.parts.tsx — venue by slug + uuid + website domain fallback,
 * plus reviews. Returns redirectTo when website-domain match succeeds. */
export async function fetchVenueWithReviews<TVenue, TReview>(
  slug: string,
  selectFields: string,
): Promise<{
  venue: TVenue | null;
  reviews: TReview[];
  redirectTo?: string;
  notFound?: boolean;
}> {
  // Merged-duplicate slug redirect (dedup Phase 1): a dropped venue's old slug
  // 301s to the canonical. Runs in parallel with the main lookup so it adds no
  // latency to normal loads. (`venue_slug_redirects` isn't in the generated
  // types yet — cast, per the project's convention for new tables/RPCs.)
  const [primary, redirect] = await Promise.all([
    supabase.from('venues').select(selectFields).eq('slug', slug).single(),
    untypedFrom('venue_slug_redirects').select('venue_id').eq('old_slug', slug).maybeSingle(),
  ]);
  const redirectVenueId = (redirect?.data as { venue_id?: string } | null)?.venue_id;
  if (redirectVenueId) {
    const { data: canon } = await supabase
      .from('venues')
      .select('slug, id')
      .eq('id', redirectVenueId)
      .maybeSingle();
    const c = canon as { slug?: string; id?: string } | null;
    if (c?.slug || c?.id)
      return { venue: null, reviews: [], redirectTo: `/venues/${c.slug || c.id}` };
  }
  let { data: venueData, error: venueError } = primary;
  if (venueError && /uuid|invalid|no rows/i.test(venueError.message || '')) {
    const fb = await supabase.from('venues').select(selectFields).eq('id', slug).single();
    venueData = fb.data;
    venueError = fb.error;
  }
  if (venueError && /\./.test(slug) && !/\s/.test(slug)) {
    const host = slug
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0];
    if (host) {
      const { data: byWebsite } = await supabase
        .from('venues')
        .select('slug, id')
        .or(`website.ilike.%${host}%,website.ilike.%www.${host}%`)
        .limit(1)
        .maybeSingle();
      const w = byWebsite as { slug?: string; id?: string } | null;
      if (w?.slug || w?.id) {
        return { venue: null, reviews: [], redirectTo: `/venues/${w.slug || w.id}` };
      }
    }
  }
  if (venueError) {
    if (
      /no rows|not found|0 rows/i.test(venueError.message || '') ||
      (venueError as { code?: string }).code === 'PGRST116'
    ) {
      return { venue: null, reviews: [], notFound: true };
    }
    throw venueError;
  }
  if (!venueData) return { venue: null, reviews: [], notFound: true };
  // Archived rows (e.g. soft-removed non-venue records) are not publicly viewable.
  if ((venueData as { review_status?: string }).review_status === 'archived') {
    return { venue: null, reviews: [], notFound: true };
  }
  if (isAdminOnlyClosedVenue(venueData as { closure_status?: string; closed_at?: string })) {
    return { venue: null, reviews: [], notFound: true };
  }
  const venue = venueData as TVenue & { id: string };
  const { data: reviewsData, error: reviewsError } = await supabase
    .from('venue_reviews')
    .select(`*, profiles:user_id (display_name, avatar_url)`)
    .eq('venue_id', venue.id)
    .order('created_at', { ascending: false });
  if (reviewsError) throw reviewsError;
  return { venue: venue as TVenue, reviews: (reviewsData ?? []) as TReview[] };
}

/** admin/EmailTemplates.tsx — list + upsert email templates. */
export async function fetchEmailTemplates() {
  const { data, error } = await supabase.from('email_templates').select('*').order('name');
  return { data: data ?? [], error };
}

export async function upsertEmailTemplate(
  template: Record<string, unknown>,
  editingId: string | null,
) {
  if (editingId) {
    const { data, error } = await supabase
      .from('email_templates')
      .update(template as never)
      .eq('id', editingId)
      .select('id')
      .single();
    return {
      error:
        error ??
        (!data ? new Error('No email template was updated. Refresh and try again.') : null),
    };
  }
  const { error } = await supabase.from('email_templates').insert([template] as never);
  return { error };
}

/**
 * One curated citation of the law a glossary tag is about.
 *
 * Only ever the ~15 rows a human researched and URL-verified — see
 * `supabase/migrations/20260906100000_tag_sources_legal_citations.sql`.
 */
export interface TagLegalSourceRow {
  id: string;
  source_type: string;
  source_url: string | null;
  official_title: string | null;
  jurisdiction: string | null;
  adopted_year: number | null;
  instrument_status: string | null;
  claim_summary: string | null;
  verified_at: string | null;
}

/** TagDetail.tsx — fetch tag by slug (name fallback) + category assignments. */
export async function fetchTagWithCategories(name: string) {
  // Tag URLs use the slug (the value stored in entity `tags[]` columns), e.g.
  // "bear-bar". Resolve by slug first, then fall back to a name match so older
  // name-based links keep working.
  const bySlug = await supabase
    .from('unified_tags')
    .select('*')
    .eq('slug', name.toLowerCase())
    .eq('status', 'active')
    .limit(1)
    .maybeSingle();
  let data = bySlug.data as Record<string, unknown> | null;
  if (!data) {
    const byName = await supabase
      .from('unified_tags')
      .select('*')
      .ilike('name', name)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();
    data = byName.data as Record<string, unknown> | null;
  }
  // Merged tag → its canonical. `merge_tag_concept` flips status to 'merged' and
  // records the absorbed slug in tag_slug_redirects; both filters above then miss,
  // which is how /tags/crystal-meth rendered "No such term" instead of
  // Methamphetamine. resolve_tag_slug() is the resolver that already encodes the
  // right precedence — direct active hit first, redirect only as a fallback, and
  // the target joined on status='active' so a redirect into a since-deprecated
  // tag correctly resolves to nothing. It has existed (and been anon-granted)
  // since 2026-08-02 with no caller at all; this is that caller.
  //
  // Only reached on a miss, so the happy path still costs exactly one query.
  // A single hop is sufficient: merge_tag_concept walks the canonical to its
  // terminal before writing, and the only two multi-hop chains left on prod both
  // end at a deprecated tag, which must resolve to nothing anyway.
  if (!data) {
    const { data: resolved } = await supabase
      .rpc('resolve_tag_slug', { p_slug: name.toLowerCase() })
      .maybeSingle();
    const canonicalSlug = (resolved as { slug?: string } | null)?.slug;
    if (canonicalSlug && canonicalSlug !== name.toLowerCase()) {
      const byRedirect = await supabase
        .from('unified_tags')
        .select('*')
        .eq('slug', canonicalSlug)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
      data = byRedirect.data as Record<string, unknown> | null;
    }
  }
  if (!data) return null;

  const tag = data as { id: string };
  const { data: catAssignments } = await supabase
    .from('tag_category_assignments')
    .select('tag_id, category_id, is_primary, tag_categories(id, name, slug, level, parent_id)')
    .eq('tag_id', tag.id);

  type Cat = {
    id: string;
    name: string;
    slug: string;
    level: number;
    parent_id: string | null;
    parent_name: string | null;
    parent_slug: string | null;
    is_primary: boolean;
  };
  const cats: Cat[] = (catAssignments ?? [])
    .map((a) => {
      const c = (a as { tag_categories?: Cat | null }).tag_categories;
      return c
        ? {
            id: c.id,
            name: c.name,
            slug: c.slug,
            level: c.level,
            parent_id: c.parent_id,
            parent_name: null,
            parent_slug: null,
            is_primary: (a as { is_primary?: boolean }).is_primary ?? false,
          }
        : null;
    })
    .filter((c): c is Cat => c !== null);

  if (cats.length > 0) {
    const parentIds = cats.filter((c) => c.parent_id).map((c) => c.parent_id as string);
    if (parentIds.length > 0) {
      // `slug` as well as `name`: the tag page's breadcrumb links its parent to
      // /tags/c/<slug>, and deriving that slug from the display name would
      // guess wrong on every "&" in the taxonomy.
      const { data: parents } = await supabase
        .from('tag_categories')
        .select('id, name, slug')
        .in('id', parentIds);
      const pm = new Map(
        ((parents ?? []) as Array<{ id: string; name: string; slug: string }>).map((p) => [
          p.id,
          p,
        ]),
      );
      cats.forEach((c) => {
        if (!c.parent_id) return;
        const parent = pm.get(c.parent_id);
        c.parent_name = parent?.name ?? null;
        c.parent_slug = parent?.slug ?? null;
      });
    }
  }
  // Curated legal citations for law-related tags. `.eq('is_public', true)` is NOT
  // redundant with RLS: a staff viewer also matches "admin select tag_sources" and
  // would otherwise pull all ~8,700 wikipedia/wikidata backfill rows onto the
  // public glossary page.
  const { data: legalSources } = await supabase
    .from('tag_sources')
    .select(
      'id, source_type, source_url, official_title, jurisdiction, adopted_year, instrument_status, claim_summary, verified_at',
    )
    .eq('tag_id', tag.id)
    .eq('is_public', true)
    .order('adopted_year', { ascending: true, nullsFirst: false });

  return {
    ...data,
    categories: cats,
    legal_sources: (legalSources ?? []) as unknown as TagLegalSourceRow[],
  };
}

/** AdminSubmissions.tsx — promote a submission to its target table. */
export async function insertEntityFromSubmission(
  table: string,
  payload: Record<string, unknown>,
): Promise<{ data: { id: string } | null; error: Error | null }> {
  const { data, error } = await untypedFrom(table)
    .insert(payload as never)
    .select('id')
    .single();
  return {
    data: (data as { id: string } | null) ?? null,
    error: error as Error | null,
  };
}

/** AdminSubmissions.tsx — update a submission row (approve/reject side effects). */
export async function updateCommunitySubmission(
  id: string,
  update: Record<string, unknown>,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('community_submissions' as const)
    .update(update as never)
    .eq('id', id);
  return { error: error as Error | null };
}

/** AdminSubmissions.tsx — append audit rows. */
export async function insertCommunitySubmissionAudit(
  rows: Array<Record<string, unknown>>,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('community_submissions_audit').insert(rows as never);
  return { error: error as Error | null };
}

/** NewsDetail.tsx — categories list. */
export async function fetchNewsCategories<T = unknown>(): Promise<T[]> {
  const { data } = await supabase
    .from('news_categories')
    .select('slug, name, color')
    .eq('is_active', true);
  return (data ?? []) as T[];
}

/** NewsDetail.tsx — article by slug then by id, scoped to non-rejected. */
export async function fetchNewsArticleBySlugOrId<T = unknown>(slug: string): Promise<T | null> {
  let { data, error } = await supabase
    .from('news_articles')
    .select('*')
    .eq('slug', slug)
    .is('duplicate_of_id', null)
    .not('content', 'is', null)
    .neq('content', '')
    .or(
      'quality_status.eq.passed,and(quality_status.is.null,or(quality_score.is.null,quality_score.gte.50))',
    )
    .maybeSingle();
  if (!data && !error && UUID_RE.test(slug)) {
    const fb = await supabase
      .from('news_articles')
      .select('*')
      .eq('id', slug)
      .is('duplicate_of_id', null)
      .not('content', 'is', null)
      .neq('content', '')
      .or(
        'quality_status.eq.passed,and(quality_status.is.null,or(quality_score.is.null,quality_score.gte.50))',
      )
      .maybeSingle();
    data = fb.data;
    error = fb.error;
  }
  if (error) return null;
  return (data ?? null) as T | null;
}

/** NewsDetail.tsx — source name + url by id. */
export async function fetchNewsSourceById(
  id: string,
): Promise<{ name?: string; url?: string; website_url?: string | null } | null> {
  const { data } = await supabase
    .from('news_sources')
    .select('name, url, website_url')
    .eq('id', id)
    .maybeSingle();
  return (data as { name?: string; url?: string; website_url?: string | null } | null) ?? null;
}

/** NewsDetail.tsx — tags assigned to a news entity. */
export async function fetchNewsTagsForEntity(entityId: string): Promise<string[]> {
  const { data } = await supabase
    .from('unified_tag_assignments')
    .select('unified_tags!inner(name)')
    .eq('entity_type', 'news')
    .eq('entity_id', entityId);
  return (
    (data as Array<{ unified_tags: { name: string } }> | null)?.map((t) => t.unified_tags.name) ??
    []
  );
}

/** NewsDetail.tsx — related articles in same canonical category, falling back to legacy. */
export async function fetchRelatedNewsArticles<T = unknown>(
  category: string,
  excludeId: string,
): Promise<T[]> {
  const { data } = await supabase
    .from('news_articles')
    .select('id, slug, title, excerpt, image_url, published_at, category, category_canonical')
    .or(`category_canonical.eq.${category},category.eq.${category}`)
    .neq('id', excludeId)
    .is('duplicate_of_id', null)
    .not('published_at', 'is', null)
    .not('content', 'is', null)
    .neq('content', '')
    .or(
      'quality_status.eq.passed,and(quality_status.is.null,or(quality_score.is.null,quality_score.gte.50))',
    )
    .order('published_at', { ascending: false })
    .limit(4);
  return (data ?? []) as T[];
}

export interface ListingTag {
  name: string;
  /** unified_tags.slug — canonical; attribute kind derives from its prefix
   *  (mat-/occ-/vibe-/size-/color-/genre-/fit-), never from `category`,
   *  which is glossary-derived since the tag-category consolidation. */
  slug: string;
  /** unified_tags.category — glossary category text (NOT the attribute kind). */
  category: string | null;
}

export type ListingVariantRow =
  import('@/integrations/supabase/types').Database['public']['Tables']['marketplace_listing_variants']['Row'];

/** MarketplaceItemDetail.tsx — slug→uuid fallback + reviews + favorite state + tags + variants. */
export async function fetchMarketplaceListingBundle<TListing, TReview>(
  slug: string,
  userId: string | undefined,
): Promise<{
  listing: TListing;
  reviews: TReview[];
  isFavorited: boolean;
  tags: ListingTag[];
  variants: ListingVariantRow[];
} | null> {
  // `status='inactive'` archives a listing (the link-rot sweeper and the merge
  // path both write it; 8,198 rows carry it). RLS was supposed to be the gate
  // but could never work — its `venue_id IS NULL` disjunct made the status test
  // a no-op — so this fetcher published every archived listing. RLS is repaired
  // in _archived_rows_leave_search.sql; this is the client half, and the two
  // must agree on how NULL is read (both treat it as active — it is nullable).
  const LISTING_VISIBLE = 'status.is.null,status.eq.active';
  let { data: listing, error } = await supabase
    .from('marketplace_listings')
    .select('*')
    .eq('slug', slug)
    .or(LISTING_VISIBLE)
    .single();
  if (error && /uuid|invalid|no rows/i.test(error.message || '')) {
    const fb = await supabase
      .from('marketplace_listings')
      .select('*')
      .eq('id', slug)
      .or(LISTING_VISIBLE)
      .single();
    listing = fb.data;
    error = fb.error;
  }
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null;
    throw error;
  }
  if (!listing) return null;
  const typed = listing as TListing & { id: string };
  const { data: reviews, error: reviewsError } = await supabase
    .from('marketplace_reviews')
    .select(`*, profiles:user_id (display_name, avatar_url)`)
    .eq('listing_id', typed.id)
    .order('created_at', { ascending: false });
  if (reviewsError) throw reviewsError;
  let isFavorited = false;
  if (userId) {
    const { data: fav } = await supabase
      .from('marketplace_favorites')
      .select('id')
      .eq('listing_id', typed.id)
      .eq('user_id', userId)
      .maybeSingle();
    isFavorited = !!fav;
  }
  const { data: tagRows } = await supabase
    .from('unified_tag_assignments')
    .select('unified_tags!inner(name, slug, category, status)')
    .eq('entity_type', 'marketplace_listing')
    .eq('entity_id', typed.id);
  const tags: ListingTag[] = (
    (tagRows as Array<{
      unified_tags: { name: string; slug: string; category: string | null; status: string | null };
    }> | null) ?? []
  )
    .filter((t) => t.unified_tags?.status === 'active')
    .map((t) => ({
      name: t.unified_tags.name,
      slug: t.unified_tags.slug,
      category: t.unified_tags.category,
    }));
  const { data: variantRows } = await supabase
    .from('marketplace_listing_variants')
    .select('*')
    .eq('listing_id', typed.id)
    .order('position', { ascending: true, nullsFirst: false });
  return {
    listing: typed,
    reviews: (reviews ?? []) as TReview[],
    isFavorited,
    tags,
    variants: (variantRows ?? []) as ListingVariantRow[],
  };
}

/** MarketplaceItemDetail.tsx — toggle marketplace favorite. */
export async function toggleMarketplaceFavorite(
  listingId: string,
  userId: string,
  isFavorited: boolean,
) {
  if (isFavorited) {
    const { error } = await supabase
      .from('marketplace_favorites')
      .delete()
      .eq('listing_id', listingId)
      .eq('user_id', userId);
    return { error };
  }
  const { error } = await supabase
    .from('marketplace_favorites')
    .insert({ listing_id: listingId, user_id: userId } as never);
  return { error };
}

/**
 * FeedbackBoard.tsx — list publishable feedback for the public board.
 *
 * Reads `feedback_board_v`, NOT `community_submissions`. Two reasons, and the
 * second is why a column allowlist could not do this job:
 *
 *  1. `anon` has no SELECT on the base table (`anon=a/postgres`, INSERT only),
 *     so this used to 42501 for every anonymous visitor and the board rendered
 *     five empty columns. The view carries its own SELECT grant.
 *  2. The payload lives in ONE `data` jsonb column that mixes publishable fields
 *     (title/description/category) with `contact_email`, the captured `context`
 *     (url, user agent, viewport, console errors, network failures) and the
 *     staff-only `handoffs` / `replies` / `review_notes`. A column grant cannot
 *     split a jsonb, so the view rebuilds `data` from a three-key ALLOWLIST.
 *
 * `content_type` / `is_spam` / `duplicate_of` are no longer filtered here: they
 * are in the view's own WHERE, which is load-bearing because the view bypasses
 * RLS. Do not re-add them here and do not remove them there.
 *
 * `vote_count` is aggregated by the view so anon gets real counts without being
 * granted SELECT on `feedback_votes`, which carries `user_id` (who voted for
 * what). Migration 99991791735864_feedback_board_projection.sql.
 */
export async function fetchFeedbackBoardItems<T = unknown>(): Promise<T[]> {
  // Through get_feedback_board(), not the view: the view is SECURITY DEFINER,
  // and the definer-view gate forbids API roles from selecting it, which left
  // the board 42501 for every visitor. The function returns the same allowlist
  // projection (migration 99991795796256). Not in the generated types yet.
  const { data, error } = await (
    supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: Error | null }>
  )('get_feedback_board');
  if (error) throw error;
  return (data ?? []) as T[];
}

/** FeedbackBoard.tsx — toggle a feedback vote. */
export async function toggleFeedbackVote(submissionId: string, userId: string, hasVoted: boolean) {
  // supabase-js resolves with { error } instead of throwing, so check it: the
  // board's failure toast can only fire if this rejects.
  const { error } = hasVoted
    ? await supabase
        .from('feedback_votes' as const)
        .delete()
        .eq('submission_id', submissionId)
        .eq('user_id', userId)
    : await supabase
        .from('feedback_votes' as const)
        .insert({ submission_id: submissionId, user_id: userId } as never);
  if (error) throw error;
}

/** NotificationList — fetch likes + comments on a user's posts. */
export async function fetchUserPostInteractions<TLike, TComment>(
  userId: string,
): Promise<{ likes: TLike[]; comments: TComment[] }> {
  const { data: posts } = await supabase
    .from('community_posts')
    .select('id')
    .eq('user_id', userId)
    .limit(200);
  const postIds = (posts ?? []).map((p) => p.id);
  if (postIds.length === 0) return { likes: [] as TLike[], comments: [] as TComment[] };

  const { data: likesData } = await supabase
    .from('post_likes')
    .select('id, post_id, user_id, created_at')
    .in('post_id', postIds)
    .order('created_at', { ascending: false })
    .limit(20);

  let likes: TLike[] = [];
  if (likesData?.length) {
    const likerIds = [...new Set(likesData.map((l) => l.user_id))];
    const { data: profiles } = await supabase
      .from('profiles')
      .select('user_id, display_name, avatar_url')
      .in('user_id', likerIds);
    likes = likesData.map((l) => {
      const p = (profiles ?? []).find((x) => x.user_id === l.user_id);
      return {
        id: l.id,
        post_id: l.post_id,
        user_id: l.user_id,
        created_at: l.created_at,
        user_display_name: p?.display_name || 'Someone',
        user_avatar_url: p?.avatar_url || null,
      } as unknown as TLike;
    });
  }

  const { data: commentsData } = await supabase
    .from('post_comments')
    .select(
      `id, post_id, user_id, content, created_at, profiles ( display_name, avatar_url, user_id )`,
    )
    .in('post_id', postIds)
    .order('created_at', { ascending: false })
    .limit(20);
  const comments: TComment[] = (commentsData ?? []).map(
    (c: Record<string, unknown> & { profiles?: { display_name?: string; avatar_url?: string } }) =>
      ({
        id: c.id,
        post_id: c.post_id,
        user_id: c.user_id,
        content: c.content,
        created_at: c.created_at,
        user_display_name: c.profiles?.display_name || 'Someone',
        user_avatar_url: c.profiles?.avatar_url || null,
      }) as unknown as TComment,
  );

  return { likes, comments };
}

/** AdminFeedback controller — bulk update by id list. */
export async function updateCommunitySubmissionsByIds(
  ids: string[],
  update: Record<string, unknown>,
): Promise<{ error: Error | null }> {
  if (ids.length === 0) return { error: null };
  const { error } = await supabase
    .from('community_submissions')
    .update(update as never)
    .in('id', ids);
  return { error: error as Error | null };
}

/** AdminFeedback controller — list community submissions filtered by content_type. */
export async function listCommunitySubmissionsByType<T = unknown>(
  contentType: string,
  columns: string,
  orderCol = 'submitted_at',
): Promise<T[]> {
  const { data, error } = await supabase
    .from('community_submissions')
    .select(columns as never)
    .eq('content_type', contentType)
    .order(orderCol, { ascending: false });
  if (error) throw error;
  return (data ?? []) as T[];
}

/** Generic CRUD helpers — last-resort wrappers when a more specific hook is overkill. */
export async function listFrom<T = unknown>(
  table: string,
  select = '*',
  order?: { col: string; ascending?: boolean },
  limit?: number,
): Promise<T[]> {
  let q = untypedFrom(table).select(select as never);
  if (order)
    q = (q as unknown as { order: (c: string, opts: { ascending?: boolean }) => typeof q }).order(
      order.col,
      { ascending: order.ascending ?? true },
    );
  if (limit) q = (q as unknown as { limit: (n: number) => typeof q }).limit(limit);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

/** Count rows in a table — used by data-viz dashboards. */
export async function countRows(
  table: string,
  filter?: { col: string; op?: 'eq' | 'neq' | 'gte' | 'lte'; val: unknown },
): Promise<number> {
  let q = untypedFrom(table).select('*', { count: 'exact', head: true });
  if (filter) {
    const op = filter.op ?? 'eq';
    q = (q as unknown as Record<string, (c: string, v: unknown) => typeof q>)[op](
      filter.col,
      filter.val,
    );
  }
  const { count, error } = await q;
  return error ? 0 : (count ?? 0);
}

/** listFrom with one or more `eq` filters. */
export async function listFromWhere<T = unknown>(
  table: string,
  select: string,
  filters: Array<{
    col: string;
    val: unknown;
    /** `is` is the only way to express IS NULL — needed to hide merged rows. */
    op?: 'eq' | 'neq' | 'in' | 'gte' | 'lte' | 'ilike' | 'is';
  }>,
  opts?: { order?: { col: string; ascending?: boolean }; limit?: number },
): Promise<T[]> {
  let q = untypedFrom(table).select(select as never);
  for (const f of filters) {
    const op = f.op ?? 'eq';
    q = (q as unknown as Record<string, (c: string, v: unknown) => typeof q>)[op](f.col, f.val);
  }
  if (opts?.order) {
    q = (q as unknown as { order: (c: string, opts: { ascending?: boolean }) => typeof q }).order(
      opts.order.col,
      { ascending: opts.order.ascending ?? true },
    );
  }
  if (opts?.limit) {
    q = (q as unknown as { limit: (n: number) => typeof q }).limit(opts.limit);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

/** Update many rows by id list — generic for any table. */
export async function updateRowsByIds(
  table: string,
  ids: string[],
  update: Record<string, unknown>,
): Promise<{ error: Error | null }> {
  if (ids.length === 0) return { error: null };
  const { error } = await untypedFrom(table)
    .update(update as never)
    .in('id', ids);
  if (!error) void logCmsAudit(table, ids, 'bulk_update');
  return { error: error as Error | null };
}

/** Like listFrom but with an `.in(col, values)` filter. */
export async function listFromIn<T = unknown>(
  table: string,
  select: string,
  col: string,
  values: unknown[],
): Promise<T[]> {
  if (values.length === 0) return [];
  const { data } = await untypedFrom(table)
    .select(select as never)
    .in(col as never, values as never);
  return (data ?? []) as T[];
}

export async function insertInto<TPayload extends Record<string, unknown>>(
  table: string,
  payload: TPayload,
): Promise<{ data: unknown; error: unknown }> {
  const { data, error } = await untypedFrom(table)
    .insert([payload as never])
    .select()
    .maybeSingle();
  return { data, error };
}

export async function updateRow(
  table: string,
  id: string,
  update: Record<string, unknown>,
): Promise<{ error: unknown }> {
  const { error } = await untypedFrom(table)
    .update(update as never)
    .eq('id', id);
  return { error };
}

export async function deleteRow(table: string, id: string): Promise<{ error: unknown }> {
  const { error } = await untypedFrom(table).delete().eq('id', id);
  return { error };
}

/** AdminQueerVillages.tsx — list cities + countries. */
export async function fetchAllCitiesAndCountries() {
  const [citiesRes, countriesRes] = await Promise.all([
    // Merged-away cities are redirect tombstones, never a village's parent.
    supabase.from('cities').select('id, name, slug').is('duplicate_of_id', null),
    supabase.from('countries').select('id, name'),
  ]);
  return {
    cities: (citiesRes.data ?? []) as Array<{ id: string; name: string; slug?: string }>,
    countries: (countriesRes.data ?? []) as Array<{ id: string; name: string }>,
  };
}

/** AdminCountries.tsx — delete a country row. */
export async function deleteCountry(id: string) {
  const { error } = await supabase.from('countries').delete().eq('id', id);
  return { error };
}

/** AdminCountries.tsx — update a country row. */
export async function updateCountry(id: string, update: Record<string, unknown>) {
  const { error } = await supabase
    .from('countries')
    .update(update as never)
    .eq('id', id);
  return { error };
}

/**
 * Friends.tsx — fetch profiles by user_id list. `location` is null unless the member
 * shares it with the viewer (member_locations).
 */
export async function fetchProfilesByUserIds<T = unknown>(userIds: string[]): Promise<T[]> {
  if (userIds.length === 0) return [];
  const [{ data }, locationById] = await Promise.all([
    supabase.from('profiles').select('user_id, display_name, avatar_url').in('user_id', userIds),
    fetchMemberLocations(userIds),
  ]);
  return (data ?? []).map((p) => ({
    ...p,
    location: locationById.get(p.user_id) ?? null,
  })) as T[];
}

/** News.tsx — bulk lookup helper for cities/countries by id list. */
export async function fetchNamesByIds(
  table: 'cities' | 'countries',
  ids: string[],
): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const { data } = await supabase.from(table).select('id, name').in('id', ids);
  const map: Record<string, string> = {};
  (data ?? []).forEach((c: { id: string; name: string }) => {
    map[c.id] = c.name;
  });
  return map;
}

/** AdminPersonalities.tsx — read internal note for a personality. */
export async function fetchPersonalityInternalNote(personalityId: string): Promise<string | null> {
  const { data } = await untypedFrom('personality_internal_notes')
    .select('notes')
    .eq('personality_id' as never, personalityId as never)
    .maybeSingle();
  return ((data as { notes?: string } | null)?.notes as string | undefined) ?? null;
}

/** AdminPersonalities.tsx — upsert internal note. */
export async function upsertPersonalityInternalNote(payload: {
  personality_id: string;
  notes: string;
  updated_by?: string | null;
}) {
  const { error } = await untypedFrom('personality_internal_notes').upsert(payload as never, {
    onConflict: 'personality_id',
  });
  return { error };
}

/** Favorites.tsx — fetch all favorite types for a user in parallel. */
export async function fetchAllUserFavorites(userId: string) {
  // Collect saved ids per type. Prefer the unified `saved_items` view (one
  // round-trip across all favorite tables); fall back to per-table reads if the
  // view isn't reachable yet — e.g. the brief window between a frontend deploy
  // and its companion migration applying. Writes still go per-table.
  let venueIds: string[] = [];
  let eventIds: string[] = [];
  let listingIds: string[] = [];
  let articleIds: string[] = [];

  const savedView = await supabase
    .from('saved_items' as 'venues')
    .select('entity_type, entity_id')
    .eq('user_id', userId);

  if (!savedView.error && savedView.data) {
    for (const row of savedView.data as unknown as Array<{
      entity_type: string;
      entity_id: string;
    }>) {
      if (row.entity_type === 'venue') venueIds.push(row.entity_id);
      else if (row.entity_type === 'event') eventIds.push(row.entity_id);
      else if (row.entity_type === 'marketplace') listingIds.push(row.entity_id);
      else if (row.entity_type === 'news') articleIds.push(row.entity_id);
    }
  } else {
    const [venueFavs, eventFavs, marketplaceFavs, newsFavs] = await Promise.all([
      supabase.from('venue_favorites').select('venue_id').eq('user_id', userId),
      supabase.from('event_favorites').select('event_id').eq('user_id', userId),
      supabase.from('marketplace_favorites').select('listing_id').eq('user_id', userId),
      supabase.from('news_favorites').select('article_id').eq('user_id', userId),
    ]);
    venueIds = venueFavs.data?.map((f) => f.venue_id) ?? [];
    eventIds = eventFavs.data?.map((f) => f.event_id) ?? [];
    listingIds = marketplaceFavs.data?.map((f) => f.listing_id) ?? [];
    articleIds = newsFavs.data?.map((f) => f.article_id) ?? [];
  }

  const [venueData, eventData, marketplaceData, newsData] = await Promise.all([
    venueIds.length
      ? supabase
          .from('venues')
          // `latitude, longitude` are what make a saved collection MAPPABLE.
          // MapShell's `savedOnly` filter is a narrowing of pins already
          // fetched by viewport, so it structurally cannot show a saved venue
          // outside the current bbox — and this fetcher selected id columns
          // only, so there were no coordinates to map either way.
          .select(
            'id, slug, name, description, image_url, location, rating, category, latitude, longitude',
          )
          .in('id', venueIds)
      : Promise.resolve({ data: [] as unknown[] }),
    eventIds.length
      ? supabase
          .from('events')
          .select(
            // The venue embed is the EVENT TRAP, same as in guidePickAdapters:
            // an event's coordinates live on the row OR on its joined venue,
            // which is why `useViewportPoints` has no server-side bbox filter.
            // Without the fallback, a saved event anchored to a venue has no
            // location at all.
            'id, slug, title, description, images, city, state, country, start_date, price_min, event_type, latitude, longitude, venues(latitude, longitude)',
          )
          .in('id', eventIds)
      : Promise.resolve({ data: [] as unknown[] }),
    listingIds.length
      ? supabase
          .from('marketplace_listings')
          .select('id, slug, title, description, images, location, price, category, business_name')
          .in('id', listingIds)
      : Promise.resolve({ data: [] as unknown[] }),
    articleIds.length
      ? supabase
          .from('news_articles')
          .select('id, slug, title, excerpt, image_url, category, published_at, views_count')
          .in('id', articleIds)
      : Promise.resolve({ data: [] as unknown[] }),
  ]);

  return {
    venues: (venueData.data ?? []) as Array<Record<string, unknown>>,
    events: (eventData.data ?? []) as Array<Record<string, unknown>>,
    marketplace: (marketplaceData.data ?? []) as Array<Record<string, unknown>>,
    news: (newsData.data ?? []) as Array<Record<string, unknown>>,
  };
}

/** Insert a row, optionally returning the inserted id. */
export async function insertReturningId(
  table: string,
  payload: Record<string, unknown>,
): Promise<{ id: string | null; error: { message: string } | null }> {
  const { data, error } = await untypedFrom(table)
    .insert(payload as never)
    .select('id')
    .single();
  return {
    id: ((data as { id?: string } | null) ?? null)?.id ?? null,
    error: error ? { message: error.message } : null,
  };
}

/** Search unified_tags by name (ilike) — admin search-intelligence. */
export async function searchUnifiedTagsByName<T = unknown>(q: string): Promise<T[]> {
  const { data } = await supabase
    .from('unified_tags')
    .select('id, name, slug')
    .ilike('name', `%${q}%`)
    .eq('status', 'active')
    .is('merged_into_id', null)
    .limit(15);
  return (data ?? []) as T[];
}

/** Update rows matching one eq filter (not necessarily id). */
export async function updateRowsBy(
  table: string,
  match: { col: string; val: unknown },
  update: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const { error } = await untypedFrom(table)
    .update(update as never)
    .eq(match.col, match.val);
  return { error: error ? { message: error.message } : null };
}

/** List rows where a column is not null. */
export async function listWhereNotNull<T = unknown>(
  table: string,
  select: string,
  notNullCol: string,
  orderCol?: string,
): Promise<T[]> {
  let q = untypedFrom(table)
    .select(select as never)
    .not(notNullCol, 'is', null);
  if (orderCol) {
    q = (q as unknown as { order: (c: string) => typeof q }).order(orderCol);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

/** Delete many rows by id list — generic for any table. */
export async function deleteRowsByIds(
  table: string,
  ids: string[],
): Promise<{ error: { message: string } | null }> {
  if (ids.length === 0) return { error: null };
  const { error } = await untypedFrom(table).delete().in('id', ids);
  if (!error) void logCmsAudit(table, ids, 'bulk_delete');
  return { error: error ? { message: error.message } : null };
}

/** Insert multiple rows. */
export async function insertRows(
  table: string,
  rows: Array<Record<string, unknown>>,
): Promise<{ error: { message: string } | null }> {
  if (rows.length === 0) return { error: null };
  const { error } = await untypedFrom(table).insert(rows as never);
  return { error: error ? { message: error.message } : null };
}

/** Insert without expecting a return. */
export async function insertRow(
  table: string,
  payload: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const { error } = await untypedFrom(table).insert(payload as never);
  return { error: error ? { message: error.message } : null };
}

/** Count rows matching multiple eq filters. */
export async function countRowsWhere(
  table: string,
  filters: Array<{ col: string; val: unknown }>,
): Promise<number> {
  let q = untypedFrom(table).select('id', { count: 'exact', head: true });
  for (const f of filters) {
    q = (q as unknown as { eq: (c: string, v: unknown) => typeof q }).eq(f.col, f.val);
  }
  const { count, error } = await q;
  return error ? 0 : (count ?? 0);
}

/** Fetch one row by id. */
export async function fetchById<T = unknown>(
  table: string,
  id: string,
  select = '*',
): Promise<T | null> {
  const { data } = await untypedFrom(table)
    .select(select as never)
    .eq('id', id)
    .single();
  return (data as T | null) ?? null;
}

/** AudioManager + VideoManager — list rows with one nested join, ordered desc. */
export async function listWithJoinDesc<T = unknown>(
  table: string,
  selectClause: string,
  orderCol = 'created_at',
): Promise<T[]> {
  const { data, error } = await untypedFrom(table)
    .select(selectClause as never)
    .order(orderCol, { ascending: false });
  if (error) throw error;
  return (data ?? []) as T[];
}

/** AdminReview.tsx — count rows matching a single filter (or all). */
export function useReviewCount(table: string, filterCol?: string, filterVal?: string) {
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setLoading(true);
    (async () => {
      type CountResult = { count: number | null; error: unknown };
      const base = untypedFrom(table).select('id', { count: 'exact', head: true });
      const filtered =
        filterCol && filterVal !== undefined
          ? (base as unknown as { eq: (c: string, v: unknown) => Promise<CountResult> }).eq(
              filterCol,
              filterVal,
            )
          : (base as unknown as Promise<CountResult>);
      const { count: c, error } = await filtered;
      if (!cancelled) {
        setCount(error ? 0 : (c ?? 0));
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [table, filterCol, filterVal]);
  return { count, loading };
}

/** NewsSourcesManager — abortable, retrying, cache-backed list of news sources.
 * Replaces the component's manual useState/useEffect fetch (no retry, no abort,
 * setState-after-unmount). Mutations call `refetch()` to refresh. */
export function useNewsSources() {
  return useAbortableQuery<Tables<'news_sources'>[]>(
    ['news-sources', 'manager'],
    async (signal) => {
      const { data, error } = await supabase
        .from('news_sources')
        .select('*')
        .order('created_at', { ascending: false })
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as Tables<'news_sources'>[];
    },
    { staleTime: STALE },
  );
}
