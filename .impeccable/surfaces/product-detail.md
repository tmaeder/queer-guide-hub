---
name: queer.guide Product detail
description: Complete product photography and one early purchase panel in the existing color-led bento language.
---

# Surface brief: Product detail

## Overview

Scope: the existing marketplace listing detail surface using the opt-in `SinglePage` product layout. Authority remains `PRODUCT.md`, root `DESIGN.md`, `docs/design-system/README.md`, and approved `docs/plans/2026-12-04-product-bento-design.md`. This applies the approved news tile language locally; other single-page layouts retain their existing composition.

## Colors

Reuse existing track colors and paper/ink roles. Pink groups title and context; yellow groups purchase information; green carries maker storytelling; blue carries product facts. Gallery, description, variants, shipping, reviews, and price history use card/paper panels. Colored panels retain track-ring text; paper retains card-foreground. No product-specific palette is introduced.

## Typography

Retain shared Anton display and DM Sans body families and existing title hierarchy. Product titles and opening copy wrap; price uses headline-scale display type and tabular numerals. Keep explanatory copy and availability legible rather than turning factual distinctions into color-only signals.

## Layout

Gallery leads document order. On large screens, opening uses two equal columns: gallery left, pink title panel and yellow purchase panel stacked right. Phones stack gallery, title, then purchase before descriptive details. Opening and body modules use 16px grouping. Standard colored/content panels use 24px padding, increasing to 32px at medium widths where implemented; gallery uses 16px padding. Supporting body content remains in normal document flow. A separate body rail is reserved only when content exists.

## Elevation & Depth

Solid surfaces and spacing establish hierarchy. Reuse existing elevation treatments only: selected gallery thumbnails retain their existing soft shadow, tonal inset, and opacity distinction. This surface establishes no new shadow or motion scale.

## Shapes

Reuse panel radius for major surfaces, container radius for the gallery image well, and element radius for thumbnails and compact controls. Contain imagery inside rounded boundaries without cropping the product silhouette or book cover.

## Components

**The Complete Product Rule.** Main gallery media uses square contain sizing on paper. Thumbnails also use contain sizing, with horizontal scrolling when required. Preserve image-specific alt text with title fallback, click selection, left/right arrow selection with focus transfer, and `aria-current` selection state. Empty and failed galleries retain an accessible no-image state; failed thumbnails remain distinguishable.

**The Early Purchase Rule.** Render one full purchase panel before details, carrying price, actual availability/trust context, seller destination, link health, and affiliate disclosure when applicable. Checkout continues on the seller site. Keep contact, social, shipping, and fallback website actions conditional on supplied data. Save and share remain independent actions in the title panel.

Variants and options retain existing availability semantics and source data. Price history retains its existing chart behavior in a paper panel. Maker storytelling uses green; related products, pairings, shipping, reviews, and administrative controls retain their existing functions and conditional visibility. Preserve existing marketplace filters and canonical routes.

## Do's and Don'ts

- **Do** keep complete photography and purchase context together in the opening composition.
- **Do** let long titles and book descriptions increase panel height without horizontal overflow.
- **Do** preserve source attribution, outbound-link behavior, adult-content safeguards, and safe share behavior.
- **Don't** duplicate the purchase panel beneath the description or in a phone-only opening copy.
- **Don't** apply the product opening arrangement to unrelated single-page types.

Implementation evidence: `src/components/transit/SinglePage.tsx`, `src/pages/MarketplaceItemDetail.tsx`, `src/pages/MarketplaceItemDetail.parts.tsx`, and `src/components/marketplace/MarketplaceGallery.tsx`, `BrandStoryBlock.tsx`, `VariantAvailability.tsx`, `VariantOptionsList.tsx`, `MarketplacePriceHistory.tsx`. Independent reviewer reported SHIP at 1280px desktop and 390px mobile for a tank and long book, with complete media, keyboard gallery selection, one early purchase CTA, and no horizontal overflow. Tests, typecheck, and deployment remain with the parent implementation workflow. Existing legacy heading treatments and brand-logo asset defects are not new design rules.
