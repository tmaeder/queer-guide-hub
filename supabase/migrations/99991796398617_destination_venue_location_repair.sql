-- Operator and Food Standards Agency agree on 500 Elland Road, Calderdale.
-- Correct one exact stale import; retain unknown canonical-city linkage rather
-- than attaching a ghost settlement. Preserve original location evidence.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($location$[
  {
    "id": "c82d983e-baad-45da-9568-0d8a6929599a",
    "slug": "ashdene-naturist-club",
    "before": {
      "name": "Ashdene Naturist Club",
      "city": "London",
      "city_id": "bfa0a65c-b8c0-4665-8908-19e2553ae262",
      "queer_village_id": "dbf70c56-3ead-4ed3-bf0f-cddafa66014f",
      "address": "500 Elland Rd",
      "postal_code": "M2 4WU",
      "latitude": 51.4587449,
      "longitude": -0.0542608,
      "website": null,
      "description": "Ashdene Naturist Club is a club in Manchester, GB.",
      "description_i18n": {},
      "enrichment_status": {
        "geocode": {
          "at": "2026-09-06T22:05:31.124Z",
          "state": "unverifiable",
          "reason": "no_results",
          "verified_at": "2026-09-06T22:05:31.124Z"
        },
        "geo_link": "failed",
        "embedding": "skipped",
        "dedupe_check": "skipped",
        "ensure_links": "skipped",
        "reverse_city": {
          "at": "2026-10-07T20:54:07.385404+00:00",
          "by": "backfill-venue-cities:reverse",
          "city": "London",
          "status": "matched",
          "city_id": "bfa0a65c-b8c0-4665-8908-19e2553ae262",
          "country_code": "GB",
          "proposed_city_id": "bfa0a65c-b8c0-4665-8908-19e2553ae262"
        },
        "quality_score": "done",
        "centroid_repair": {
          "at": "2026-08-11T12:20:00.223197+00:00",
          "state": "nulled",
          "old_lat": 53.4808,
          "old_lng": -2.2426,
          "had_usable_address": true
        },
        "category_backfill": {
          "to": "club",
          "from": "other",
          "source": "infer",
          "confidence": 0.75
        },
        "city_namesake_repair": {
          "at": "2026-10-07T08:09:08.464299+00:00",
          "by": "migration:99991791358024",
          "km": 269.3,
          "action": "detach",
          "from_city": "Manchester",
          "from_state": "England",
          "from_city_id": "7c3264e7-875d-4aef-abd1-88dc5d2c5ca7",
          "from_country_id": "58581332-7745-430b-8b51-dd1537e85cf0",
          "country_corrected": false
        }
      },
      "country_id": "58581332-7745-430b-8b51-dd1537e85cf0",
      "verified": false,
      "seo_indexable": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null
    },
    "old_updated_at": "2026-10-07T20:54:07.385404+00:00"
  }
]$location$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set city='Brighouse',city_id=null,queer_village_id=null,
    postal_code='HX5 9JB',latitude=53.699120,longitude=-1.817650,
    website='https://www.ashdene.club/',
    description='Ashdene Naturist Club is a naturist camping club at 500 Elland Road in Calderdale, between Brighouse and Elland. Consult the operator for visiting and booking information.',
    description_i18n=case when coalesce(v.description_i18n,'{}'::jsonb) ? 'en'
      then jsonb_set(v.description_i18n,'{en}',to_jsonb('Ashdene Naturist Club is a naturist camping club at 500 Elland Road in Calderdale, between Brighouse and Elland. Consult the operator for visiting and booking information.'::text))
      else v.description_i18n end,
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_location_repair',jsonb_build_object(
        'source','editorial-primary-sources','verified_at','2026-12-04',
        'source_urls',jsonb_build_array('https://www.ashdene.club/','https://ratings.food.gov.uk/business/1546902'),
        'reason','Operator coordinates and government postal address contradict Manchester district and London city linkage',
        'previous',s.before)),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at)=s.before;
