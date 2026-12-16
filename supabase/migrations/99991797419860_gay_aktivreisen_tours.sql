begin;
set local lock_timeout='5s';
set local statement_timeout='10min';
-- Verified operator facts and independently written EN/DE copy:
-- docs/research/gay-aktivreisen-20261216.json
create temporary table _tt_import (raw jsonb, event_id uuid, organization_id uuid) on commit drop;
insert into _tt_import(raw) select value from jsonb_array_elements($gay_aktivreisen$[
  {
    "source_key": "gay-aktivreisen:36007047:2026-12-27",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36007047&vnr=217082",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "New Year in the Ammergau Alps",
    "title_i18n": {
      "de": "Silvestertour Ammergauer Alpen"
    },
    "summary": "Winter walks around Oberammergau combine mountain scenery with visits to Ettal Abbey, the Passion Play Theatre and Linderhof Palace. Accommodation is in a family-run guesthouse.",
    "description": "Winter walks around Oberammergau combine mountain scenery with visits to Ettal Abbey, the Passion Play Theatre and Linderhof Palace. Accommodation is in a family-run guesthouse.",
    "description_i18n": {
      "de": "Winterwanderungen rund um Oberammergau verbinden Berglandschaften mit Besuchen im Kloster Ettal, im Passionstheater und in Schloss Linderhof. Übernachtet wird in einer familiären Frühstückspension."
    },
    "destinations": [
      "Germany"
    ],
    "country_codes": [
      "DE"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2026-12-27",
    "ends_on": "2027-01-02",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 995,
    "currency": "EUR",
    "booking_status": "waitlist",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/winter_(7)(2).jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "New Year in the Ammergau Alps",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:35971871:2027-01-31",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=35971871&vnr=697537",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "North India Cultural Tour",
    "title_i18n": {
      "de": "Rundreise Nordindien"
    },
    "summary": "A cultural journey through northern India with German-speaking guide Gulab. The programme includes the Taj Mahal, Ranthambore National Park, the Thar Desert and Lake Pichola.",
    "description": "A cultural journey through northern India with German-speaking guide Gulab. The programme includes the Taj Mahal, Ranthambore National Park, the Thar Desert and Lake Pichola.",
    "description_i18n": {
      "de": "Kulturreise durch Nordindien mit dem deutschsprachigen Reiseleiter Gulab. Zum Programm gehören das Taj Mahal, der Ranthambore-Nationalpark, die Wüste Thar und der Pichola-See."
    },
    "destinations": [
      "India"
    ],
    "country_codes": [
      "IN"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-01-31",
    "ends_on": "2027-02-17",
    "announced_month": null,
    "duration_days": 18,
    "price_from": 1959,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_621278474.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "North India Cultural Tour",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36022877:2027-02-05",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36022877&vnr=386482",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Morocco Desert Adventure",
    "title_i18n": {
      "de": "Wüstentour Marokko"
    },
    "summary": "Explore the Sahara on foot with dromedaries and overnight stays in tents. Marrakech and historic kasbahs, including Ait Ben Haddou, frame the desert itinerary.",
    "description": "Explore the Sahara on foot with dromedaries and overnight stays in tents. Marrakech and historic kasbahs, including Ait Ben Haddou, frame the desert itinerary.",
    "description_i18n": {
      "de": "Zu Fuß und mit Dromedaren geht es durch die Sahara; übernachtet wird im Zelt. Marrakesch und historische Kasbahs wie Ait Ben Haddou ergänzen die Wüstenetappen."
    },
    "destinations": [
      "Morocco"
    ],
    "country_codes": [
      "MA"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-02-05",
    "ends_on": "2027-02-15",
    "announced_month": null,
    "duration_days": 11,
    "price_from": 1400,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/marokko_(6).jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Morocco Desert Adventure",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:35979908:2027-03-20",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=35979908&vnr=279600",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Ammergau Alps Meditation Trail",
    "title_i18n": {
      "de": "Meditationsweg Ammergauer Alpen"
    },
    "summary": "Five walking stages follow the meditation trail from the Wieskirche to Linderhof Palace during Holy Week. Luggage transfers connect stays in traditional inns and hotels.",
    "description": "Five walking stages follow the meditation trail from the Wieskirche to Linderhof Palace during Holy Week. Luggage transfers connect stays in traditional inns and hotels.",
    "description_i18n": {
      "de": "In der Karwoche führen fünf Wanderetappen auf dem Meditationsweg von der Wieskirche bis Schloss Linderhof. Gepäcktransport verbindet die Übernachtungen in traditionellen Gasthöfen und Hotels."
    },
    "destinations": [
      "Germany"
    ],
    "country_codes": [
      "DE"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-03-20",
    "ends_on": "2027-03-26",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1033,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2750171773.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Ammergau Alps Meditation Trail",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:35991620:2027-04-04",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=35991620&vnr=819219",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Sierra de Aitana Hiking Week",
    "title_i18n": {
      "de": "Wanderwoche Sierra de Aitana"
    },
    "summary": "Mountain guide Sara leads a week of hiking in the Sierra de Aitana. A family-run walking guesthouse hosts the group, with arrival at Alicante Airport.",
    "description": "Mountain guide Sara leads a week of hiking in the Sierra de Aitana. A family-run walking guesthouse hosts the group, with arrival at Alicante Airport.",
    "description_i18n": {
      "de": "Bergführerin Sara begleitet die Wanderwoche in der Sierra de Aitana. Eine familiäre Wanderpension beherbergt die Gruppe; Treffpunkt ist der Flughafen Alicante."
    },
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-04-04",
    "ends_on": "2027-04-11",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1420,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/aitana_september.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Sierra de Aitana Hiking Week",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36031792:2027-04-11",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36031792&vnr=293954",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Spring Hiking at Lake Garda",
    "title_i18n": {
      "de": "Frühlingswandern am Gardasee"
    },
    "summary": "Explore mountain and valley paths around Lake Garda in spring. The group stays in a three-star eco-hotel with half board in a village above the lake.",
    "description": "Explore mountain and valley paths around Lake Garda in spring. The group stays in a three-star eco-hotel with half board in a village above the lake.",
    "description_i18n": {
      "de": "Berg- und Talwanderungen erschließen die Umgebung des Gardasees im Frühling. Die Gruppe wohnt mit Halbpension in einem Drei-Sterne-Ecohotel in einem Dorf oberhalb des Sees."
    },
    "destinations": [
      "Italy"
    ],
    "country_codes": [
      "IT"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-04-11",
    "ends_on": "2027-04-17",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 879,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/gardasee6_(2).jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Spring Hiking at Lake Garda",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36004743:2027-05-02",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36004743&vnr=357251",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Lycian Way Walking Holiday",
    "title_i18n": {
      "de": "Wanderreise Lykischer Weg"
    },
    "summary": "Walk sections of the Lycian Way between the Taurus Mountains and the Aegean with German-speaking local guide Kemal. Family-run guesthouses and opportunities to swim accompany the coastal route.",
    "description": "Walk sections of the Lycian Way between the Taurus Mountains and the Aegean with German-speaking local guide Kemal. Family-run guesthouses and opportunities to swim accompany the coastal route.",
    "description_i18n": {
      "de": "Mit dem deutschsprachigen örtlichen Reiseleiter Kemal geht es auf Abschnitten des Lykischen Wegs zwischen Taurus und Ägäis entlang. Familiäre Pensionen und Bademöglichkeiten ergänzen die Küstenwanderungen."
    },
    "destinations": [
      "Turkey"
    ],
    "country_codes": [
      "TR"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-05-02",
    "ends_on": "2027-05-09",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1259,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2513283797.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Lycian Way Walking Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36011623:2027-05-09",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36011623&vnr=262236",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Attersee Walking Holiday",
    "title_i18n": {
      "de": "Genusswandern am Attersee"
    },
    "summary": "Moderate day walks explore the Attersee area in the Salzkammergut with guide Dirk. The base is a hotel with a small wellness area in Hipping.",
    "description": "Moderate day walks explore the Attersee area in the Salzkammergut with guide Dirk. The base is a hotel with a small wellness area in Hipping.",
    "description_i18n": {
      "de": "Reiseleiter Dirk begleitet moderate Tageswanderungen rund um den Attersee im Salzkammergut. Ausgangspunkt ist ein Hotel mit kleinem Wellnessbereich in Hipping."
    },
    "destinations": [
      "Austria"
    ],
    "country_codes": [
      "AT"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-05-09",
    "ends_on": "2027-05-15",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1198,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2367480125.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Attersee Walking Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:35966270:2027-05-29",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=35966270&vnr=516366",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Northern Sporades Sailing Holiday",
    "title_i18n": {
      "de": "Segeltörn Nördliche Sporaden"
    },
    "summary": "A chartered catamaran with three double cabins explores the Northern Sporades. The operator lists a maximum of six participants and two skippers, with short sailing legs between island stops.",
    "description": "A chartered catamaran with three double cabins explores the Northern Sporades. The operator lists a maximum of six participants and two skippers, with short sailing legs between island stops.",
    "description_i18n": {
      "de": "Ein gecharterter Katamaran mit drei Doppelkabinen führt durch die Nördlichen Sporaden. Der Veranstalter nennt höchstens sechs Teilnehmer und zwei Skipper; kurze Segeletappen verbinden die Inselstopps."
    },
    "destinations": [
      "Greece"
    ],
    "country_codes": [
      "GR"
    ],
    "tour_type": "cruise",
    "audience": "gay_men",
    "starts_on": "2027-05-29",
    "ends_on": "2027-06-05",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1486,
    "currency": "EUR",
    "booking_status": "waitlist",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2405804473.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Northern Sporades Sailing Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36022878:2027-06-03",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36022878&vnr=305621",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Morocco Atlas Trekking Adventure",
    "title_i18n": {
      "de": "Abenteuer Marokko mit Atlas-Trekking"
    },
    "summary": "A five-day trek starts in the Ait Bouguemez valley and explores the M’Goun region, with an optional summit ascent. Time in Marrakech is included before and after the trek.",
    "description": "A five-day trek starts in the Ait Bouguemez valley and explores the M’Goun region, with an optional summit ascent. Time in Marrakech is included before and after the trek.",
    "description_i18n": {
      "de": "Ein fünftägiges Trekking beginnt im Tal Aït Bouguemez und erschließt die Region des M’Goun; die Gipfelbesteigung ist fakultativ. Vor und nach dem Trekking ist Zeit in Marrakesch vorgesehen."
    },
    "destinations": [
      "Morocco"
    ],
    "country_codes": [
      "MA"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-06-03",
    "ends_on": "2027-06-13",
    "announced_month": null,
    "duration_days": 11,
    "price_from": 1098,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/marokko_atlas.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Morocco Atlas Trekking Adventure",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36035399:2027-06-19",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36035399&vnr=592213",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Via Transilvanica Walking Holiday",
    "title_i18n": {
      "de": "Via Transilvanica Rumänien"
    },
    "summary": "Walk selected stages of the Via Transilvanica through Transylvania, starting and finishing in Sibiu. Luggage transfers, guesthouses and regional evening meals support the route.",
    "description": "Walk selected stages of the Via Transilvanica through Transylvania, starting and finishing in Sibiu. Luggage transfers, guesthouses and regional evening meals support the route.",
    "description_i18n": {
      "de": "Ausgewählte Etappen der Via Transilvanica führen durch Siebenbürgen; Start und Ziel ist Sibiu. Gepäcktransport, Gästehäuser und regionale Abendessen begleiten die Wanderroute."
    },
    "destinations": [
      "Romania"
    ],
    "country_codes": [
      "RO"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-06-19",
    "ends_on": "2027-06-26",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1245,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/rumaenien16.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Via Transilvanica Walking Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36040149:2027-06-26",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36040149&vnr=661842",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Estonian Islands Adventure",
    "title_i18n": {
      "de": "Estlands Inselwelt"
    },
    "summary": "Explore Estonia’s islands with kayaking, an island camping stay and sauna, wild swimming and a bog-shoe walk. The programme also includes a brewery tasting on Saaremaa.",
    "description": "Explore Estonia’s islands with kayaking, an island camping stay and sauna, wild swimming and a bog-shoe walk. The programme also includes a brewery tasting on Saaremaa.",
    "description_i18n": {
      "de": "Kajakfahren, Inselzelten mit Sauna, Baden in der Natur und eine Moorschuhwanderung erschließen Estlands Inselwelt. Eine Brauereiverkostung auf Saaremaa gehört ebenfalls zum Programm."
    },
    "destinations": [
      "Estonia"
    ],
    "country_codes": [
      "EE"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-06-26",
    "ends_on": "2027-07-04",
    "announced_month": null,
    "duration_days": 9,
    "price_from": 2040,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_4239928631.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Estonian Islands Adventure",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36014252:2027-07-25",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36014252&vnr=477322",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Berchtesgaden Alps Hiking Week",
    "title_i18n": {
      "de": "Bergwandern Berchtesgadener Alpen"
    },
    "summary": "Mountain walks explore the Berchtesgaden area, with a visit to an ice cave and a boat trip on Königssee. The hotel base has an outdoor pool and a small wellness area.",
    "description": "Mountain walks explore the Berchtesgaden area, with a visit to an ice cave and a boat trip on Königssee. The hotel base has an outdoor pool and a small wellness area.",
    "description_i18n": {
      "de": "Bergwanderungen erschließen das Berchtesgadener Land; eine Eishöhlenbesichtigung und eine Bootsfahrt auf dem Königssee ergänzen das Programm. Das Hotel bietet Außenpool und einen kleinen Wellnessbereich."
    },
    "destinations": [
      "Germany"
    ],
    "country_codes": [
      "DE"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-07-25",
    "ends_on": "2027-07-31",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1166,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/berchtesgaden_(5).jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Berchtesgaden Alps Hiking Week",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36038815:2027-09-04",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36038815&vnr=735629",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Cévennes Active Holiday",
    "title_i18n": {
      "de": "Aktivtour Cevennen Südfrankreich"
    },
    "summary": "Hiking, paddling, cycling and swimming explore the Cévennes and Ardèche region. Accommodation is on a historic mountain farm and in stone houses, with full board; an optional Lyon stop precedes the stay.",
    "description": "Hiking, paddling, cycling and swimming explore the Cévennes and Ardèche region. Accommodation is on a historic mountain farm and in stone houses, with full board; an optional Lyon stop precedes the stay.",
    "description_i18n": {
      "de": "Wandern, Paddeln, Radfahren und Baden erschließen die Cevennen und die Ardèche. Übernachtet wird mit Vollverpflegung auf einem historischen Bergbauernhof und in Steinhäusern; ein vorgeschalteter Lyon-Aufenthalt ist optional."
    },
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-09-04",
    "ends_on": "2027-09-12",
    "announced_month": null,
    "duration_days": 9,
    "price_from": 1349,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/20250627_105522.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Cévennes Active Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36020722:2027-09-06",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36020722&vnr=955063",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Chiemgau Walking Holiday",
    "title_i18n": {
      "de": "Genusswandern im Chiemgau"
    },
    "summary": "Guide Dirk leads moderate mountain day walks in the Chiemgau Alps. The group stays in a former farmhouse converted into a hotel above the Inzell valley.",
    "description": "Guide Dirk leads moderate mountain day walks in the Chiemgau Alps. The group stays in a former farmhouse converted into a hotel above the Inzell valley.",
    "description_i18n": {
      "de": "Reiseleiter Dirk begleitet moderate Tagesbergwanderungen in den Chiemgauer Alpen. Die Gruppe wohnt in einem zum Hotel umgebauten Bauernhof oberhalb des Inzeller Tals."
    },
    "destinations": [
      "Germany"
    ],
    "country_codes": [
      "DE"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-09-06",
    "ends_on": "2027-09-12",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1213,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2806738609(1).jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Chiemgau Walking Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36040651:2027-09-18",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36040651&vnr=212921",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Zagoria Trek",
    "title_i18n": {
      "de": "Zagoria Trek Griechenland"
    },
    "summary": "Trek through the Zagori region and Vikos-Aoos National Park with luggage transfers and small guesthouses. The journey starts and ends in Thessaloniki.",
    "description": "Trek through the Zagori region and Vikos-Aoos National Park with luggage transfers and small guesthouses. The journey starts and ends in Thessaloniki.",
    "description_i18n": {
      "de": "Mit Gepäcktransport und kleinen Pensionsunterkünften geht es durch die Region Zagori und den Vikos-Aoos-Nationalpark. Start und Ziel der Reise ist Thessaloniki."
    },
    "destinations": [
      "Greece"
    ],
    "country_codes": [
      "GR"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-09-18",
    "ends_on": "2027-09-25",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1249,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/frank_siebels.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Zagoria Trek",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36023722:2027-09-18",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36023722&vnr=724263",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Cappadocia Walking Holiday",
    "title_i18n": {
      "de": "Wandern Kappadokien Türkei"
    },
    "summary": "Explore Cappadocia’s volcanic rock formations, cave churches and underground settlements on guided walks with Kemal. An optional balloon flight is offered separately.",
    "description": "Explore Cappadocia’s volcanic rock formations, cave churches and underground settlements on guided walks with Kemal. An optional balloon flight is offered separately.",
    "description_i18n": {
      "de": "Geführte Wanderungen mit Kemal erschließen Kappadokiens vulkanische Felsformationen, Höhlenkirchen und unterirdische Siedlungen. Eine Ballonfahrt ist als fakultatives Angebot vorgesehen."
    },
    "destinations": [
      "Turkey"
    ],
    "country_codes": [
      "TR"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-09-18",
    "ends_on": "2027-09-25",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1400,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2726878005.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Cappadocia Walking Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36022669:2027-10-10",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36022669&vnr=446737",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Angola Discovery Tour",
    "title_i18n": {
      "de": "Rundreise Angola"
    },
    "summary": "A twelve-day journey covers highlights of northern and southern Angola, including Luanda, waterfalls, desert landscapes and Atlantic beaches. Local guiding is accompanied by Florian.",
    "description": "A twelve-day journey covers highlights of northern and southern Angola, including Luanda, waterfalls, desert landscapes and Atlantic beaches. Local guiding is accompanied by Florian.",
    "description_i18n": {
      "de": "Die zwölftägige Rundreise verbindet Höhepunkte Nord- und Südangolas, darunter Luanda, Wasserfälle, Wüstenlandschaften und Atlantikstrände. Zur örtlichen Reiseleitung kommt die Reisebegleitung durch Florian."
    },
    "destinations": [
      "Angola"
    ],
    "country_codes": [
      "AO"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-10-10",
    "ends_on": "2027-10-21",
    "announced_month": null,
    "duration_days": 12,
    "price_from": 4930,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2480423577.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Angola Discovery Tour",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36029061:2027-10-25",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36029061&vnr=408115",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Algarve Walking Holiday",
    "title_i18n": {
      "de": "Genusswandern Algarve"
    },
    "summary": "Moderate walks with guide Dirk explore the Algarve coast and hinterland. The accommodation is a small resort with an outdoor pool.",
    "description": "Moderate walks with guide Dirk explore the Algarve coast and hinterland. The accommodation is a small resort with an outdoor pool.",
    "description_i18n": {
      "de": "Moderate Wanderungen mit Reiseleiter Dirk führen an die Küste und ins Hinterland der Algarve. Übernachtet wird in einem kleinen Resort mit Außenpool."
    },
    "destinations": [
      "Portugal"
    ],
    "country_codes": [
      "PT"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-10-25",
    "ends_on": "2027-10-31",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1499,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2541869657.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Algarve Walking Holiday",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  },
  {
    "source_key": "gay-aktivreisen:36028391:2027-11-21",
    "source_url": "https://www.gay-aktivreisen.de/get_file.php?id=36028391&vnr=893119",
    "alternate_urls": [
      "https://www.gay-aktivreisen.de/"
    ],
    "source_name": "Gay-Aktivreisen",
    "title": "Grazalema and Andalusia Coast Walking Week",
    "title_i18n": {
      "de": "Wanderwoche Grazalema und Küste Andalusien"
    },
    "summary": "A small-group walking week visits the Grazalema mountains, white villages, Ronda and the Atlantic coast. Frank leads the walks, with Florian accompanying the group of up to eight participants.",
    "description": "A small-group walking week visits the Grazalema mountains, white villages, Ronda and the Atlantic coast. Frank leads the walks, with Florian accompanying the group of up to eight participants.",
    "description_i18n": {
      "de": "Die Wanderwoche in kleiner Gruppe führt in die Grazalema-Berge, zu weißen Dörfern, nach Ronda und an die Atlantikküste. Frank leitet die Wanderungen; Florian begleitet die Gruppe mit höchstens acht Teilnehmern."
    },
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "tour_type": "group_trip",
    "audience": "gay_men",
    "starts_on": "2027-11-21",
    "ends_on": "2027-11-28",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1460,
    "currency": "EUR",
    "booking_status": "on_sale",
    "checked_at": "2026-12-16T11:15:00Z",
    "schedule_note": "",
    "published": true,
    "image_url": "https://file2.hpage.com/011550/14/bilder/shutterstock_2788093513.jpg",
    "image_metadata": {
      "kind": "trip",
      "alt": "Grazalema and Andalusia Coast Walking Week",
      "credit": "Gay-Aktivreisen",
      "source_url": "https://www.gay-aktivreisen.de/"
    }
  }
]$gay_aktivreisen$::jsonb);

-- Match against the production event table once; it has no booking-URL index.
analyze _tt_import;
create temporary table _tt_event_candidates on commit drop as
select e.id,e.duplicate_of_id,e.website,e.ticket_url,e.start_date,e.event_type,e.data_source,e.external_id,e.created_at
from public.events e where e.duplicate_of_id is null and (
  e.website in (select raw->>'source_url' from _tt_import)
  or e.ticket_url in (select raw->>'source_url' from _tt_import)
  or (e.data_source='trips-tours' and e.external_id in (select raw->>'source_key' from _tt_import))
);

do $load$
declare
  r record;
  v_event uuid;
  v_org uuid;
  v_country uuid;
  v_domain text;
  v_website text;
  v_slug text;
  v_key text;
begin
  for r in select raw from _tt_import where raw->>'starts_on' is not null loop
    v_key := r.raw->>'source_key';
    v_domain := case r.raw->>'source_name'
      when 'Out Adventures' then 'outadventures.com'
      when 'Queer Connect Travel' then 'queer-connect.travel'
      when 'Pink Alpine' then 'pinkalpine.ch'
      when 'EveryQueer' then 'everyqueer.com'
      else regexp_replace(regexp_replace(r.raw->>'source_url','^https://([^/]+).*','\1'),'^www\.','') end;
    v_website := 'https://' || v_domain || '/';
    select id into v_org from public.organizations where website_domain=v_domain and duplicate_of_id is null order by created_at limit 1;
    if v_org is null then
      v_org := public.org_mint(r.raw->>'source_name',v_website,null,null,null,'organizer',jsonb_build_object('source','trips-tours-import','url',r.raw->>'source_url'),'active');
    end if;
    select e.id into v_event from _tt_event_candidates e where e.duplicate_of_id is null
      and (((e.website=r.raw->>'source_url' or e.ticket_url=r.raw->>'source_url')
        and (e.start_date::date=(r.raw->>'starts_on')::date
          or (e.event_type='cruise' and e.start_date::date between (r.raw->>'starts_on')::date - 1 and (r.raw->>'ends_on')::date)))
        or (e.data_source='trips-tours' and e.external_id=v_key))
      order by e.created_at limit 1;
    if v_event is null then
      select id into v_country from public.countries where code=r.raw->'country_codes'->>0 and duplicate_of_id is null limit 1;
      v_slug := regexp_replace(v_key,'[^a-z0-9]+','-','g');
      insert into public.events (
        slug,title,title_i18n,description,description_i18n,images,event_type,start_date,end_date,country_id,country,
        timezone,website,ticket_url,organizer_name,price_min,currency,
        is_free,is_public,status,review_status,data_source,external_id,field_provenance)
      values (
        v_slug,(r.raw->>'source_name') || ': ' || (r.raw->>'title'),
        jsonb_build_object('de',(r.raw->>'source_name') || ': ' || (r.raw#>>'{title_i18n,de}')),
        r.raw->>'description',r.raw->'description_i18n',array[r.raw->>'image_url'],
        case when r.raw->>'tour_type'='cruise' then 'cruise' else 'tour' end,
        ((r.raw->>'starts_on')::date::timestamp at time zone 'UTC'),
        ((r.raw->>'ends_on')::date::timestamp at time zone 'UTC'),
        v_country,r.raw->'country_codes'->>0,'UTC',r.raw->>'source_url',r.raw->>'source_url',
        r.raw->>'source_name',(r.raw->>'price_from')::numeric,r.raw->>'currency',
        false,true,'active','approved','trips-tours',v_key,
        jsonb_build_object('tour_import',jsonb_build_object('source_url',r.raw->>'source_url','checked_at',r.raw->>'checked_at','date_precision','day'))
      ) returning id into v_event;
      insert into _tt_event_candidates
      select e.id,e.duplicate_of_id,e.website,e.ticket_url,e.start_date,e.event_type,e.data_source,e.external_id,e.created_at
      from public.events e where e.id=v_event;
    end if;
    update _tt_import set event_id=v_event, organization_id=v_org where raw->>'source_key'=v_key;
  end loop;
end
$load$;

insert into public.tour_departures (
  event_id,organization_id,source_key,source_url,alternate_urls,source_name,title,summary,
  destinations,country_codes,tour_type,audience,starts_on,ends_on,duration_days,
  price_from,currency,booking_status,checked_at,schedule_note,published,
  image_url,image_metadata,title_i18n,description,description_i18n)
select i.event_id,i.organization_id,t.source_key,t.source_url,t.alternate_urls,t.source_name,t.title,t.summary,
  t.destinations,t.country_codes,t.tour_type,t.audience,t.starts_on,t.ends_on,t.duration_days,
  t.price_from,t.currency,t.booking_status,t.checked_at,t.schedule_note,t.published,
  t.image_url,t.image_metadata,t.title_i18n,t.description,t.description_i18n
from _tt_import i cross join lateral jsonb_populate_record(null::public.tour_departures,i.raw) t
on conflict(source_key) do nothing;

do $verify$
begin
 if (select count(*) from public.tour_departures t join _tt_import i on i.raw->>'source_key'=t.source_key)<>20
 then raise exception 'Gay-Aktivreisen import incomplete';end if;
 if exists(select 1 from public.tour_departures t join _tt_import i on i.raw->>'source_key'=t.source_key
   where t.event_id is null or t.organization_id is null or not exists
    (select 1 from public.events e where e.id=t.event_id and e.duplicate_of_id is null))
 then raise exception 'Gay-Aktivreisen departure missing canonical event or operator';end if;
end $verify$;
commit;
