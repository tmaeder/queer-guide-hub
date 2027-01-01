import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Resolve a (possibly renamed) venue slug to its current slug via
 * `venue_slug_redirects`. Used by the 404 page as a client-side fallback —
 * the edge middleware handles the SEO-correct 301 for direct/bot hits.
 * Returns the destination path, or null when there's no redirect.
 *
 * Deliberately uses a plain effect (not react-query) so the 404 page renders
 * even outside a QueryClientProvider (early-boot / isolated tests). State is
 * only set from the async callback — the return is derived so we never call
 * setState synchronously in the effect body, and a stale result for a previous
 * slug is ignored.
 */
export function useVenueSlugRedirect(oldSlug: string | null): string | null {
  const [resolved, setResolved] = useState<{ key: string; path: string } | null>(null);

  useEffect(() => {
    if (!oldSlug) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: redirect } = await supabase
          .from('venue_slug_redirects')
          .select('venue_id')
          .eq('old_slug', oldSlug)
          .maybeSingle();
        if (cancelled) return;
        if (redirect?.venue_id) {
          const { data: venue } = await supabase
            .from('venues')
            .select('slug')
            .eq('id', redirect.venue_id)
            .maybeSingle();
          if (!cancelled && venue?.slug) {
            setResolved({ key: oldSlug, path: `/venues/${encodeURIComponent(venue.slug)}` });
            return;
          }
        }

        const { data: reclassified } = await supabase
          .from('venue_reclassification_redirects')
          .select('target_kind, target_slug')
          .eq('old_slug', oldSlug)
          .maybeSingle();
        const kind = reclassified?.target_kind;
        if (!cancelled && reclassified?.target_slug && kind === 'place') {
          // A memorial moved from venues to the landmark type (99991798799706).
          setResolved({
            key: oldSlug,
            path: `/place/${encodeURIComponent(reclassified.target_slug)}`,
          });
        } else if (
          !cancelled &&
          reclassified?.target_slug &&
          (kind === 'organizations' || kind === 'festivals')
        ) {
          setResolved({
            key: oldSlug,
            path: `/${kind}/${encodeURIComponent(reclassified.target_slug)}`,
          });
        }
      } catch {
        /* best-effort — no redirect on failure */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [oldSlug]);

  // Derived: only surface a result that matches the current slug.
  return oldSlug && resolved?.key === oldSlug ? resolved.path : null;
}
