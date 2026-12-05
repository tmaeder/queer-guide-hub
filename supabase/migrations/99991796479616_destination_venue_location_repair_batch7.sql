-- Exact imported address identifies Oia, Santorini, not Mykonos. Operator
-- location corroborates geography. Preserve locality text and all unknown
-- coordinates; remove unsupported parent without inventing a replacement.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($location$[
  {
    "id": "1c9feb03-a549-46bb-890d-aae2e5a30aae",
    "slug": "anemomilos",
    "before": {
      "name": "Anemomilos",
      "city": "Δημοτική Ενότητα Οίας",
      "city_id": "908eb237-075d-4096-aa30-34f881770e67",
      "queer_village_id": null,
      "address": "Oia, Santorini, Cyclades, South Aegean, Greece",
      "postal_code": "864 00",
      "latitude": null,
      "longitude": null,
      "website": null,
      "description": null,
      "description_i18n": {},
      "enrichment_status": {
        "geo_link": "failed",
        "embedding": "failed",
        "dedupe_check": "done",
        "ensure_links": "done",
        "quality_score": "done",
        "centroid_repair": {
          "at": "2026-08-10T12:20:00.299783+00:00",
          "state": "nulled",
          "old_lat": 37.4513936,
          "old_lng": 25.3923149,
          "had_usable_address": true
        },
        "category_backfill": {
          "to": "hotel",
          "from": "other",
          "source": "source_tag:hotels",
          "confidence": 1
        }
      },
      "country_id": "c07c4798-0284-44f3-966f-b5b612a103fe",
      "verified": false,
      "seo_indexable": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Aegean",
      "timezone": "Europe/Athens",
      "data_source": "tripadvisor",
      "external_id": "tripadvisor:anemomilos:",
      "category": "hotel",
      "accessibility_notes": null,
      "accessibility_attributes": []
    },
    "old_updated_at": "2026-08-10T12:30:18.584+00:00"
  }
]$location$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set city_id=null,queer_village_id=null,
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_location_repair',jsonb_build_object(
        'source','editorial-primary-sources','verified_at','2026-12-05',
        'source_urls',jsonb_build_array('https://www.anemomilos.com/location'),
        'reason','Imported Oia Santorini address and operator location contradict Mykonos parent; remove unsupported city association while preserving original facts and unknown coordinates',
        'previous',s.before)),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at,'state',v.state,'timezone',v.timezone,'data_source',v.data_source,'external_id',v.external_id,'category',v.category,'accessibility_notes',v.accessibility_notes,'accessibility_attributes',v.accessibility_attributes)=s.before;
