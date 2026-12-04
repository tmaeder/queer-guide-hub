-- Exact REFUGE restroom source 124700 and restaurant operator agree on
-- Riverdale Park, Maryland. Both source maps give the same explicit place pin.
-- Preserve restroom category/accessibility evidence; correct only location.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($location$[
  {
    "id": "10cea7f8-d62d-4889-ab88-4a54bc5c83c0",
    "slug": "burtons-grill-and-bar",
    "before": {
      "name": "Burtons Grill and Bar",
      "city": "Anchorage",
      "city_id": "4345874b-d50a-4c36-89cf-c62e8a7a4f7d",
      "queer_village_id": "b2dd12ef-aea4-4243-81c1-e17576af7120",
      "address": "4440 Van Buren Street",
      "postal_code": "20036",
      "latitude": 61.1800615,
      "longitude": -149.9238684,
      "website": null,
      "description": "One single-occupancy, non gendered restroom. The door is in the same alcove as gendered multi-person bathrooms.",
      "description_i18n": {},
      "enrichment_status": {
        "geocode": {
          "at": "2026-09-05T13:05:02.377Z",
          "state": "out_of_scope",
          "verified_at": "2026-09-05T13:05:02.377Z"
        },
        "geo_link": "failed",
        "embedding": "skipped",
        "dedupe_check": "skipped",
        "ensure_links": "skipped",
        "reverse_city": {
          "at": "2026-10-07T18:39:38.536971+00:00",
          "by": "backfill-venue-cities:reverse",
          "city": "Anchorage",
          "status": "matched",
          "city_id": "4345874b-d50a-4c36-89cf-c62e8a7a4f7d",
          "country_code": "US",
          "proposed_city_id": "4345874b-d50a-4c36-89cf-c62e8a7a4f7d"
        },
        "quality_score": "done",
        "centroid_repair": {
          "at": "2026-08-10T10:20:00.306565+00:00",
          "state": "nulled",
          "old_lat": 38.9072,
          "old_lng": -77.0369,
          "had_usable_address": true
        },
        "category_backfill": {
          "to": "toilet",
          "from": "other",
          "source": "refuge-restrooms",
          "confidence": 1
        },
        "osm_accessibility": {
          "v": 2,
          "at": "2026-09-22T22:40:45.222Z",
          "state": "unknown",
          "verdict": "error",
          "attempts": 1
        },
        "city_namesake_repair": {
          "at": "2026-10-07T08:09:08.464299+00:00",
          "by": "migration:99991791358024",
          "km": 5409.7,
          "action": "detach",
          "from_city": "Washington, D.C.",
          "from_state": "District of Columbia",
          "from_city_id": "9f2a78c4-a3f5-4cb3-ba05-053052c98643",
          "from_country_id": "0ba25df5-82cd-4edc-bf03-e10d737eab68",
          "country_corrected": false
        }
      },
      "country_id": "0ba25df5-82cd-4edc-bf03-e10d737eab68",
      "verified": false,
      "seo_indexable": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Alaska",
      "timezone": "America/Anchorage",
      "data_source": "refuge-restrooms",
      "external_id": "124700",
      "category": "toilet",
      "accessibility_notes": "The venue has a single-occupancy, non-gendered restroom.",
      "accessibility_attributes": [
        "gender-neutral-restroom"
      ]
    },
    "old_updated_at": "2026-10-07T18:39:38.536971+00:00"
  }
]$location$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set city='Riverdale Park',city_id=null,queer_village_id=null,
    state='Maryland',timezone='America/New_York',postal_code='20737',
    latitude=38.9699609,longitude=-76.937281,
    website='https://burtonsgrill.com/locations/md/riverdale-park/',
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_location_repair',jsonb_build_object(
        'source','editorial-primary-sources','verified_at','2026-12-04',
        'source_urls',jsonb_build_array('https://www.refugerestrooms.org/restrooms/124700','https://burtonsgrill.com/locations/md/riverdale-park/'),
        'reason','Exact source and operator identify Riverdale Park; stale Dupont Circle and Anchorage links contradict both',
        'previous',s.before)),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at,'state',v.state,'timezone',v.timezone,'data_source',v.data_source,'external_id',v.external_id,'category',v.category,'accessibility_notes',v.accessibility_notes,'accessibility_attributes',v.accessibility_attributes)=s.before;
