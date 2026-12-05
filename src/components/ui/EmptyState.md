# Shared empty and recovery states

`EmptyState` distinguishes an empty collection from a filtered collection with no matches. It keeps the existing surface, uses a quiet icon plate, a body-family heading, a readable description, and actions that stack on small screens and wrap long labels.

- Supply an actionable title and a short explanation.
- Use `variant="filtered"` with `activeFilters` and `onResetFilters` when filters caused the empty result.
- Offer a primary action only when it helps the visitor move forward. Optional secondary actions and custom children retain their handlers.
- `LoadingTimeout` and `ErrorState` share the same spacing and action treatment. Errors remain alerts; retry controls invoke the supplied callback.
- Decorative icons stay hidden from assistive technology. Public empty regions are named by their heading.

Admin tables use `AdminEmpty` for the same hierarchy in a compact, card-free layout. Keep inline hints compact instead of wrapping them in a full empty panel.
