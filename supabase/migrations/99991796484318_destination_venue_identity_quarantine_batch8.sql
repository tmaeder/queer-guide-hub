-- Imported address identifies a historic Belgrade club, while locality,
-- country and parent name Hungarian cities. Preserve captures for review;
-- exclude this mixed identity from public search discovery.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($identity$[
  {
    "id": "1de348b2-480f-4ed9-bc77-15a38f3162e2",
    "slug": "club-apartman",
    "before": {
      "name": "Club Apartman",
      "city": "Sopron",
      "city_id": "152ab419-133b-4caa-8443-ade4372a1a9e",
      "queer_village_id": null,
      "address": "Karadjordjeva 43",
      "postal_code": "1013",
      "latitude": null,
      "longitude": null,
      "website": "http://tinyurl.com/p55upng",
      "description": "Gay-friendly club.",
      "description_i18n": {},
      "enrichment_status": {
        "logo": {
          "cleared": {
            "at": "2026-10-04T20:52:54.385609+00:00",
            "by": "migration:99991791144831",
            "url": "https://img.queer.guide/logos/c895c800690a7439d48a6c66e06b286a5dcf6ca432daa79b7a33695ad2faeda1.png",
            "host": "tinyurl.com",
            "class": "shortener",
            "reason": "platform_website"
          }
        },
        "geocode": {
          "at": "2026-09-05T16:30:35.374Z",
          "query": "Karadjordjeva 43, Sopron",
          "state": "rejected",
          "reason": "no_results"
        },
        "geo_link": "failed",
        "embedding": "skipped",
        "dedupe_check": "skipped",
        "ensure_links": "skipped",
        "tags_cleanup": {
          "at": "2026-06-13T17:41:33.391932+00:00",
          "raw": [
            "gay-friendly"
          ]
        },
        "quality_score": "done",
        "centroid_repair": {
          "at": "2026-08-10T12:20:00.299783+00:00",
          "state": "nulled",
          "old_lat": 47.4979,
          "old_lng": 19.0402,
          "had_usable_address": false
        },
        "category_backfill": {
          "to": "club",
          "from": "other",
          "source": "infer",
          "confidence": 0.75
        }
      },
      "country": "HU",
      "country_id": "f031c2c5-6508-4419-900a-c8cfc98809dd",
      "verified": false,
      "seo_indexable": true,
      "seo_deindex_reason": null,
      "needs_attention": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Central Hungary",
      "timezone": "Europe/Budapest",
      "data_source": "spartacus",
      "tomtom_id": null,
      "organization_id": null
    },
    "old_updated_at": "2026-09-05T16:30:35.374+00:00"
  }
]$identity$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set queer_village_id=null,seo_indexable=false,seo_deindex_reason='identity_conflict',
    needs_attention=true,
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_identity_quarantine',jsonb_build_object(
        'status','needs_review','verified_at','2026-12-05',
        'reason','Historic promoter event identifies Club Apartman at Karadjordjeva 43 in Belgrade; imported Sopron locality, Hungary country and Budapest parent conflict, requiring identity review before indexing',
        'source_urls',jsonb_build_array('https://ra.co/events/204753'),
        'previous',s.before,
        'provider_capture',jsonb_build_object('tomtom_id',v.tomtom_id,
          'country',v.tomtom_data#>>'{address,countryCode}',
          'municipality',v.tomtom_data#>>'{address,municipality}',
          'position',v.tomtom_data->'position'))),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country',v.country,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'seo_deindex_reason',v.seo_deindex_reason,'needs_attention',v.needs_attention,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at,'state',v.state,'timezone',v.timezone,'data_source',v.data_source,'tomtom_id',v.tomtom_id,'organization_id',v.organization_id)=s.before;
