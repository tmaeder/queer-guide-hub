# Foursquare category evidence

Approved by the user on 18 November 2026 through the review-queue approval question for `foursquare-category-design-v657.json`.

The Foursquare source marks results from lodging searches with `_is_accommodation`. The category classifier currently treats that search hint as hotel evidence. This turns returned law offices, media offices, agencies, clinics and bars into hotels, even when their provider categories say otherwise. Seventeen pending proposals have been repaired separately, preserving their raw captures and editorial holds.

The classifier will derive its category from the returned provider labels. Remove the search hint from the hotel fallback condition. Retain the hint as search provenance; it establishes neither accommodation nor LGBTQ+ publication eligibility. Existing lodging subtype rules and all other mappings stay as they are.

Examples:

- Law Office returned by a guesthouse search becomes `other`, without an accommodation subtype.
- Gay Bar returned by a hotel search becomes `bar`, without an accommodation subtype.
- A result without categories becomes `other`, even with the search hint.
- Actual Hotel, Hostel, B&B and other recognized lodging labels retain their existing category and subtype mappings.

The alternative is a downstream sanitizer after enrichment. It adds a second correction stage and allows the incorrect initial classification to influence intermediate enrichment. The approved approach fixes the category where it is first assigned.

Change only the shared classifier and its focused tests. Verify the normalized output as well as the classification result for flagged non-lodging and actual lodging fixtures. Run the existing Foursquare tests. Tests require no live Foursquare searches or paid requests.

Before releasing, compare the current production function package with the local files. Preserve production guards, authentication, API request fields, budgets and independent editorial corroboration. Deploy the smallest compatible package and verify the resulting source and configuration. Keep the original production package as the rollback artifact. Do not overwrite unrelated production changes or publish the repaired pending discoveries.
