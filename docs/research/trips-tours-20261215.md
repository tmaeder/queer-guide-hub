# Trips & Tours import, 15 December 2026

822 source records from 21 supplied sources: 470 dated departures and 352
on-request itineraries, day tours, announcements and reference guides.

- Out Adventures: 98
- Queer Connect Travel: 6
- Pink Alpine: 8
- EveryQueer: 7
- Nomadic Boys: 1
- MyGayTour: 277
- HE Travel: 36
- Detours Travel: 80
- Kerle.reisen: 56
- Pride Sailing Holidays: 15
- Everything To Sea: 17
- Brand g Vacations: 53
- Zoom Vacations: 14
- Coda Tours: 9
- TourRadar: 5
- OUTstanding Travel: 49
- Cape Town Gay Tours: 23
- Queer Tuscany Tours: 16
- Italy Gay Travels: 18
- OUTbound: 10
- DIVA Destinations: 24

Dated departures use native events, following Queer Cruises. Existing cruises
are reused by exact source URL and compatible dates. Full package dates stay
separate from sailing dates; land programmes never move an existing sailing.
No event is invented for a private tour without fixed dates or a month-only
announcement. Nomadic Boys remains a reference guide.

MyGayTour pagination was followed through page 14. Hotel-only and honeymoon
listings, vouchers and navigation links are excluded. TourRadar's two Italy
itineraries already listed directly by Italy Gay Travels are retained as
alternate source links on those operator listings, rather than duplicate offers.
Prices depending on group size are labelled. OUTstanding's conflicting average
and promotional prices are left for operator quotation. Clothing-optional trips
from Everything To Sea are identified explicitly.

Kerle's Caribbean calendar entry links to a conflicting La Palma departure;
it remains a February announcement with both source date ranges noted.
DIVA's Prague golf date conflict is also an announcement pending confirmation.
EveryQueer's Iceland and Scotland month-only announcements keep that precision.
Other published inconsistencies and optional date ranges are noted on records.
Broad regional itineraries retain regional destination names when the complete
country list is not established. No country is invented to fill that gap.

The adjacent JSON contains every source and booking URL and short original
summaries. Source check dates and mutable prices/statuses are shown publicly.
`/events/tours` is linked from Travel, Events and Cruises. Native event detail
pages and admin tour/cruise editors show tour facts. Existing event review and
safety restrictions apply; country legal risk uses the same predicate as cruises.
Unpublishing a tour removes its catalogue entry without deleting its event.

SQL checks: tests/sql/tours/README.md. Frontend checks run in repository CI.

## Photos and localized detail pages

All 822 listings now carry sourced photo URLs and attribution: 810 operator trip
photos and 12 destination fallbacks. All 662 distinct selected image URLs returned
HTTP 200 with an image content type during verification on 2026-12-15. Destination
fallbacks are explicitly labelled and retain their source credit and licence where
applicable. Existing source pages supplied the trip photography; original source
links remain alongside each image. Existing event photography takes precedence.

Every catalogue card opens `/events/tours/:id`, including on-request tours and
reference guides. Dated native calendar events remain linked inside those pages.
Prices use the global currency preference and existing `fx_rates` conversion;
missing rates retain operator currency. Converted prices use an approximation
mark and details also show original booking price. Dates and numbers use selected
UI locale. Imported German titles have English source titles with German retained
in `title_i18n`. Titles and complete descriptions participate in existing batch
translation pipeline, with identical product/departure copy reusing translations.
