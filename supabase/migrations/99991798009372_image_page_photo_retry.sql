-- Retry website photo misses with the page-photo source (2026-12-23).
--
-- venue-imagery and org-imagery now read a site's own photos (JSON-LD business
-- image, largest <img> tags) after its og:image. A "no_hits" attempt was
-- recorded when the site had no og:image, which the 90-day attempt memory
-- would hold until March. Clearing only those lets the next runs try the new
-- source; every other refusal (people, logo, off-site, unnamed page, size)
-- was a verdict on an image and stays.

delete from public.venue_imagery_attempts where tier = 'website' and why = 'no_hits';
delete from public.org_imagery_attempts where why = 'no_hits';
