-- Exact imported Ko Samet address contradicts Pattaya district association.
-- Tourism Authority geography corroborates the separate island. Preserve all
-- original facts and coordinates; remove only unsupported parent pointers.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($location$[
  {
    "id": "a40fd621-8021-474a-9050-2e7a7c399270",
    "slug": "ao-phai",
    "before": {
      "name": "Ao Phai",
      "city": "Ao Prao",
      "city_id": "cb17fc4b-b68f-424f-9bfe-c9203251467b",
      "queer_village_id": "69a214f5-3c80-45ac-9bd6-dbe2259788cd",
      "address": "Ko Samet, Rayong Province, Thailand",
      "postal_code": "20210",
      "latitude": 12.552308,
      "longitude": 101.4482841,
      "website": null,
      "description": null,
      "description_i18n": {},
      "enrichment_status": {
        "geo_link": "failed",
        "embedding": "failed",
        "dedupe_check": "done",
        "ensure_links": "done",
        "reverse_city": {
          "at": "2026-10-08T13:29:42.326875+00:00",
          "by": "backfill-venue-cities:reverse",
          "city": "Ao Prao",
          "status": "matched",
          "city_id": "cb17fc4b-b68f-424f-9bfe-c9203251467b",
          "country_code": "TH",
          "proposed_city_id": "cb17fc4b-b68f-424f-9bfe-c9203251467b"
        },
        "quality_score": "done",
        "centroid_repair": {
          "at": "2026-08-11T07:20:00.273214+00:00",
          "state": "nulled",
          "old_lat": 12.9272,
          "old_lng": 100.876,
          "had_usable_address": true
        },
        "category_backfill": {
          "from": "other",
          "note": "source-tag bulk triage r2 2026-08-21",
          "source": "infer_v2",
          "status": "applied",
          "applied": "outdoor",
          "suggested": "outdoor",
          "confidence": 0.5,
          "decided_at": "2026-08-22T02:51:29.40828+00:00",
          "decided_by": "internal"
        }
      },
      "country_id": "b885171f-1d44-4cd4-b172-e2da5c3994d1",
      "verified": false,
      "seo_indexable": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Rayong Province",
      "timezone": "Asia/Bangkok",
      "data_source": "tripadvisor",
      "external_id": "tripadvisor:ao-phai:",
      "category": "outdoor",
      "accessibility_notes": null,
      "accessibility_attributes": []
    },
    "old_updated_at": "2026-10-08T13:29:42.326875+00:00",
    "after": {
      "city_id": "cb17fc4b-b68f-424f-9bfe-c9203251467b"
    }
  }
]$location$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set queer_village_id=null,
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_location_repair',jsonb_build_object(
        'source','editorial-primary-sources','verified_at','2026-12-05',
        'source_urls',jsonb_build_array('https://www.tourismthailand.org/Destinations/Provinces/Ko-Samet/468'),
        'reason','Imported Ko Samet Rayong address and official island geography contradict Boyztown Pattaya association; preserve facts and coordinates while removing unsupported parent pointers',
        'previous',s.before)),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at,'state',v.state,'timezone',v.timezone,'data_source',v.data_source,'external_id',v.external_id,'category',v.category,'accessibility_notes',v.accessibility_notes,'accessibility_attributes',v.accessibility_attributes)=s.before;
