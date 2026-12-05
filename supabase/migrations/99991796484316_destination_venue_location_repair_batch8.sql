-- Exact imported Ko Samet address contradicts Pattaya district association.
-- Tourism Authority geography corroborates the separate island. Preserve all
-- original facts and coordinates; remove only unsupported parent pointers.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($location$[
  {
    "id": "c8924437-3234-44af-a2b1-cbc5cfa463d4",
    "slug": "naga-bar",
    "before": {
      "name": "Naga Bar",
      "city": "Rayong",
      "city_id": "f5fa9b4c-2430-427b-9204-42d112fa233c",
      "queer_village_id": "69a214f5-3c80-45ac-9bd6-dbe2259788cd",
      "address": "36 4 Phe, Ko Samet, Rayong Province, Thailand",
      "postal_code": "20210",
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
          "at": "2026-08-11T12:20:00.223197+00:00",
          "state": "nulled",
          "old_lat": 12.9272,
          "old_lng": 100.876,
          "had_usable_address": true
        },
        "category_backfill": {
          "to": "bar",
          "from": "other",
          "source": "infer",
          "confidence": 0.8
        }
      },
      "country_id": "b885171f-1d44-4cd4-b172-e2da5c3994d1",
      "verified": false,
      "seo_indexable": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Chon Buri Province",
      "timezone": "Asia/Bangkok",
      "data_source": "tripadvisor",
      "external_id": "tripadvisor:naga-bar:",
      "category": "bar",
      "accessibility_notes": null,
      "accessibility_attributes": []
    },
    "old_updated_at": "2026-08-11T13:00:16.824+00:00",
    "after": {
      "city_id": null
    }
  }
]$location$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set city_id=null,queer_village_id=null,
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
