---
name: queer.guide destination details
description: Photo-led bento composition for city, country and queer village pages.
---

# Surface brief: Destination details

Authority remains root `DESIGN.md`, `PRODUCT.md` and `docs/design-system/README.md`. This composition extends the approved News bento treatment to existing destination detail routes without creating new global tokens.

## Composition

One rounded opening panel joins existing credited destination photography with the title, introduction, actions and facts. Photography leads on phones and occupies the wider left column from large widths. City openings use track blue, countries track yellow, villages track green, all with track-ring ink. Missing, flagged or failed photography collapses its column. Never substitute unrelated stock photography or bypass image restrictions.

Existing Anton display and DM Sans body fonts remain. Destination titles scale from headline to display. Content stays in white card panels with existing panel radius, 24px padding increasing to 32px, and 16px gaps, including the opening and continuation rhythm. Header content centers beside the photograph on desktop and follows it on phones. Safety notices retain their semantic colors and labels. Membership notices use the existing compact disclosure across all three page types, preserving access rules and sign-in paths.

Section navigation precedes the overview consistently. Country protections use a compact three-column summary, retaining source gaps and scope. Country maps stay a supporting inset beside a wider essential-facts grid; airport names span the facts grid. Country maps and essential facts share a responsive overview row; city discovery occupies one navigable section instead of two separated lists. Preserve its existing ranked nine-card preview, or six cards for criminalising destinations. Continuation disclosures retain full touch targets with less surrounding padding; optional empty groups still hide themselves.

## Media and behavior

Keep photo credits, licenses and source links visible on a compact solid caption over the lower image edge. Photographs fill their panel without a separate white credit strip. The existing image component and edge preload share responsive sizes for the larger frame. Preserve routes, localization, ranking, map interaction, section navigation, privacy gates and all destination data. Other single-page layouts keep their native treatment.

Implementation: `SinglePage.tsx`, `DetailMasthead.tsx`, `DestinationPhoto.tsx`, `destinationPhotoImage.ts`, `CityDetail.tsx`, `CountryDetail.tsx`, `QueerVillageDetail.tsx`. Desktop and phone verification, focused tests, build and live deployment are tracked by the implementation workflow.
