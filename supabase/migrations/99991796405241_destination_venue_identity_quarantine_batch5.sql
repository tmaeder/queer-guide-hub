-- One captured import combines distinct Cafe Berlin businesses across countries.
-- Do not guess a canonical identity or publish its gated parent city. Preserve
-- all source facts, remove the unsupported district and request identity review.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($identity$[
  {
    "id": "4276df5e-e9a7-4067-aaf1-8dd5558ba9fc",
    "slug": "cafe-berlin-10",
    "before": {
      "name": "Cafe Berlin",
      "city": "San Juan",
      "city_id": "3c29ed4f-c179-4eff-a4c4-a4de099271c3",
      "queer_village_id": "8400f779-ad15-4c78-b748-ecb9d2ceee7b",
      "address": "Calle de los Afligidos, 2, 29015 Malaga",
      "postal_code": "00901",
      "latitude": 18.466518,
      "longitude": -66.112123,
      "website": "http://www.cafeberlinpr.com",
      "description": "Officially, there are no gay places in Podgorica but there are few cafes or bars where you can find gay people. This is one of them.",
      "description_i18n": {},
      "enrichment_status": {
        "geo_link": "failed",
        "embedding": "skipped",
        "dedupe_check": "skipped",
        "ensure_links": "skipped",
        "quality_score": "done",
        "country_repair": {
          "at": "2026-08-21T17:28:19.991939+00:00",
          "reason": "venue coordinate >500km from linked city",
          "source": "spartacus_coord_gate",
          "from_state": "Andalusia",
          "to_country": "PR",
          "from_country": "ES",
          "cleared_city_id": "1a768093-d477-447e-8499-4cda3087850a"
        },
        "phone_rejected": {
          "at": "2026-10-02T21:46:54.107154+00:00",
          "raw": "+17879397225205",
          "reason": "invalid_for_calling_code",
          "country": "PR"
        },
        "centroid_repair": {
          "at": "2026-08-10T17:20:00.282221+00:00",
          "state": "nulled",
          "old_lat": 36.62,
          "old_lng": -4.4994,
          "had_usable_address": true
        },
        "postal_code_cleared": {
          "at": "2026-08-22T08:51:06.403568+00:00",
          "was": "29620",
          "reason": "derived alongside the city link the >500km coordinate gate disproved; geo_address_drain refills from the venue coordinates"
        },
        "description_retracted": {
          "at": "2026-08-22T08:50:41.129885+00:00",
          "was": "Cafe Berlin is a restaurant in Torremolinos, ES",
          "reason": "generated blurb named the pre-repair country/city, which the coordinate gate disproved"
        }
      },
      "country": "PR",
      "country_id": "1dde401f-3080-4e15-8614-3df9f27d6266",
      "verified": false,
      "seo_indexable": true,
      "seo_deindex_reason": null,
      "needs_attention": false,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Puerto Rico",
      "timezone": "America/Puerto_Rico",
      "data_source": "tomtom",
      "tomtom_id": "XTHl1sIilkj8wbXtdBIARg",
      "organization_id": null
    },
    "old_updated_at": "2026-11-18T22:49:00.599322+00:00"
  }
]$identity$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set queer_village_id=null,seo_indexable=false,seo_deindex_reason='identity_conflict',
    needs_attention=true,
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_identity_quarantine',jsonb_build_object(
        'status','needs_review','verified_at','2026-12-04',
        'reason','Malaga provider address, San Juan contacts and location, Podgorica description and unsupported Torremolinos district require identity review before indexing',
        'source_urls',jsonb_build_array('https://www.cafeberlinpr.com/index.php','https://www.discoverpuertorico.com/profile/cafe-berlin/3671'),
        'previous',s.before,
        'provider_capture',jsonb_build_object('tomtom_id',v.tomtom_id,
          'country',v.tomtom_data#>>'{address,countryCode}',
          'municipality',v.tomtom_data#>>'{address,municipality}',
          'position',v.tomtom_data->'position'))),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country',v.country,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'seo_deindex_reason',v.seo_deindex_reason,'needs_attention',v.needs_attention,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at,'state',v.state,'timezone',v.timezone,'data_source',v.data_source,'tomtom_id',v.tomtom_id,'organization_id',v.organization_id)=s.before;
