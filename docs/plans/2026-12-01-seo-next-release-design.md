# Public crawl discovery follow-up

User authorized implementation, testing and live deployment across travel, news, people and marketplace. Search Console data and analysis remain in the separate private reporting repository; this document contains only public site findings.

Live raw-HTML audit found travel had no destination links, marketplace departments fell back to homepage metadata with no product crawl links, news crawler bodies lacked visible publication dates, and people discovery used a broader table than detail pages.

Prioritize these confirmed template defects over keyword copy experiments or broad indexability relaxation. Preserve publication, identity, safety and adult-content restrictions.

- Travel: link published destinations and neighborhoods from trip-planning hub.
- Marketplace: share eight signed-out department metadata entries between app and edge; list departments and matching eligible products in crawler HTML and advertise department URLs in static sitemap. Suppress unknown and opt-in category URLs.
- News: expose the same bounded and cleaned excerpt already shown to readers, visible source date, original source link, and source language in structured data.
- People: use public-profile view for hub and sitemap so rejected/archived identities cannot be advertised; link only resolved topics present in public glossary vocabulary.
- Privacy: retire public report exporter and remove its schedule and write permission. Private reporting continues separately.

Verify route contracts, publication gates, excerpt bounds, type checks and build locally; require CI, then confirm deployed revision, raw HTML crawl paths and JavaScript metadata on production. No traffic lift is inferred before subsequent private reports.
