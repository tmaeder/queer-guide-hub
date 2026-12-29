/**
 * Service-role crawler discovery must never advertise an archived or
 * admin-only closed venue. Keep in sync with venueClosureLabel.ts (shared
 * SPA/edge detail contract): temporary and presumed closures still have
 * a public detail page, while confirmed terminal and legacy past closures
 * do not. Apply predicates before pagination/ranking, not to a truncated set.
 */
export function publicVenueDiscoveryFilter(now = new Date()): string {
  return (
    'slug=not.is.null&seo_indexable=eq.true&safety_gated=eq.false&duplicate_of_id=is.null' +
    '&review_status=neq.archived' +
    '&or=(closure_status.in.(temporarily_closed,presumed_closed),' +
    'and(or(closure_status.is.null,closure_status.in.(open,unknown)),' +
    `or(closed_at.is.null,closed_at.gt.${now.toISOString()})))`
  );
}

/** Public venue catalogue (SPA useVenues) omits stamped closed_at rows,
 * including temporary/presumed closures. This is a list rule, not a removal
 * of their public detail pages or sitemap URLs. */
export function publicVenueListDiscoveryFilter(now = new Date()): string {
  return publicVenueDiscoveryFilter(now) + '&closed_at=is.null';
}
