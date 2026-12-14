# Evidence-backed tagging for events, venues, organisations

Approved in chat on 14 December 2026, including explicit kink/fetish coverage.

## Outcome

Wrong assignments, missing discovery tags, and duplicate labels have equal priority.
Reuse canonical `unified_tags`, approved `tag_aliases`, assignment junctions, and
existing review queues. Keep primary venue categories, event types, organisation
roles, audience, services, and accessibility distinct.

## Assignment contract

- Resolve labels/aliases to stable active canonical IDs; ambiguous meanings enter
  review. Do not merge distinct kink concepts or material and community senses.
- Assign activities/themes, audience, services/features, and kinks with explicit
  evidence from the entity's own source. Store supporting excerpt, source URL,
  assignment context, and provenance. Unknown facts stay unknown.
- Kinks/fetish interests are discoverable across all three types. Distinguish play,
  fetish theme, dress code, and community focus. Examples include BDSM, bondage,
  leather, latex, rubber, pup play, spanking, piss/watersports, fisting, and further canonical interests when
  supported. A sauna/club category does not establish any specific kink.
- Never inherit event interests into venues or organisers. Venue evidence must
  describe ongoing facilities/programming; organisation evidence describes its
  own focus, services, or activities.
- Human decisions survive automated updates. Rejected suggestions are tombstones
  until supporting evidence changes. Preserve original values for rollback.
- New labels become proposals, not automatically created vocabulary.
- Update public arrays and canonical assignment links consistently, preserving
  existing visibility restrictions and adult-content behaviour.

## Discovery

Show 3–5 relevant chips on cards; group detail tags by dimension. Filters operate
on listing tags; glossary links explain the underlying concepts. Existing service,
audience, accessibility, and classification fields retain their purposes.
Organisation content participates in shared tag discovery.

## Delivery and validation

Audit live sources and all writer/read paths; implement one shared contract;
reconcile existing data in bounded, reversible batches; validate canonical links,
source support, negation, ambiguity, rejections, manual protection, and absence of
cross-entity inheritance. Test filters and public presentation, deploy database and
frontend changes, and verify production with Chrome. Record measured results and
remaining evidence gaps. No unsupported broad keyword backfill.

## Implementation checklist

- [ ] Capture production baseline and source examples.
- [ ] Add shared canonical resolution, faceting, evidence, and review rules.
- [ ] Connect event, venue, organisation writers and assignment projections.
- [ ] Reconcile supported existing records and preserve rollback data.
- [ ] Connect grouped chips, filtering, and cross-entity discovery.
- [ ] Run meaningful database/UI tests and build/type/lint checks.
- [ ] Deploy and verify production; document results.
