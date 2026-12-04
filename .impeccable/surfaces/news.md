---
name: queer.guide News
description: Color-led news tiles and source-backed reading within the existing subway world.
---

# Surface brief: News

## Overview

Scope: `/news`, `/news/all`, `/news/:slug`, and `/news/story/:slug`. Authority remains `PRODUCT.md`, root `DESIGN.md`, `docs/design-system/README.md`, and approved `docs/plans/2026-12-04-news-bento-design.md`. This brief records the built news composition; its color-led tiles do not establish a new global identity.

## Colors

Reuse existing pink, blue, yellow, green, track-ring ink, and card/paper roles. Colored tiles use track-ring text; ink tiles use white. Paper tiles retain card-foreground. Pink leads the issue, blue identifies the archive header, pink identifies article headers, and green identifies story headers. Color supports hierarchy rather than replacing source, category, or date labels.

## Typography

Keep existing Anton display and DM Sans body families. Masthead scales from display to hero at medium widths. Lead titles scale from headline to display; ordinary tile titles remain headline-sized. Article and story headers scale from headline to display. Titles wrap without line clamping; previews retain cleaned source wording and clamp to three lines where shown. Compact tiles may omit previews. Metadata stays smaller and separate from headlines.

## Layout

Issue opens with masthead, description, and date. Opening tiles stack on phones, become two columns at medium widths, and use twelve columns at extra-large widths. Pink lead spans seven columns and two rows; ink and blue tiles occupy five columns beside it; yellow spans the opening grid. Optional editor’s pick follows as a wide green tile. Category bands use a blue lead, yellow and green supporting tiles, and a wide ink tile, with one/two/four-column responsive composition. Missing records omit their modules.

Archive retains filtering, pagination, list/grid/story modes, and URL state. Article grid grows from one to two to three columns; every seventh article spans two columns from medium widths. List entries and spanning entries use side media. Archive cycles blue, paper, yellow, green, paper, ink, pink.

Article reading stacks on phones and uses a two-to-one main/sidebar grid at large widths. A single pink opening panel joins edge-to-edge photography and title/actions: photography leads on phones and occupies the wider left column on desktop. Failed or missing photos collapse the media column. Yellow editorial context and paper reading panels follow with 16px grouping; empty personalization and continuation modules reserve no space. Main prose is bounded to 68 characters where applied. Story collections use the same photo-led opening with a green introduction: the designated hero report supplies its image, falling back to an available photo from the existing chronological coverage. Missing or failed artwork collapses the media column. First and latest reports use larger edge-to-edge photos in paired cards; remaining reports retain chronological order and smaller first-party thumbnails in a responsive two-column grid. Modules use 16px grouping.

## Elevation & Depth

Solid color and grouping provide tile separation. Editorial and story tiles lift slightly on hover with a 200ms transform transition; reduced-motion preference suppresses that transform. Whole-tile links retain inset keyboard focus rings. Do not add a news-specific shadow scale.

## Shapes

Reuse panel radius for tiles and reading panels. Tile content uses 24px padding, increasing to 32px at medium widths, with 16px internal gaps. Images clip inside tile boundaries. Circular category marks and save-control backplates retain their existing roles.

## Components

**The Contained Media Rule.** Editorial photography occupies dedicated, edge-to-edge 16:9 frames above text; wide tiles move media to a full-height side frame occupying two fifths from medium widths. Podcast artwork uses square frames and contain sizing. Public publisher photos route through the existing first-party R2 pull-through mirror while image registry assets load. Never send the browser directly to publisher hosts or mirror private signed media. Missing or failed photos remove the media frame and leave a colored text tile. This rule applies to the editorial tile variants, not every legacy card variant or story coverage thumbnail.

**The Independent Save Rule.** Article navigation uses a sibling whole-tile link with the cleaned title as its accessible name. Save remains a separate control above that link. Keep source and share actions available in article headers and preserve the existing ending continuation to the original report or episode.

Story cards reuse paper, green, or ink tiles, article counts, update metadata, full titles, previews, and optional 16:9 photography. Related-news cards use news-only wider panels and wrapping titles; unrelated entity cards keep their native treatment.

## Do's and Don'ts

- **Do** preserve ranking, canonical routes, localized links, source attribution, preview cleanup, saved state, and archive controls.
- **Do** allow content height to grow and retain readable, complete tile headlines on phones.
- **Do** retain existing loading, retry, empty, and unavailable states.
- **Don't** use substitute stock photos for missing editorial tile media.
- **Don't** promote this surface composition into global brand rules.

Implementation evidence: `src/pages/News.tsx`, `NewsArchive.tsx`, `NewsDetail.tsx`, `NewsDetail.parts.tsx`, `NewsStoryDetail.tsx`; `src/components/news/NewsCard.tsx`, `StoryCard.tsx`, `editorial/IssueMasthead.tsx`, `editorial/LeadStory.tsx`, `editorial/AboveTheFold.tsx`, `editorial/SectionBand.tsx`; `src/components/discovery/SimilarItems.tsx`; shared typography and radius definitions in `src/index.css`. Reviewer reported ship disposition at 1280px desktop and 390px mobile. Tests and deployment remain with the parent implementation workflow.
