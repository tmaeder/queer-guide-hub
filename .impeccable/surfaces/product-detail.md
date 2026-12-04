---
name: queer.guide Product detail
description: Complete product photography and one early purchase panel on quiet paper surfaces.
---

# Surface brief: Product detail

## Overview

Scope: the existing marketplace listing detail surface using the opt-in `SinglePage` product layout. Authority remains `PRODUCT.md`, root `DESIGN.md`, `docs/design-system/README.md`, and approved `docs/plans/2026-12-04-product-bento-design.md`. This records the user-approved restraint revision: retain the news-derived panel geometry while using quiet paper surfaces and restrained product typography. It supersedes the earlier color-led product treatment; other single-page layouts retain their existing composition.

## Colors

Use existing card/paper surfaces with card-foreground for title, purchase, facts, maker storytelling, gallery, description, variants, shipping, reviews, and price history. Reserve pink for the primary purchase action and retain existing small track/navigation marks. Hierarchy comes from placement, typography, and spacing rather than large colored blocks. No product-specific palette is introduced.

## Typography

Use shared DM Sans for product and module headings. Product masthead uses semibold title type, increasing to headline at medium widths, with tight line height. Product section headings use semibold large body type, increasing to title at medium widths; maker heading uses semibold title type. Price uses semibold title type with tabular numerals. Product titles and opening copy wrap. Shared typography tokens remain authoritative; this surface does not redefine their sizes. Keep explanatory copy and availability legible rather than turning factual distinctions into color-only signals.

## Layout

Gallery leads document order. On large screens, opening uses two equal columns: gallery left, paper title, purchase and detail panels in one continuous right column. The gallery stays beside that column while scrolling; seller metadata follows details without reserving a third column. Phones stack gallery, title, then purchase before descriptive details. All product modules use a single 16px gap, without separate opening/body padding. Standard content panels use 24px padding, increasing to 32px at medium widths where implemented; gallery uses 16px padding. Supporting body content remains in normal document flow. A separate body rail is reserved only when content exists.

## Elevation & Depth

Solid surfaces and spacing establish hierarchy. Reuse existing elevation treatments only: selected gallery thumbnails retain their existing soft shadow, tonal inset, and opacity distinction. This surface establishes no new shadow or motion scale.

## Shapes

Reuse panel radius for major surfaces, container radius for the gallery image well, and element radius for thumbnails and compact controls. Contain imagery inside rounded boundaries without cropping the product silhouette or book cover.

## Components

**The Complete Product Rule.** Main gallery media uses square contain sizing on paper. Thumbnails also use contain sizing, with horizontal scrolling when required. Preserve image-specific alt text with title fallback, click selection, left/right arrow selection with focus transfer, and `aria-current` selection state. Empty and failed galleries retain an accessible no-image state; failed thumbnails remain distinguishable.

**The Early Purchase Rule.** Render one full purchase panel before details, carrying price, actual availability/trust context, seller destination, link health, and affiliate disclosure when applicable. Checkout continues on the seller site. Keep contact, social, shipping, and fallback website actions conditional on supplied data. Save and share remain independent actions in the title panel.

Variants and options retain existing availability semantics and source data. Price history retains its existing chart behavior in a paper panel. Maker storytelling uses paper; related products, pairings, shipping, reviews, and administrative controls retain their existing functions and conditional visibility. Preserve existing marketplace filters and canonical routes.

## Do's and Don'ts

- **Do** keep complete photography and purchase context together in the opening composition.
- **Do** retain paper panels and restrained sans headings; keep track color concentrated in the primary purchase action and small existing marks.
- **Do** let long titles and book descriptions increase panel height without horizontal overflow.
- **Do** preserve source attribution, outbound-link behavior, adult-content safeguards, and safe share behavior.
- **Don't** duplicate the purchase panel beneath the description or in a phone-only opening copy.
- **Don't** apply the product opening arrangement to unrelated single-page types.

Implementation evidence: `src/components/transit/SinglePage.tsx`, `src/components/transit/DetailMasthead.tsx`, `src/pages/MarketplaceItemDetail.tsx`, `src/pages/MarketplaceItemDetail.parts.tsx`, and `src/components/marketplace/MarketplaceGallery.tsx`, `BrandStoryBlock.tsx`, `VariantAvailability.tsx`, `VariantOptionsList.tsx`, `MarketplacePriceHistory.tsx`. Independent reviewer reported SHIP at 1280px desktop and 390px mobile for a shirt and long book after the restraint revision, with complete media, keyboard gallery selection, one early purchase CTA, and no horizontal overflow. Tests, typecheck, and deployment remain with the parent implementation workflow. Existing legacy heading treatments and brand-logo asset defects are not new design rules.
