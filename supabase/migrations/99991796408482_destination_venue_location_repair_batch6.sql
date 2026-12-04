-- Exact REFUGE restroom 125163, cafe operator and Lowell city records agree.
-- Preserve restroom category, access evidence and unknown coordinates. Correct
-- locality and source website; do not publish or guess a replacement parent.
set local lock_timeout = '1s';
set local statement_timeout = '10s';
with seed as (
  select * from jsonb_to_recordset($location$[
  {
    "id": "7a4f4283-424b-4f2d-b1a5-69a05d814aae",
    "slug": "cafe-eclipse",
    "before": {
      "name": "Cafe Eclipse",
      "city": "Boston",
      "city_id": "532fb175-9e8f-4655-9a24-93d23e88734b",
      "queer_village_id": null,
      "address": "12 Cardinal OConnell Pkwy",
      "postal_code": null,
      "latitude": null,
      "longitude": null,
      "website": null,
      "description": "Trans-owned coffee shop! - To the immediate right when entering the coffee shop",
      "description_i18n": {},
      "enrichment_status": {
        "geo_link": "failed",
        "embedding": "skipped",
        "dedupe_check": "skipped",
        "ensure_links": "skipped",
        "quality_score": "done",
        "centroid_repair": {
          "at": "2026-08-11T02:20:00.270994+00:00",
          "state": "nulled",
          "old_lat": 42.3588336,
          "old_lng": -71.0578303,
          "had_usable_address": true
        },
        "category_backfill": {
          "to": "toilet",
          "from": "cafe",
          "note": "source beats name: inferred category retracted",
          "source": "refuge-restrooms",
          "confidence": 1
        }
      },
      "country_id": "0ba25df5-82cd-4edc-bf03-e10d737eab68",
      "verified": false,
      "seo_indexable": true,
      "safety_gated": false,
      "duplicate_of_id": null,
      "review_status": "approved",
      "closed_at": null,
      "state": "Massachusetts",
      "timezone": "America/New_York",
      "data_source": "refuge-restrooms",
      "external_id": "125163",
      "category": "toilet",
      "accessibility_notes": null,
      "accessibility_attributes": []
    },
    "old_updated_at": "2026-08-11T02:30:10.265+00:00"
  }
]$location$::jsonb)
    as s(id uuid,slug text,before jsonb,old_updated_at timestamptz)
)
update public.venues v
set city='Lowell',city_id=null,queer_village_id=null,
    postal_code='01852',website='https://www.cafeeclipse.com/',
    enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb) || jsonb_build_object(
      'editorial_location_repair',jsonb_build_object(
        'source','editorial-primary-sources','verified_at','2026-12-04',
        'source_urls',jsonb_build_array('https://www.refugerestrooms.org/restrooms/125163','https://www.cafeeclipse.com/contact','https://www.lowellma.gov/AgendaCenter/ViewFile/Item/32284?fileID=80510'),
        'reason','Exact REFUGE source, operator and Lowell inspection record identify Lowell; remove unsupported Boston parent without publishing a gated city',
        'previous',s.before)),
    updated_at=now()
from seed s
where v.id=s.id and v.slug=s.slug and v.updated_at=s.old_updated_at
  and jsonb_build_object('name',v.name,'city',v.city,'city_id',v.city_id,'queer_village_id',v.queer_village_id,'address',v.address,'postal_code',v.postal_code,'latitude',v.latitude,'longitude',v.longitude,'website',v.website,'description',v.description,'description_i18n',v.description_i18n,'enrichment_status',v.enrichment_status,'country_id',v.country_id,'verified',v.verified,'seo_indexable',v.seo_indexable,'safety_gated',v.safety_gated,'duplicate_of_id',v.duplicate_of_id,'review_status',v.review_status,'closed_at',v.closed_at,'state',v.state,'timezone',v.timezone,'data_source',v.data_source,'external_id',v.external_id,'category',v.category,'accessibility_notes',v.accessibility_notes,'accessibility_attributes',v.accessibility_attributes)=s.before;
