begin;
set local lock_timeout='5s';
-- This sailing is catalogued under parties; retain its classification.
update public.events e
set images=array['https://admin.the-cruise.eu/app/uploads/2025/02/CEL_EQ_Aerial_30web-1.jpg'],
    field_provenance=coalesce(e.field_provenance,'{}'::jsonb)||jsonb_build_object('cruise_photo','{"kind":"trip","source_url":"https://www.the-cruise.eu/destinations/2027-western-med/ship","credit":"The Cruise by La Démence","checked_at":"2026-12-15"}'::jsonb)
where e.id='5e8167c2-20db-442e-8249-ecab1fc7d531' and e.duplicate_of_id is null
  and exists(select 1 from public.cruise_sailings c where c.event_id=e.id)
  and coalesce(array_length(e.images,1),0)=0;
-- Correct shared operator promotions only while the imported image is still present.
create temporary table _cruise_photo_corrections on commit drop as
select * from jsonb_to_recordset($corrections$
[
  {
    "event_id": "096c1a1c-cba2-4243-9ba3-29413684198c",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/azamara-pursuit.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/49/9-nights-circle-japan-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "22daf61d-35b9-437e-a40d-d7fd7bb1a168",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/scenic-eclipse-11.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/43/13-nights-antarctica-explorer-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3c8c2e6d-8bcc-406d-947c-993150bf62f1",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/market.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/59/7-nights-christmas-markets-danube-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3fdfe1d2-54d6-46b3-9b80-735e441b8851",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/CEL-Eclipse-Aerial-2560x1440.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/50/13-nights-best-of-scandinavia-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "411d8b64-ec24-4ded-921a-150bb55789db",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/ms-viva-tiara.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/58/7-nights-castles-along-rhine-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "85bf6724-e3a5-4e61-94f9-9373011968fc",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/world-navigator.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/45/11-nights-antarctica-voyage",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "aa3901b4-3a6d-4072-8857-e1a08e3e79cd",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/onward-ship-image.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/51/11-nights-circle-mediterranean-cruise-",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c227c2f0-a0d0-41c6-853a-da8c57dec3c5",
    "old_image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_url": "https://aquafestcruises.com/images/sailings/celebrity-constellation.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/52/17-nights-halloween-constellation-transatlantic-cruise-",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "110762e5-e4fe-4fac-b22e-bbb944699e5e",
    "old_image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2026/10/Boston-to-San-Juan.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/boston2sanjuan2027/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1f990222-fc35-4060-9c17-4bc8803c7138",
    "old_image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2024/04/Valiant-Lady-cruise-ship.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/westerneurope2028/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "883470f1-2484-47e4-be47-c44d9da16d96",
    "old_image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2024/04/Valiant-Lady-cruise-ship.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/valiant-new-years-bear-cruise-ahoy/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f1cd521f-8042-4679-bccb-c68c8e5ad258",
    "old_image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2026/03/NCL-Star.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/british_isles_2027/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "205ff8e0-e2a8-4a0c-aca5-0e37f019f41e",
    "old_image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2026/08/Wonder_of_the_Seas_Jan_30_2025-1024x559.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3b9aee8f-5e36-4daf-93ce-6579dbe671a1",
    "old_image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "credit": "Joshua Peacock jcpeacock",
      "checked_at": "2026-12-15",
      "location_name": "Miami",
      "license": "CC0"
    }
  },
  {
    "event_id": "b98d7df6-6ae4-4280-8c93-16578cf1f16a",
    "old_image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/1624988378_FreedomMiami-06-20-21-DJI012R-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/9-nights-southern-caribbean/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c81c623e-3537-4c97-8714-94ea1f99b43c",
    "old_image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/RCI_LB_Liberty_drone_Still005-scaled-1240x660-1612380934.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/5-nights-western-caribbean-2027/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  }
]
$corrections$::jsonb) as p(event_id uuid,old_image_url text,image_url text,image_metadata jsonb);
update public.events e set images=array[p.image_url],
 field_provenance=e.field_provenance||jsonb_build_object('cruise_photo',p.image_metadata)
from _cruise_photo_corrections p
where e.id=p.event_id and e.duplicate_of_id is null and e.images=array[p.old_image_url]
 and e.field_provenance#>>'{cruise_photo,checked_at}'='2026-12-15';
commit;
