begin;
set local lock_timeout='5s';
set local statement_timeout='10min';
-- LGBTQ+ retreats for /events/retreats, stored as tour_departures with
-- tour_type 'retreat' (schema: 99991797700574_retreats_tour_type).
-- Verified facts and independently written summaries:
-- docs/research/retreats-20261219.json, method in retreats-20261219.md.
-- Dated retreats reuse or create an event with event_type 'retreat'; on-request
-- retreats (no fixed dates) have no event, exactly like on-request tours.
-- `organizer` in the payload names the host; it is not a table column and is
-- written to events.organizer_name only.
create temporary table _rt_import (raw jsonb, event_id uuid, organization_id uuid) on commit drop;
insert into _rt_import(raw) select value from jsonb_array_elements($retreats$[
  {
    "source_key": "tombarberyoga:portugal-24th-april-2027:2027-04-24",
    "source_url": "https://www.tombarberyoga.com/portugal-24th-april-2027",
    "source_name": "Tom Barber Yoga",
    "title": "Spring Adventures Retreat",
    "summary": "A week for gay, bi, trans and queer men at Lua Nua guesthouse in rural Alentejo, with daily naked yoga, breathwork and meditation plus coastal hikes and swims at naturist beaches. Alcohol- and substance-free, all meals vegetarian.",
    "destinations": [
      "Portugal"
    ],
    "country_codes": [
      "PT"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-24",
    "ends_on": "2027-04-30",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1800,
    "booking_status": "on_sale",
    "image_url": "https://static1.squarespace.com/static/6707a3ae1ca3dd50760052b6/t/6aedb4e3ec322b61e05689b7/1793963235324/IMG_0312.jpeg?format=1500w",
    "currency": "EUR",
    "alternate_urls": [],
    "organizer": "Tom Barber Yoga",
    "tour_type": "retreat",
    "description": "A week for gay, bi, trans and queer men at Lua Nua guesthouse in rural Alentejo, with daily naked yoga, breathwork and meditation plus coastal hikes and swims at naturist beaches. Alcohol- and substance-free, all meals vegetarian.",
    "schedule_note": "1800 EUR per person in a shared room; double room single occupancy 2,200 EUR. Book by email.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Spring Adventures Retreat",
      "credit": "Tom Barber Yoga",
      "source_url": "https://www.tombarberyoga.com/portugal-24th-april-2027"
    }
  },
  {
    "source_key": "tombarberyoga:portugal-2nd-may-2027:2027-05-02",
    "source_url": "https://www.tombarberyoga.com/portugal-2nd-may-2027",
    "source_name": "Tom Barber Yoga",
    "title": "The Bare Necessities: Naked Yoga + Digital Detox",
    "summary": "A screen-free week for gay, bi, trans and queer men at Lua Nua in Alentejo, combining naked yoga, meditation and breathwork with Atlantic coastal hikes and beach days. Meals are included and devices stay off.",
    "destinations": [
      "Portugal"
    ],
    "country_codes": [
      "PT"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-02",
    "ends_on": "2027-05-08",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1800,
    "booking_status": "on_sale",
    "image_url": "https://static1.squarespace.com/static/6707a3ae1ca3dd50760052b6/t/6aedb5331216f540a5b7224c/1793967088769/ba711464-a541-4490-aec5-5ced9bacb48f.jpeg?format=1500w",
    "currency": "EUR",
    "alternate_urls": [],
    "organizer": "Tom Barber Yoga",
    "tour_type": "retreat",
    "description": "A screen-free week for gay, bi, trans and queer men at Lua Nua in Alentejo, combining naked yoga, meditation and breathwork with Atlantic coastal hikes and beach days. Meals are included and devices stay off.\n\nLocation: Lua Nua Guesthouse, Alentejo.",
    "schedule_note": "1800 EUR per person, shared accommodation. Book by email.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "The Bare Necessities: Naked Yoga + Digital Detox",
      "credit": "Tom Barber Yoga",
      "source_url": "https://www.tombarberyoga.com/portugal-2nd-may-2027"
    }
  },
  {
    "source_key": "tombarberyoga:cornwall-15th-may-2027:2027-05-15",
    "source_url": "https://www.tombarberyoga.com/cornwall-15th-may-2027",
    "source_name": "Tom Barber Yoga",
    "title": "Wild + Free Spring Retreat",
    "summary": "A spring week for gay, bi, trans and queer men at Trenarren House on the south Cornwall coast, with yoga, sauna rituals, breathwork, coastal hikes, sea swimming and a closing cabaret. Meals and accommodation are included.",
    "destinations": [
      "United Kingdom"
    ],
    "country_codes": [
      "GB"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-15",
    "ends_on": "2027-05-21",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1500,
    "booking_status": "on_sale",
    "image_url": "https://static1.squarespace.com/static/6707a3ae1ca3dd50760052b6/t/6aedb567e779522b33ea9278/1780642346011/IMG_1129.jpeg?format=1500w",
    "currency": "GBP",
    "alternate_urls": [],
    "organizer": "Tom Barber Yoga",
    "tour_type": "retreat",
    "description": "A spring week for gay, bi, trans and queer men at Trenarren House on the south Cornwall coast, with yoga, sauna rituals, breathwork, coastal hikes, sea swimming and a closing cabaret. Meals and accommodation are included.",
    "schedule_note": "1500 GBP / 1800 EUR per person. Book by email.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Wild + Free Spring Retreat",
      "credit": "Tom Barber Yoga",
      "source_url": "https://www.tombarberyoga.com/cornwall-15th-may-2027"
    }
  },
  {
    "source_key": "tombarberyoga:france-20th-june-2027:2027-06-20",
    "source_url": "https://www.tombarberyoga.com/france-20th-june-2027",
    "source_name": "Tom Barber Yoga",
    "title": "The Good Life",
    "summary": "A week for gay, bi, trans and queer men at a private farmhouse in rural Ardèche, with daily yoga, meditation, breathwork, hikes, wild swimming and pool time. Shared rooms and vegetarian meals are included; the retreat is alcohol-free.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-06-20",
    "ends_on": "2027-06-26",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1500,
    "booking_status": "on_sale",
    "image_url": "https://static1.squarespace.com/static/6707a3ae1ca3dd50760052b6/t/6afc2d02aef5d40f2b7a83a1/1797322866817/IMG_2049.jpg?format=1500w",
    "currency": "EUR",
    "alternate_urls": [],
    "organizer": "Tom Barber Yoga",
    "tour_type": "retreat",
    "description": "A week for gay, bi, trans and queer men at a private farmhouse in rural Ardèche, with daily yoga, meditation, breathwork, hikes, wild swimming and pool time. Shared rooms and vegetarian meals are included; the retreat is alcohol-free.",
    "schedule_note": "1500 EUR per person, shared accommodation. Book by email.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "The Good Life",
      "credit": "Tom Barber Yoga",
      "source_url": "https://www.tombarberyoga.com/france-20th-june-2027"
    }
  },
  {
    "source_key": "tombarberyoga:cornwall-11th-september-2027:2027-09-11",
    "source_url": "https://www.tombarberyoga.com/cornwall-11th-september-2027",
    "source_name": "Tom Barber Yoga",
    "title": "Wild + Free Summer Retreat",
    "summary": "A late-summer week for gay, bi, trans and queer men at Trenarren House in south Cornwall, with yoga, sauna rituals, breathwork, coastal walks, sea swimming and a cabaret night. Meals and accommodation are included.",
    "destinations": [
      "United Kingdom"
    ],
    "country_codes": [
      "GB"
    ],
    "audience": "gay_men",
    "starts_on": "2027-09-11",
    "ends_on": "2027-09-17",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1500,
    "booking_status": "on_sale",
    "image_url": "https://static1.squarespace.com/static/6707a3ae1ca3dd50760052b6/t/6aedbc35c8e4503c013bfce0/1780642346011/IMG_1129.jpeg?format=1500w",
    "currency": "GBP",
    "alternate_urls": [],
    "organizer": "Tom Barber Yoga",
    "tour_type": "retreat",
    "description": "A late-summer week for gay, bi, trans and queer men at Trenarren House in south Cornwall, with yoga, sauna rituals, breathwork, coastal walks, sea swimming and a cabaret night. Meals and accommodation are included.",
    "schedule_note": "1500 GBP / 1800 EUR per person. Book by email.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Wild + Free Summer Retreat",
      "credit": "Tom Barber Yoga",
      "source_url": "https://www.tombarberyoga.com/cornwall-11th-september-2027"
    }
  },
  {
    "source_key": "tombarberyoga:lithuania-24th-october-2027:2027-10-24",
    "source_url": "https://www.tombarberyoga.com/lithuania-24th-october-2027",
    "source_name": "Tom Barber Yoga",
    "title": "Call of the Wild: A Transformational Healing Arts Retreat",
    "summary": "An eight-day retreat for gay, bi, trans and queer men at Šiaurys Resort in Lithuania's Labanoras Forest, led by Craig Norris and Tom Barber, with Forrest yoga, ceremony, sound bath, a Lithuanian pirtis sauna ritual and forest walks. Open only to people who have been on retreat with Tom or Craig before.",
    "destinations": [
      "Lithuania"
    ],
    "country_codes": [
      "LT"
    ],
    "audience": "gay_men",
    "starts_on": "2027-10-24",
    "ends_on": "2027-10-31",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1700,
    "booking_status": "on_sale",
    "image_url": "https://static1.squarespace.com/static/6707a3ae1ca3dd50760052b6/t/6b2175ab9aee501fb7016a65/1797354923903/Siaurys-53.jpeg?format=1500w",
    "currency": "GBP",
    "alternate_urls": [],
    "organizer": "Tom Barber Yoga",
    "tour_type": "retreat",
    "description": "An eight-day retreat for gay, bi, trans and queer men at Šiaurys Resort in Lithuania's Labanoras Forest, led by Craig Norris and Tom Barber, with Forrest yoga, ceremony, sound bath, a Lithuanian pirtis sauna ritual and forest walks. Open only to people who have been on retreat with Tom or Craig before.",
    "schedule_note": "1700 GBP per person, shared room, includes bus transfers from/to Vilnius. Limited to 25 participants who have attended a retreat with Tom or Craig before.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Call of the Wild: A Transformational Healing Arts Retreat",
      "credit": "Tom Barber Yoga",
      "source_url": "https://www.tombarberyoga.com/lithuania-24th-october-2027"
    }
  },
  {
    "source_key": "riverflowyoga:queernatureretreat:2027-06-18",
    "source_url": "https://www.riverflowyoga.co.uk/queernatureretreat",
    "source_name": "Riverflow Yoga",
    "title": "Queer Nature Retreat",
    "summary": "A small yoga and nature retreat for LGBTQ+ people at Chapel on the Green, a queer-run converted chapel in Glasbury near Hay-on-Wye, Mid Wales. It includes yoga, breathwork, meditation, optional wild swimming, guided nature walks, an evening soirée and full-board vegetarian meals.",
    "destinations": [
      "United Kingdom"
    ],
    "country_codes": [
      "GB"
    ],
    "audience": "mixed",
    "starts_on": "2027-06-18",
    "ends_on": "2027-06-21",
    "announced_month": null,
    "duration_days": 4,
    "price_from": 445,
    "booking_status": "on_sale",
    "image_url": "https://static.wixstatic.com/media/596521_1722478f373348928159a7b461c2891b~mv2.jpg/v1/fill/w_2500,h_1875,al_c/596521_1722478f373348928159a7b461c2891b~mv2.jpg",
    "currency": "GBP",
    "alternate_urls": [
      "https://www.wetravel.com/trips/queer-nature-retreat-june-2026-3-nights-river-flow-yoga-3645601745",
      "https://bookretreats.com/r/4-day-queer-nature-retreat-in-black-mountain-wales"
    ],
    "organizer": "Riverflow Yoga",
    "tour_type": "retreat",
    "description": "A small yoga and nature retreat for LGBTQ+ people at Chapel on the Green, a queer-run converted chapel in Glasbury near Hay-on-Wye, Mid Wales. It includes yoga, breathwork, meditation, optional wild swimming, guided nature walks, an evening soirée and full-board vegetarian meals.",
    "schedule_note": "3-night retreat. From £445 non-residential; residential from £545 (triple room) up to £1,250 single occupancy.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Queer Nature Retreat",
      "credit": "Riverflow Yoga",
      "source_url": "https://www.riverflowyoga.co.uk/queernatureretreat"
    }
  },
  {
    "source_key": "riverflowyoga:queernatureretreat:2027-10-15",
    "source_url": "https://www.riverflowyoga.co.uk/queernatureretreat",
    "source_name": "Riverflow Yoga",
    "title": "Queer Nature Retreat",
    "summary": "A small yoga and nature retreat for LGBTQ+ people at Chapel on the Green, a queer-run converted chapel in Glasbury near Hay-on-Wye, Mid Wales. It includes yoga, breathwork, meditation, optional wild swimming, guided nature walks, an evening soirée and full-board vegetarian meals.",
    "destinations": [
      "United Kingdom"
    ],
    "country_codes": [
      "GB"
    ],
    "audience": "mixed",
    "starts_on": "2027-10-15",
    "ends_on": "2027-10-17",
    "announced_month": null,
    "duration_days": 3,
    "price_from": 330,
    "booking_status": "on_sale",
    "image_url": "https://static.wixstatic.com/media/596521_1722478f373348928159a7b461c2891b~mv2.jpg/v1/fill/w_2500,h_1875,al_c/596521_1722478f373348928159a7b461c2891b~mv2.jpg",
    "currency": "GBP",
    "alternate_urls": [
      "https://www.wetravel.com/trips/queer-nature-retreat-oct-2026-copy-river-flow-yoga-1294485885"
    ],
    "organizer": "Riverflow Yoga",
    "tour_type": "retreat",
    "description": "A small yoga and nature retreat for LGBTQ+ people at Chapel on the Green, a queer-run converted chapel in Glasbury near Hay-on-Wye, Mid Wales. It includes yoga, breathwork, meditation, optional wild swimming, guided nature walks, an evening soirée and full-board vegetarian meals.",
    "schedule_note": "2-night retreat. From £330 non-residential; residential from £400 (triple room) up to £940 single occupancy.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Queer Nature Retreat",
      "credit": "Riverflow Yoga",
      "source_url": "https://www.riverflowyoga.co.uk/queernatureretreat"
    }
  },
  {
    "source_key": "kripalu:express-your-sparkle-surviving-these-times-queer-and-trans-yoga-retreat:2026-12-28",
    "source_url": "https://kripalu.org/experiences/express-your-sparkle-surviving-these-times-queer-and-trans-yoga-retreat",
    "source_name": "Kripalu",
    "title": "Sanctuary: Spiritual Grounding for Queer and Trans Folks",
    "summary": "A New Year retreat at Kripalu for queer and trans people only, led by Jacoby Ballard and Ro Grace, with yoga, creative movement, lovingkindness and other contemplative practices. Meals, daily yoga classes and use of the campus are included; gender-expansive dorms are available.",
    "destinations": [
      "United States"
    ],
    "country_codes": [
      "US"
    ],
    "audience": "mixed",
    "starts_on": "2026-12-28",
    "ends_on": "2027-01-01",
    "announced_month": null,
    "duration_days": 5,
    "price_from": 444,
    "booking_status": "on_sale",
    "image_url": "https://kripalu.org/sites/default/files/styles/wide_900/public/2026-06/Jacoby%20Ballard_Ro%20Grace.jpg?itok=1cXkenH0",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Kripalu",
    "tour_type": "retreat",
    "description": "A New Year retreat at Kripalu for queer and trans people only, led by Jacoby Ballard and Ro Grace, with yoga, creative movement, lovingkindness and other contemplative practices. Meals, daily yoga classes and use of the campus are included; gender-expansive dorms are available.\n\nLocation: Kripalu Center for Yoga & Health, Stockbridge, Massachusetts.",
    "schedule_note": "Tuition $444 per person plus required accommodation (minimum $109 weekday / $129 weekend per night).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Sanctuary: Spiritual Grounding for Queer and Trans Folks",
      "credit": "Kripalu",
      "source_url": "https://kripalu.org/experiences/express-your-sparkle-surviving-these-times-queer-and-trans-yoga-retreat"
    }
  },
  {
    "source_key": "therainbowmen:rainbow-healer:2027-05-18",
    "source_url": "https://therainbowmen.com/rainbow-healer",
    "source_name": "The Rainbow Men",
    "title": "Rainbow Healer – Breathwork Retreat",
    "summary": "A breathwork retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with breathwork ceremonies, yoga and healing sessions led by Tamir, Roy and Ofer.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-18",
    "ends_on": "2027-05-23",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 980,
    "booking_status": "on_sale",
    "image_url": "https://therainbowmen.com/images/healer/rainbow-healer-may-group-hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://therainbowmen.com/calendar",
      "https://terrarosa.org/healer-breathework",
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "RainbowMen",
    "tour_type": "retreat",
    "description": "A breathwork retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with breathwork ceremonies, yoga and healing sessions led by Tamir, Roy and Ofer.",
    "schedule_note": "Hosted by RainbowMen. From €980; early-bird price (€100 off) until 18 Feb 2027. Returning guests 10% off.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Rainbow Healer – Breathwork Retreat",
      "credit": "RainbowMen",
      "source_url": "https://therainbowmen.com/rainbow-healer"
    }
  },
  {
    "source_key": "therainbowmen:rainbow-journey:2027-06-08",
    "source_url": "https://therainbowmen.com/rainbow-journey",
    "source_name": "The Rainbow Men",
    "title": "Rainbow Journey",
    "summary": "RainbowMen's main retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with yoga, bodywork, healing touch, rituals and group activities.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-06-08",
    "ends_on": "2027-06-13",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 980,
    "booking_status": "on_sale",
    "image_url": "https://therainbowmen.com/images/home/home-rainbow-journey-june-card.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://therainbowmen.com/calendar",
      "https://terrarosa.org/rainbow-journey",
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "RainbowMen",
    "tour_type": "retreat",
    "description": "RainbowMen's main retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with yoga, bodywork, healing touch, rituals and group activities.",
    "schedule_note": "Hosted by RainbowMen. From €980; early-bird price (€100 off) until 8 Mar 2027. Returning guests 10% off.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Rainbow Journey",
      "credit": "RainbowMen",
      "source_url": "https://therainbowmen.com/rainbow-journey"
    }
  },
  {
    "source_key": "therainbowmen:rainbow-journey:2027-08-31",
    "source_url": "https://therainbowmen.com/rainbow-journey",
    "source_name": "The Rainbow Men",
    "title": "Rainbow Journey",
    "summary": "RainbowMen's main retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with yoga, bodywork, healing touch, rituals and group activities.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-08-31",
    "ends_on": "2027-09-05",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 980,
    "booking_status": "on_sale",
    "image_url": "https://therainbowmen.com/images/home/home-rainbow-journey-june-card.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://therainbowmen.com/calendar",
      "https://terrarosa.org/rainbow-journey",
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "RainbowMen",
    "tour_type": "retreat",
    "description": "RainbowMen's main retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with yoga, bodywork, healing touch, rituals and group activities.",
    "schedule_note": "Hosted by RainbowMen. From €980; early-bird price (€100 off) until 31 May 2027. Returning guests 10% off.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Rainbow Journey",
      "credit": "RainbowMen",
      "source_url": "https://therainbowmen.com/rainbow-journey"
    }
  },
  {
    "source_key": "therainbowmen:rainbow-healer:2027-10-19",
    "source_url": "https://therainbowmen.com/rainbow-healer",
    "source_name": "The Rainbow Men",
    "title": "Rainbow Healer – Breathwork Retreat",
    "summary": "A breathwork retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with breathwork ceremonies, yoga and healing sessions led by Tamir, Roy and Ofer.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-10-19",
    "ends_on": "2027-10-24",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 980,
    "booking_status": "on_sale",
    "image_url": "https://therainbowmen.com/images/healer/rainbow-healer-may-group-hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://therainbowmen.com/calendar",
      "https://terrarosa.org/healer-breathework",
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "RainbowMen",
    "tour_type": "retreat",
    "description": "A breathwork retreat for gay, bi, trans and queer men at Terra Rosa near Llagostera, about an hour from Barcelona, with breathwork ceremonies, yoga and healing sessions led by Tamir, Roy and Ofer.",
    "schedule_note": "Hosted by RainbowMen. From €980; early-bird price (€100 off) until 19 Jul 2027. Returning guests 10% off.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Rainbow Healer – Breathwork Retreat",
      "credit": "RainbowMen",
      "source_url": "https://therainbowmen.com/rainbow-healer"
    }
  },
  {
    "source_key": "therainbowmen:perugaytrekking:2027-09-15",
    "source_url": "https://therainbowmen.com/perugaytrekking",
    "source_name": "The Rainbow Men",
    "title": "Mountains & Plant Medicine",
    "summary": "A 12-day trip in Peru for gay, bi, trans and queer men starting in Cusco, with the Salkantay trek to Machu Picchu, time in the Sacred Valley and ayahuasca and San Pedro ceremonies, guided by breathwork therapist Ofer.",
    "destinations": [
      "Peru"
    ],
    "country_codes": [
      "PE"
    ],
    "audience": "gay_men",
    "starts_on": "2027-09-15",
    "ends_on": "2027-09-26",
    "announced_month": null,
    "duration_days": 12,
    "price_from": 4250,
    "booking_status": "on_sale",
    "image_url": "https://therainbowmen.com/images/peru/peru-day-2-andes-snowy-peak.jpg",
    "currency": "USD",
    "alternate_urls": [
      "https://therainbowmen.com/calendar"
    ],
    "organizer": "RainbowMen",
    "tour_type": "retreat",
    "description": "A 12-day trip in Peru for gay, bi, trans and queer men starting in Cusco, with the Salkantay trek to Machu Picchu, time in the Sacred Valley and ayahuasca and San Pedro ceremonies, guided by breathwork therapist Ofer.",
    "schedule_note": "Hosted by RainbowMen. 6th edition. $4,250 per person. Includes plant-medicine ceremonies.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Mountains & Plant Medicine",
      "credit": "RainbowMen",
      "source_url": "https://therainbowmen.com/perugaytrekking"
    }
  },
  {
    "source_key": "terra-rosa:eros:2027-05-24",
    "source_url": "https://terrarosa.org/eros",
    "source_name": "Terra Rosa",
    "title": "EROS",
    "summary": "A six-day residential retreat for gay, bi, trans and queer men at Terra Rosa near Barcelona, with consent practice, breathwork, touch and group rituals. Vegetarian meals and shared accommodation are included.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-24",
    "ends_on": "2027-05-29",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1100,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/eros/hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A six-day residential retreat for gay, bi, trans and queer men at Terra Rosa near Barcelona, with consent practice, breathwork, touch and group rituals. Vegetarian meals and shared accommodation are included.",
    "schedule_note": "Pre-sale price per person in a shared 4-5 person room; includes meals and all workshops.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "EROS",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/eros"
    }
  },
  {
    "source_key": "terra-rosa:eros:2027-11-02",
    "source_url": "https://terrarosa.org/eros",
    "source_name": "Terra Rosa",
    "title": "EROS",
    "summary": "A six-day residential retreat for gay, bi, trans and queer men at Terra Rosa near Barcelona, with consent practice, breathwork, touch and group rituals. Vegetarian meals and shared accommodation are included.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-11-02",
    "ends_on": "2027-11-07",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1100,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/eros/hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A six-day residential retreat for gay, bi, trans and queer men at Terra Rosa near Barcelona, with consent practice, breathwork, touch and group rituals. Vegetarian meals and shared accommodation are included.",
    "schedule_note": "Pre-sale price per person in a shared 4-5 person room; includes meals and all workshops.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "EROS",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/eros"
    }
  },
  {
    "source_key": "terra-rosa:glide-bodywork-course:2027-05-31",
    "source_url": "https://terrarosa.org/glide-bodywork-course",
    "source_name": "Terra Rosa",
    "title": "Glide - Bodywork Course",
    "summary": "A six-day massage and consent-based touch training for gay and queer men at Terra Rosa near Barcelona, aimed at personal relationships or professional practice.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-31",
    "ends_on": "2027-06-05",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 980,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/glide/share.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A six-day massage and consent-based touch training for gay and queer men at Terra Rosa near Barcelona, aimed at personal relationships or professional practice.",
    "schedule_note": "Pre-sale price per person in a shared 4-5 person room, 5 nights; €100 early-bird discount if booked 3 months ahead.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Glide - Bodywork Course",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/glide-bodywork-course"
    }
  },
  {
    "source_key": "terra-rosa:glide-bodywork-course:2027-11-09",
    "source_url": "https://terrarosa.org/glide-bodywork-course",
    "source_name": "Terra Rosa",
    "title": "Glide - Bodywork Course",
    "summary": "A six-day massage and consent-based touch training for gay and queer men at Terra Rosa near Barcelona, aimed at personal relationships or professional practice.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-11-09",
    "ends_on": "2027-11-14",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 980,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/glide/share.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A six-day massage and consent-based touch training for gay and queer men at Terra Rosa near Barcelona, aimed at personal relationships or professional practice.",
    "schedule_note": "Pre-sale price per person in a shared 4-5 person room, 5 nights; €100 early-bird discount if booked 3 months ahead.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Glide - Bodywork Course",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/glide-bodywork-course"
    }
  },
  {
    "source_key": "terra-rosa:naked:2027-08-05",
    "source_url": "https://terrarosa.org/naked",
    "source_name": "Terra Rosa",
    "title": "NAKED",
    "summary": "A four-day clothing-optional festival for gay, bi, trans and queer men in the forest at Terra Rosa, with ecstatic dance, yoga and breathwork, touch workshops and an open stage.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-08-05",
    "ends_on": "2027-08-08",
    "announced_month": null,
    "duration_days": 4,
    "price_from": 370,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/festivals/naked.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A four-day clothing-optional festival for gay, bi, trans and queer men in the forest at Terra Rosa, with ecstatic dance, yoga and breathwork, touch workshops and an open stage.",
    "schedule_note": "Festival format; early-bird €100 off the first 30 tickets. Program shown on page is from the 2026 edition.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "NAKED",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/naked"
    }
  },
  {
    "source_key": "terra-rosa:woofwood:2027-07-08",
    "source_url": "https://terrarosa.org/woofwood",
    "source_name": "Terra Rosa",
    "title": "WOOFWOOD",
    "summary": "A four-day festival at Terra Rosa near Barcelona for gay, bi, trans and queer bears, cubs, otters, daddies and the men who love them.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-07-08",
    "ends_on": "2027-07-11",
    "announced_month": null,
    "duration_days": 4,
    "price_from": null,
    "booking_status": "announced",
    "image_url": "https://terrarosa.org/images/festivals/woofwood.jpg",
    "currency": null,
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A four-day festival at Terra Rosa near Barcelona for gay, bi, trans and queer bears, cubs, otters, daddies and the men who love them.",
    "schedule_note": "Registration not yet open; early bird €100 off the first 30 tickets.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "WOOFWOOD",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/woofwood"
    }
  },
  {
    "source_key": "terra-rosa:pluma:2027-07-22",
    "source_url": "https://terrarosa.org/pluma",
    "source_name": "Terra Rosa",
    "title": "PLUMA",
    "summary": "A four-day Spanish-language festival for gay, bi, trans and queer men at Terra Rosa, with workshops, music, art and parties.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-07-22",
    "ends_on": "2027-07-25",
    "announced_month": null,
    "duration_days": 4,
    "price_from": null,
    "booking_status": "announced",
    "image_url": "https://terrarosa.org/images/festivals/pluma.jpg",
    "currency": null,
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A four-day Spanish-language festival for gay, bi, trans and queer men at Terra Rosa, with workshops, music, art and parties.",
    "schedule_note": "Held entirely in Spanish; registration not yet open, prices to be announced.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "PLUMA",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/pluma"
    }
  },
  {
    "source_key": "terra-rosa:queer-ashram:2027-03-27",
    "source_url": "https://terrarosa.org/queer-ashram",
    "source_name": "Terra Rosa",
    "title": "Queer Ashram",
    "summary": "A month-long live-in immersion for LGBTQ+ people at Terra Rosa in Catalonia, combining shared work on the land and in the kitchen with learning and group sessions.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "mixed",
    "starts_on": "2027-03-27",
    "ends_on": "2027-04-26",
    "announced_month": null,
    "duration_days": 31,
    "price_from": 550,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/queer-ashram-work-study/hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A month-long live-in immersion for LGBTQ+ people at Terra Rosa in Catalonia, combining shared work on the land and in the kitchen with learning and group sessions.",
    "schedule_note": "Sliding scale: reduced €550, regular €750, supporter €1,150 for one month; two-week options from €350. Application required.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Queer Ashram",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/queer-ashram"
    }
  },
  {
    "source_key": "terra-rosa:queer-ashram:2027-05-05",
    "source_url": "https://terrarosa.org/queer-ashram",
    "source_name": "Terra Rosa",
    "title": "Queer Ashram",
    "summary": "A month-long live-in immersion for LGBTQ+ people at Terra Rosa in Catalonia, combining shared work on the land and in the kitchen with learning and group sessions.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "mixed",
    "starts_on": "2027-05-05",
    "ends_on": "2027-06-04",
    "announced_month": null,
    "duration_days": 31,
    "price_from": 550,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/queer-ashram-work-study/hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A month-long live-in immersion for LGBTQ+ people at Terra Rosa in Catalonia, combining shared work on the land and in the kitchen with learning and group sessions.",
    "schedule_note": "Sliding scale: reduced €550, regular €750, supporter €1,150 for one month; two-week options from €350. Application required.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Queer Ashram",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/queer-ashram"
    }
  },
  {
    "source_key": "terra-rosa:queer-ashram:2027-06-01",
    "source_url": "https://terrarosa.org/queer-ashram",
    "source_name": "Terra Rosa",
    "title": "Queer Ashram",
    "summary": "A month-long live-in immersion for LGBTQ+ people at Terra Rosa in Catalonia, combining shared work on the land and in the kitchen with learning and group sessions.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "mixed",
    "starts_on": "2027-06-01",
    "ends_on": "2027-06-30",
    "announced_month": null,
    "duration_days": 30,
    "price_from": 550,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/queer-ashram-work-study/hero.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A month-long live-in immersion for LGBTQ+ people at Terra Rosa in Catalonia, combining shared work on the land and in the kitchen with learning and group sessions.",
    "schedule_note": "Sliding scale: reduced €550, regular €750, supporter €1,150 for one month; two-week options from €350. Application required.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Queer Ashram",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/queer-ashram"
    }
  },
  {
    "source_key": "terra-rosa:queer-x-mas:2026-12-22",
    "source_url": "https://terrarosa.org/queer-x-mas",
    "source_name": "Terra Rosa",
    "title": "X-Mas at Terra Rosa",
    "summary": "A six-day queer Christmas retreat at Terra Rosa north of Barcelona, in English and Spanish, with workshops, ceremonies, shared meals and holiday celebrations.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "mixed",
    "starts_on": "2026-12-22",
    "ends_on": "2026-12-27",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 350,
    "booking_status": "on_sale",
    "image_url": "https://terrarosa.org/images/events/xmas-poster-v2.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://terrarosa.org/de/guides/gay-retreats-europe"
    ],
    "organizer": "Terra Rosa",
    "tour_type": "retreat",
    "description": "A six-day queer Christmas retreat at Terra Rosa north of Barcelona, in English and Spanish, with workshops, ceremonies, shared meals and holiday celebrations.",
    "schedule_note": "Sliding scale for the full event (5 nights): €350 / €490 / €650; a Christmas-only option (24–27 Dec) starts at €250. Shared rooms and all meals included.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "X-Mas at Terra Rosa",
      "credit": "Terra Rosa",
      "source_url": "https://terrarosa.org/queer-x-mas"
    }
  },
  {
    "source_key": "retreat-guru:8897-123:2027-03-11",
    "source_url": "https://retreat.guru/events/8897-123/gay-fitness-retreat-costa-rica-march-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Costa Rica for LGBTQ+ Men",
    "summary": "Six days of coached gym training, nutrition and mindset workshops, a yacht day and a waterfall hike for gay and queer men, based at a villa with a private chef in Guanacaste, Costa Rica.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-03-11",
    "ends_on": "2027-03-16",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 4000,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "Six days of coached gym training, nutrition and mindset workshops, a yacht day and a waterfall hike for gay and queer men, based at a villa with a private chef in Guanacaste, Costa Rica.\n\nLocation: Del Coco Beach, Guanacaste Province.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Costa Rica for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-123/gay-fitness-retreat-costa-rica-march-2027"
    }
  },
  {
    "source_key": "retreat-guru:8897-124:2027-07-15",
    "source_url": "https://retreat.guru/events/8897-124/gay-fitness-retreat-costa-rica-july-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Costa Rica for LGBTQ+ Men",
    "summary": "Six days of coached gym training, nutrition and mindset workshops, a yacht day and a waterfall hike for gay and queer men, based at a villa with a private chef in Guanacaste, Costa Rica.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-07-15",
    "ends_on": "2027-07-20",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 4000,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "Six days of coached gym training, nutrition and mindset workshops, a yacht day and a waterfall hike for gay and queer men, based at a villa with a private chef in Guanacaste, Costa Rica.\n\nLocation: Del Coco Beach, Guanacaste Province.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Costa Rica for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-124/gay-fitness-retreat-costa-rica-july-2027"
    }
  },
  {
    "source_key": "retreat-guru:8897-122:2027-03-19",
    "source_url": "https://retreat.guru/events/8897-122/gay-fitness-retreat-in-mexico-playa-del-carmen-for-lgbtq-men-mar-19-24-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Mexico (Playa del Carmen) for LGBTQ+ Men",
    "summary": "A small-group fitness week for gay and queer men in Playa del Carmen, Mexico, with daily coached training, nutrition workshops and group outings, run by Visiting Wrld.",
    "destinations": [
      "Mexico"
    ],
    "country_codes": [
      "MX"
    ],
    "audience": "gay_men",
    "starts_on": "2027-03-19",
    "ends_on": "2027-03-24",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 4000,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "A small-group fitness week for gay and queer men in Playa del Carmen, Mexico, with daily coached training, nutrition workshops and group outings, run by Visiting Wrld.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Mexico (Playa del Carmen) for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-122/gay-fitness-retreat-in-mexico-playa-del-carmen-for-lgbtq-men-mar-19-24-2027"
    }
  },
  {
    "source_key": "retreat-guru:8897-120:2027-05-04",
    "source_url": "https://retreat.guru/events/8897-120/gay-fitness-retreat-in-bali-for-lgbtq-men-may-4-12-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Bali for LGBTQ+ Men",
    "summary": "A nine-day fitness retreat in Bali for gay and queer men, combining daily coached gym sessions and nutrition workshops with group excursions, run by Visiting Wrld.",
    "destinations": [
      "Indonesia"
    ],
    "country_codes": [
      "ID"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-04",
    "ends_on": "2027-05-12",
    "announced_month": null,
    "duration_days": 9,
    "price_from": 4500,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "A nine-day fitness retreat in Bali for gay and queer men, combining daily coached gym sessions and nutrition workshops with group excursions, run by Visiting Wrld.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Bali for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-120/gay-fitness-retreat-in-bali-for-lgbtq-men-may-4-12-2027"
    }
  },
  {
    "source_key": "retreat-guru:8897-121:2027-11-16",
    "source_url": "https://retreat.guru/events/8897-121/gay-fitness-retreat-in-bali-for-lgbtq-men-nov-16-24-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Bali for LGBTQ+ Men",
    "summary": "A nine-day fitness retreat in Bali for gay and queer men, combining daily coached gym sessions and nutrition workshops with group excursions, run by Visiting Wrld.",
    "destinations": [
      "Indonesia"
    ],
    "country_codes": [
      "ID"
    ],
    "audience": "gay_men",
    "starts_on": "2027-11-16",
    "ends_on": "2027-11-24",
    "announced_month": null,
    "duration_days": 9,
    "price_from": 4500,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "A nine-day fitness retreat in Bali for gay and queer men, combining daily coached gym sessions and nutrition workshops with group excursions, run by Visiting Wrld.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Bali for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-121/gay-fitness-retreat-in-bali-for-lgbtq-men-nov-16-24-2027"
    }
  },
  {
    "source_key": "retreat-guru:8897-118:2027-05-17",
    "source_url": "https://retreat.guru/events/8897-118/gay-fitness-retreat-thailand-may-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Thailand (Phuket) for LGBTQ+ Men",
    "summary": "A nine-day fitness retreat in Phuket, Thailand, for gay and queer men, with daily coached training, nutrition workshops and group activities, run by Visiting Wrld.",
    "destinations": [
      "Thailand"
    ],
    "country_codes": [
      "TH"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-17",
    "ends_on": "2027-05-25",
    "announced_month": null,
    "duration_days": 9,
    "price_from": 4500,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "A nine-day fitness retreat in Phuket, Thailand, for gay and queer men, with daily coached training, nutrition workshops and group activities, run by Visiting Wrld.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Thailand (Phuket) for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-118/gay-fitness-retreat-thailand-may-2027"
    }
  },
  {
    "source_key": "retreat-guru:8897-119:2027-11-02",
    "source_url": "https://retreat.guru/events/8897-119/gay-fitness-retreat-in-thailand-phuket-for-lgbtq-men-nov-2-10-2027",
    "source_name": "Retreat Guru",
    "title": "Gay Fitness Retreat in Thailand (Phuket) for LGBTQ+ Men",
    "summary": "A nine-day fitness retreat in Phuket, Thailand, for gay and queer men, with daily coached training, nutrition workshops and group activities, run by Visiting Wrld.",
    "destinations": [
      "Thailand"
    ],
    "country_codes": [
      "TH"
    ],
    "audience": "gay_men",
    "starts_on": "2027-11-02",
    "ends_on": "2027-11-10",
    "announced_month": null,
    "duration_days": 9,
    "price_from": 4500,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/8897/2026/05/visiting-wrld-group-sunset-yacht-1024x682.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Visiting Wrld",
    "tour_type": "retreat",
    "description": "A nine-day fitness retreat in Phuket, Thailand, for gay and queer men, with daily coached training, nutrition workshops and group activities, run by Visiting Wrld.",
    "schedule_note": "Hosted by Visiting Wrld. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Gay Fitness Retreat in Thailand (Phuket) for LGBTQ+ Men",
      "credit": "Visiting Wrld",
      "source_url": "https://retreat.guru/events/8897-119/gay-fitness-retreat-in-thailand-phuket-for-lgbtq-men-nov-2-10-2027"
    }
  },
  {
    "source_key": "retreat-guru:11269-30:2027-04-04",
    "source_url": "https://retreat.guru/events/11269-30/7-day-gay-tantra-sensuality-eros-intimacy-retreat-in-gran-canaria",
    "source_name": "Retreat Guru",
    "title": "7 Day Gay Tantra, Sensuality, Eros & Intimacy Retreat in Gran Canaria",
    "summary": "\"The Path of Ecstasy\", a seven-day Tantra retreat for gay, bi and queer men near Ayagaures on Gran Canaria, led by Tantra teacher Jason King and Armand Tantra.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-04",
    "ends_on": "2027-04-10",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1950,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/11269/2026/03/Yoga-Studio-1024x683.jpg",
    "currency": "EUR",
    "alternate_urls": [
      "https://bookretreats.com/r/7-day-gay-tantra-sensuality-eros-intimacy-retreat-spain"
    ],
    "organizer": "Embodied Eros",
    "tour_type": "retreat",
    "description": "\"The Path of Ecstasy\", a seven-day Tantra retreat for gay, bi and queer men near Ayagaures on Gran Canaria, led by Tantra teacher Jason King and Armand Tantra.",
    "schedule_note": "Hosted by Embodied Eros. Price per person, shared room; single room €2,100.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "7 Day Gay Tantra, Sensuality, Eros & Intimacy Retreat in Gran Canaria",
      "credit": "Embodied Eros",
      "source_url": "https://retreat.guru/events/11269-30/7-day-gay-tantra-sensuality-eros-intimacy-retreat-in-gran-canaria"
    }
  },
  {
    "source_key": "retreat-guru:12741-65:2027-05-15",
    "source_url": "https://retreat.guru/events/12741-65/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador",
    "source_name": "Retreat Guru",
    "title": "8 Day Rainbow Souls: LGBTQ+ Retreat in the Amazon, Ecuador",
    "summary": "An eight-day LGBTQ+ retreat at a private rainforest reserve in Ecuador's Napo province, with breathwork, cacao and temazcal ceremonies, art workshops, jungle hikes and spa time, aimed at gay men and LGBTQ+ couples.",
    "destinations": [
      "Ecuador"
    ],
    "country_codes": [
      "EC"
    ],
    "audience": "mixed",
    "starts_on": "2027-05-15",
    "ends_on": "2027-05-22",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 3999,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/12741/2026/10/tempImageYIzW5M-936x1024.jpg",
    "currency": "USD",
    "alternate_urls": [
      "https://bookretreats.com/r/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador"
    ],
    "organizer": "Hamadryade Retreat",
    "tour_type": "retreat",
    "description": "An eight-day LGBTQ+ retreat at a private rainforest reserve in Ecuador's Napo province, with breathwork, cacao and temazcal ceremonies, art workshops, jungle hikes and spa time, aimed at gay men and LGBTQ+ couples.",
    "schedule_note": "Hosted by Hamadryade Retreat. Lowest listed price per person.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Rainbow Souls: LGBTQ+ Retreat in the Amazon, Ecuador",
      "credit": "Hamadryade Retreat",
      "source_url": "https://retreat.guru/events/12741-65/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador"
    }
  },
  {
    "source_key": "retreat-guru:2686-374:2027-07-26",
    "source_url": "https://retreat.guru/events/2686-374/7-day-ecstasy-sensuality-connection-gay-tantra-holiday-in-spain",
    "source_name": "Retreat Guru",
    "title": "7 Day Ecstasy, Sensuality & Connection Gay Tantra Holiday in Spain",
    "summary": "A seven-day Tantra holiday for gay, bi and queer men at the Terra Rosa LGBTQ+ retreat centre in Catalonia, with Tantric massage, breath and movement sessions plus free time, led by Guillaume of Men's Hearts.",
    "destinations": [
      "Spain"
    ],
    "country_codes": [
      "ES"
    ],
    "audience": "gay_men",
    "starts_on": "2027-07-26",
    "ends_on": "2027-08-01",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1355,
    "booking_status": "on_sale",
    "image_url": "https://secure.retreat.guru/wp-content/uploads/sites/2686/2026/04/1-1024x769.png",
    "currency": "EUR",
    "alternate_urls": [
      "https://bookretreats.com/r/7-day-ecstasy-sensuality-connection-gay-tantra-retreat-spain"
    ],
    "organizer": "Men's Hearts",
    "tour_type": "retreat",
    "description": "A seven-day Tantra holiday for gay, bi and queer men at the Terra Rosa LGBTQ+ retreat centre in Catalonia, with Tantric massage, breath and movement sessions plus free time, led by Guillaume of Men's Hearts.",
    "schedule_note": "Hosted by Men's Hearts. Price per person in a shared room, including accommodation, activities and meals.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "7 Day Ecstasy, Sensuality & Connection Gay Tantra Holiday in Spain",
      "credit": "Men's Hearts",
      "source_url": "https://retreat.guru/events/2686-374/7-day-ecstasy-sensuality-connection-gay-tantra-holiday-in-spain"
    }
  },
  {
    "source_key": "retreatfinder:cinq-sept",
    "source_url": "https://www.retreatfinder.com/centers/cinq-sept.html",
    "source_name": "RetreatFinder",
    "title": "Cinq & Sept",
    "summary": "A gay resort in a 200-year-old mansion in the wine village of Roujan in Languedoc, with suites, a clothing-optional pool and jacuzzi, pool parties, group outings and space for hosted retreats.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": null,
    "ends_on": null,
    "announced_month": null,
    "duration_days": null,
    "price_from": null,
    "booking_status": "on_request",
    "image_url": "https://www.retreatfinder.com/media/cache/logo_share/custom/domain_1/image_files/1688_photo_12604.jpg",
    "currency": null,
    "alternate_urls": [],
    "organizer": "Cinq & Sept",
    "tour_type": "retreat",
    "description": "A gay resort in a 200-year-old mansion in the wine village of Roujan in Languedoc, with suites, a clothing-optional pool and jacuzzi, pool parties, group outings and space for hosted retreats.\n\nLocation: 7 ave Henri Mas, Roujan, Languedoc-Roussillon.",
    "schedule_note": "Hosted by Cinq & Sept. Retreat centre; dates on request.",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "Cinq & Sept",
      "credit": "Cinq & Sept",
      "source_url": "https://www.retreatfinder.com/centers/cinq-sept.html"
    }
  },
  {
    "source_key": "bookretreats:7-day-gaybi-mens-tao-tantra-winter-retreat-in-zipolite-mexico:2027-01-16",
    "source_url": "https://bookretreats.com/r/7-day-gaybi-mens-tao-tantra-winter-retreat-in-zipolite-mexico",
    "source_name": "BookRetreats",
    "title": "7 Day Gay/Bi Men's Tao Tantra Winter Retreat in Zipolite. Mexico",
    "summary": "A week of Taoist Tantra, touch and intimacy practices for gay and bisexual men at Playa Zipolite in Oaxaca, Mexico.",
    "destinations": [
      "Mexico"
    ],
    "country_codes": [
      "MX"
    ],
    "audience": "gay_men",
    "starts_on": "2027-01-16",
    "ends_on": "2027-01-22",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 2490,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/71k/71604/p_2768203/1000_closeup-group-people-sitting-circle-1785614121.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Steven",
    "tour_type": "retreat",
    "description": "A week of Taoist Tantra, touch and intimacy practices for gay and bisexual men at Playa Zipolite in Oaxaca, Mexico.",
    "schedule_note": "Hosted by Steven. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "7 Day Gay/Bi Men's Tao Tantra Winter Retreat in Zipolite. Mexico",
      "credit": "Steven",
      "source_url": "https://bookretreats.com/r/7-day-gaybi-mens-tao-tantra-winter-retreat-in-zipolite-mexico"
    }
  },
  {
    "source_key": "bookretreats:8-day-open-heart-a-gay-mens-yoga-connection-retreat-in-mexico:2027-01-22",
    "source_url": "https://bookretreats.com/r/8-day-open-heart-a-gay-mens-yoga-connection-retreat-in-mexico",
    "source_name": "BookRetreats",
    "title": "8 Day Open Heart A Gay Men's Yoga & Connection Retreat in Mexico",
    "summary": "An eight-day yoga, meditation and dance retreat for gay men of all yoga levels on the beach at San Agustinillo, near Mazunte on Mexico's Pacific coast.",
    "destinations": [
      "Mexico"
    ],
    "country_codes": [
      "MX"
    ],
    "audience": "gay_men",
    "starts_on": "2027-01-22",
    "ends_on": "2027-01-29",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1916,
    "booking_status": "sold_out",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/15k/15848/p_395384/1000_1572521117.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Angelos",
    "tour_type": "retreat",
    "description": "An eight-day yoga, meditation and dance retreat for gay men of all yoga levels on the beach at San Agustinillo, near Mazunte on Mexico's Pacific coast.",
    "schedule_note": "Hosted by Angelos. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Open Heart A Gay Men's Yoga & Connection Retreat in Mexico",
      "credit": "Angelos",
      "source_url": "https://bookretreats.com/r/8-day-open-heart-a-gay-mens-yoga-connection-retreat-in-mexico"
    }
  },
  {
    "source_key": "bookretreats:8-day-find-your-magic-gay-mens-retreat-in-crete-greece-66377:2027-06-05",
    "source_url": "https://bookretreats.com/r/8-day-find-your-magic-gay-mens-retreat-in-crete-greece-66377",
    "source_name": "BookRetreats",
    "title": "8 Day Find Your Magic Gay Men's Retreat in Crete, Greece",
    "summary": "An eight-day reset retreat for gay men on Crete, Greece, mixing group sessions on connection and self-care with time in Crete's nature.",
    "destinations": [
      "Greece"
    ],
    "country_codes": [
      "GR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-06-05",
    "ends_on": "2027-06-12",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1729,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/66k/66377/p_2496830/1000_1754145293.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Rob Sykes",
    "tour_type": "retreat",
    "description": "An eight-day reset retreat for gay men on Crete, Greece, mixing group sessions on connection and self-care with time in Crete's nature.",
    "schedule_note": "Hosted by Rob Sykes. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Find Your Magic Gay Men's Retreat in Crete, Greece",
      "credit": "Rob Sykes",
      "source_url": "https://bookretreats.com/r/8-day-find-your-magic-gay-mens-retreat-in-crete-greece-66377"
    }
  },
  {
    "source_key": "bookretreats:8-day-find-your-magic-gay-mens-retreat-in-crete-greece-66377:2027-09-04",
    "source_url": "https://bookretreats.com/r/8-day-find-your-magic-gay-mens-retreat-in-crete-greece-66377",
    "source_name": "BookRetreats",
    "title": "8 Day Find Your Magic Gay Men's Retreat in Crete, Greece",
    "summary": "An eight-day reset retreat for gay men on Crete, Greece, mixing group sessions on connection and self-care with time in Crete's nature.",
    "destinations": [
      "Greece"
    ],
    "country_codes": [
      "GR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-09-04",
    "ends_on": "2027-09-11",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1729,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/66k/66377/p_2496830/1000_1754145293.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Rob Sykes",
    "tour_type": "retreat",
    "description": "An eight-day reset retreat for gay men on Crete, Greece, mixing group sessions on connection and self-care with time in Crete's nature.",
    "schedule_note": "Hosted by Rob Sykes. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Find Your Magic Gay Men's Retreat in Crete, Greece",
      "credit": "Rob Sykes",
      "source_url": "https://bookretreats.com/r/8-day-find-your-magic-gay-mens-retreat-in-crete-greece-66377"
    }
  },
  {
    "source_key": "bookretreats:7-day-11-lgbtq2-healing-empowerment-jungle-beach-costa-rica",
    "source_url": "https://bookretreats.com/r/7-day-11-lgbtq2-healing-empowerment-jungle-beach-costa-rica",
    "source_name": "BookRetreats",
    "title": "7 Day 1:1 LGBTQ2+ Healing & Empowerment, Jungle-Beach, Costa Rica",
    "summary": "A private one-to-one healing and empowerment week in Costa Rica for gay, bisexual, trans, queer and questioning people, booked on dates of your choice.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "mixed",
    "starts_on": null,
    "ends_on": null,
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1888,
    "booking_status": "on_request",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/73k/73526/p_2801713/1000_1779974240.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Blue",
    "tour_type": "retreat",
    "description": "A private one-to-one healing and empowerment week in Costa Rica for gay, bisexual, trans, queer and questioning people, booked on dates of your choice.",
    "schedule_note": "Hosted by Blue. Private retreat bookable year-round on dates of your choice. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "7 Day 1:1 LGBTQ2+ Healing & Empowerment, Jungle-Beach, Costa Rica",
      "credit": "Blue",
      "source_url": "https://bookretreats.com/r/7-day-11-lgbtq2-healing-empowerment-jungle-beach-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:6-day-gay-naked-touch-yoga-retreat-at-cinq-sept-south-france:2027-04-20",
    "source_url": "https://bookretreats.com/r/6-day-gay-naked-touch-yoga-retreat-at-cinq-sept-south-france",
    "source_name": "BookRetreats",
    "title": "6 Day Gay 'Naked Touch' Yoga Retreat at Cinq & Sept, South France",
    "summary": "A naked yoga and touch retreat for gay men led by Ian Rose at the Cinq & Sept gay resort near Roujan in the south of France.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-20",
    "ends_on": "2027-04-25",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 820,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/29k/29285/p_931468/1000_1641214831.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Cinq & Sept",
    "tour_type": "retreat",
    "description": "A naked yoga and touch retreat for gay men led by Ian Rose at the Cinq & Sept gay resort near Roujan in the south of France.",
    "schedule_note": "Hosted by Cinq & Sept. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Gay 'Naked Touch' Yoga Retreat at Cinq & Sept, South France",
      "credit": "Cinq & Sept",
      "source_url": "https://bookretreats.com/r/6-day-gay-naked-touch-yoga-retreat-at-cinq-sept-south-france"
    }
  },
  {
    "source_key": "bookretreats:3-day-ayahuasca-retreat-for-lgbtqia-community-netherlands:2027-04-16",
    "source_url": "https://bookretreats.com/r/3-day-ayahuasca-retreat-for-lgbtqia-community-netherlands",
    "source_name": "BookRetreats",
    "title": "3 Day Ayahuasca Retreat For LGBTQIA+ Community, Netherlands",
    "summary": "A three-day ayahuasca ceremony retreat near Deventer in the Netherlands, held as a dedicated event for the LGBTQIA+ community.",
    "destinations": [
      "Netherlands"
    ],
    "country_codes": [
      "NL"
    ],
    "audience": "mixed",
    "starts_on": "2027-04-16",
    "ends_on": "2027-04-18",
    "announced_month": null,
    "duration_days": 3,
    "price_from": 694,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/61k/61013/p_2270161/1000_1761687595.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Sanne & Bertrand",
    "tour_type": "retreat",
    "description": "A three-day ayahuasca ceremony retreat near Deventer in the Netherlands, held as a dedicated event for the LGBTQIA+ community.",
    "schedule_note": "Hosted by Sanne & Bertrand. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "3 Day Ayahuasca Retreat For LGBTQIA+ Community, Netherlands",
      "credit": "Sanne & Bertrand",
      "source_url": "https://bookretreats.com/r/3-day-ayahuasca-retreat-for-lgbtqia-community-netherlands"
    }
  },
  {
    "source_key": "bookretreats:8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador:2027-10-02",
    "source_url": "https://bookretreats.com/r/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador",
    "source_name": "BookRetreats",
    "title": "8 Day Rainbow Souls: LGBTQ+ Retreat in the Amazon, Ecuador",
    "summary": "An eight-day LGBTQ+ retreat at a private rainforest reserve near Puerto Misahuallí in Ecuador's Amazon, with breathwork, cacao and temazcal ceremonies, art workshops and jungle hikes, aimed at gay men and LGBTQ+ couples.",
    "destinations": [
      "Ecuador"
    ],
    "country_codes": [
      "EC"
    ],
    "audience": "mixed",
    "starts_on": "2027-10-02",
    "ends_on": "2027-10-09",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 3799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/73k/73859/p_2809794/1000_group-meditation-session-jungle-setting-1791571453.jpg",
    "currency": "USD",
    "alternate_urls": [
      "https://retreat.guru/events/12741-65/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador"
    ],
    "organizer": "Maëva Ullmann",
    "tour_type": "retreat",
    "description": "An eight-day LGBTQ+ retreat at a private rainforest reserve near Puerto Misahuallí in Ecuador's Amazon, with breathwork, cacao and temazcal ceremonies, art workshops and jungle hikes, aimed at gay men and LGBTQ+ couples.",
    "schedule_note": "Hosted by Maëva Ullmann. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Rainbow Souls: LGBTQ+ Retreat in the Amazon, Ecuador",
      "credit": "Maëva Ullmann",
      "source_url": "https://bookretreats.com/r/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador"
    }
  },
  {
    "source_key": "bookretreats:8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador:2028-01-08",
    "source_url": "https://bookretreats.com/r/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador",
    "source_name": "BookRetreats",
    "title": "8 Day Rainbow Souls: LGBTQ+ Retreat in the Amazon, Ecuador",
    "summary": "An eight-day LGBTQ+ retreat at a private rainforest reserve near Puerto Misahuallí in Ecuador's Amazon, with breathwork, cacao and temazcal ceremonies, art workshops and jungle hikes, aimed at gay men and LGBTQ+ couples.",
    "destinations": [
      "Ecuador"
    ],
    "country_codes": [
      "EC"
    ],
    "audience": "mixed",
    "starts_on": "2028-01-08",
    "ends_on": "2028-01-15",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 3799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/73k/73859/p_2809794/1000_group-meditation-session-jungle-setting-1791571453.jpg",
    "currency": "USD",
    "alternate_urls": [
      "https://retreat.guru/events/12741-65/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador"
    ],
    "organizer": "Maëva Ullmann",
    "tour_type": "retreat",
    "description": "An eight-day LGBTQ+ retreat at a private rainforest reserve near Puerto Misahuallí in Ecuador's Amazon, with breathwork, cacao and temazcal ceremonies, art workshops and jungle hikes, aimed at gay men and LGBTQ+ couples.",
    "schedule_note": "Hosted by Maëva Ullmann. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Rainbow Souls: LGBTQ+ Retreat in the Amazon, Ecuador",
      "credit": "Maëva Ullmann",
      "source_url": "https://bookretreats.com/r/8-day-rainbow-souls-lgbtq-retreat-in-the-amazon-ecuador"
    }
  },
  {
    "source_key": "bookretreats:8-days-gay-mens-yoga-retreat-in-salento-puglia-italy:2027-10-10",
    "source_url": "https://bookretreats.com/r/8-days-gay-mens-yoga-retreat-in-salento-puglia-italy",
    "source_name": "BookRetreats",
    "title": "8 Days Gay Men's Yoga Retreat in Salento, Puglia - Italy",
    "summary": "An eight-day yoga and meditation retreat for gay men in Salento, southern Italy, with group trips to places such as Lecce and Gallipoli.",
    "destinations": [
      "Italy"
    ],
    "country_codes": [
      "IT"
    ],
    "audience": "gay_men",
    "starts_on": "2027-10-10",
    "ends_on": "2027-10-17",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1964,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/13k/13079/p_3036914/1000_group-yoga-session-participants-practicing-1797258586.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Angelos Steliou",
    "tour_type": "retreat",
    "description": "An eight-day yoga and meditation retreat for gay men in Salento, southern Italy, with group trips to places such as Lecce and Gallipoli.\n\nLocation: Zollino, Province of Lecce (Salento).",
    "schedule_note": "Hosted by Angelos Steliou. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Days Gay Men's Yoga Retreat in Salento, Puglia - Italy",
      "credit": "Angelos Steliou",
      "source_url": "https://bookretreats.com/r/8-days-gay-mens-yoga-retreat-in-salento-puglia-italy"
    }
  },
  {
    "source_key": "bookretreats:8-day-gay-mens-summer-gathering-in-grete-greece:2027-07-10",
    "source_url": "https://bookretreats.com/r/8-day-gay-mens-summer-gathering-in-grete-greece",
    "source_name": "BookRetreats",
    "title": "8 Day Gay Men's Summer Gathering in Grete, Greece",
    "summary": "The eighth edition of a summer yoga and community week for gay men on Crete, Greece, with yoga, meditation and dance for all levels.",
    "destinations": [
      "Greece"
    ],
    "country_codes": [
      "GR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-07-10",
    "ends_on": "2027-07-17",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1505,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/20k/20277/p_2890504/1000_group-men-arms-raised-celebrating-1791379806.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Angelos Steliou",
    "tour_type": "retreat",
    "description": "The eighth edition of a summer yoga and community week for gay men on Crete, Greece, with yoga, meditation and dance for all levels.",
    "schedule_note": "Hosted by Angelos Steliou. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Gay Men's Summer Gathering in Grete, Greece",
      "credit": "Angelos Steliou",
      "source_url": "https://bookretreats.com/r/8-day-gay-mens-summer-gathering-in-grete-greece"
    }
  },
  {
    "source_key": "bookretreats:4-day-energy-awakening-tantric-massage-gay-retreat-france:2027-02-11",
    "source_url": "https://bookretreats.com/r/4-day-energy-awakening-tantric-massage-gay-retreat-france",
    "source_name": "BookRetreats",
    "title": "4 Day Energy, Awakening & Tantric Massage Gay Retreat, France",
    "summary": "A four-day gay Tantra retreat over Valentine's weekend in Marsaz, southern France, for single and partnered men, focused on touch, massage and how participants love and connect.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-02-11",
    "ends_on": "2027-02-14",
    "announced_month": null,
    "duration_days": 4,
    "price_from": 768,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/74k/74864/p_2962494/1000_outdoor-seating-area-surrounded-trees-1794394966.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Men's Hearts",
    "tour_type": "retreat",
    "description": "A four-day gay Tantra retreat over Valentine's weekend in Marsaz, southern France, for single and partnered men, focused on touch, massage and how participants love and connect.",
    "schedule_note": "Hosted by Men's Hearts. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "4 Day Energy, Awakening & Tantric Massage Gay Retreat, France",
      "credit": "Men's Hearts",
      "source_url": "https://bookretreats.com/r/4-day-energy-awakening-tantric-massage-gay-retreat-france"
    }
  },
  {
    "source_key": "bookretreats:7-day-gay-restorative-retreat-in-gozo-malta:2027-05-30",
    "source_url": "https://bookretreats.com/r/7-day-gay-restorative-retreat-in-gozo-malta",
    "source_name": "BookRetreats",
    "title": "7 Day Gay Restorative Retreat in Gozo, Malta",
    "summary": "A week of restorative yoga for gay men in Qala on the island of Gozo, Malta, with swimming and local food.",
    "destinations": [
      "Malta"
    ],
    "country_codes": [
      "MT"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-30",
    "ends_on": "2027-06-05",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1388,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/76k/76986/p_3000954/1000_sunny-courtyard-pool-surrounded-lounge-1795012832.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Christopher Moffitt",
    "tour_type": "retreat",
    "description": "A week of restorative yoga for gay men in Qala on the island of Gozo, Malta, with swimming and local food.",
    "schedule_note": "Hosted by Christopher Moffitt. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "7 Day Gay Restorative Retreat in Gozo, Malta",
      "credit": "Christopher Moffitt",
      "source_url": "https://bookretreats.com/r/7-day-gay-restorative-retreat-in-gozo-malta"
    }
  },
  {
    "source_key": "bookretreats:8-day-pleasure-sensuality-connection-gay-tantra-holiday-france:2027-08-06",
    "source_url": "https://bookretreats.com/r/8-day-pleasure-sensuality-connection-gay-tantra-holiday-france",
    "source_name": "BookRetreats",
    "title": "8 Day Pleasure, Sensuality & Connection Gay Tantra Holiday France",
    "summary": "An eight-day summer Tantra holiday for gay and queer men near Saint-Martin-de-Londres in the south of France, with conscious touch, massage, movement and pool time.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-08-06",
    "ends_on": "2027-08-13",
    "announced_month": null,
    "duration_days": 8,
    "price_from": 1478,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/76k/76288/p_2921910/1000_5-day-heart-pleasure-tantra-1792600446.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Men's Hearts",
    "tour_type": "retreat",
    "description": "An eight-day summer Tantra holiday for gay and queer men near Saint-Martin-de-Londres in the south of France, with conscious touch, massage, movement and pool time.",
    "schedule_note": "Hosted by Men's Hearts. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "8 Day Pleasure, Sensuality & Connection Gay Tantra Holiday France",
      "credit": "Men's Hearts",
      "source_url": "https://bookretreats.com/r/8-day-pleasure-sensuality-connection-gay-tantra-holiday-france"
    }
  },
  {
    "source_key": "bookretreats:4-day-masculine-brotherhood-ecstasy-gay-tantra-retreat-france:2027-05-14",
    "source_url": "https://bookretreats.com/r/4-day-masculine-brotherhood-ecstasy-gay-tantra-retreat-france",
    "source_name": "BookRetreats",
    "title": "4 Day Masculine, Brotherhood & Ecstasy Gay Tantra Retreat, France",
    "summary": "A four-day gay Tantra retreat near Saint-Martin-de-Londres in southern France on masculine archetypes, sensuality and brotherhood, with conscious touch and Vajra massage.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-14",
    "ends_on": "2027-05-17",
    "announced_month": null,
    "duration_days": 4,
    "price_from": 726,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/75k/75133/p_2871102/1000_1747027626.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Men's Hearts",
    "tour_type": "retreat",
    "description": "A four-day gay Tantra retreat near Saint-Martin-de-Londres in southern France on masculine archetypes, sensuality and brotherhood, with conscious touch and Vajra massage.",
    "schedule_note": "Hosted by Men's Hearts. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "4 Day Masculine, Brotherhood & Ecstasy Gay Tantra Retreat, France",
      "credit": "Men's Hearts",
      "source_url": "https://bookretreats.com/r/4-day-masculine-brotherhood-ecstasy-gay-tantra-retreat-france"
    }
  },
  {
    "source_key": "bookretreats:6-day-gay-learn-massage-retreat-cinq-sept-south-france-29279:2027-04-13",
    "source_url": "https://bookretreats.com/r/6-day-gay-learn-massage-retreat-cinq-sept-south-france-29279",
    "source_name": "BookRetreats",
    "title": "6 Day Gay Learn Massage Retreat - Cinq & Sept, South France",
    "summary": "A massage course for gay men at the Cinq & Sept gay resort near Roujan in southern France, teaching myofascial release and trigger point basics so participants can give a full-body massage.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-13",
    "ends_on": "2027-04-18",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 852,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/29k/29279/p_1304606/1000_1705332442.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Cinq & Sept",
    "tour_type": "retreat",
    "description": "A massage course for gay men at the Cinq & Sept gay resort near Roujan in southern France, teaching myofascial release and trigger point basics so participants can give a full-body massage.",
    "schedule_note": "Hosted by Cinq & Sept. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Gay Learn Massage Retreat - Cinq & Sept, South France",
      "credit": "Cinq & Sept",
      "source_url": "https://bookretreats.com/r/6-day-gay-learn-massage-retreat-cinq-sept-south-france-29279"
    }
  },
  {
    "source_key": "bookretreats:4-day-inner-strength-sensuality-gay-tantra-retreat-in-france:2027-03-26",
    "source_url": "https://bookretreats.com/r/4-day-inner-strength-sensuality-gay-tantra-retreat-in-france",
    "source_name": "BookRetreats",
    "title": "4 Day Inner Strength & Sensuality Gay Tantra Retreat in France",
    "summary": "An Easter weekend gay Tantra retreat in Montbouy, south of Paris, on confidence, desire, sensuality and personal boundaries.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-03-26",
    "ends_on": "2027-03-29",
    "announced_month": null,
    "duration_days": 4,
    "price_from": 806,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/75k/75105/p_2869900/1000_1758880583.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Men's Hearts",
    "tour_type": "retreat",
    "description": "An Easter weekend gay Tantra retreat in Montbouy, south of Paris, on confidence, desire, sensuality and personal boundaries.",
    "schedule_note": "Hosted by Men's Hearts. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "4 Day Inner Strength & Sensuality Gay Tantra Retreat in France",
      "credit": "Men's Hearts",
      "source_url": "https://bookretreats.com/r/4-day-inner-strength-sensuality-gay-tantra-retreat-in-france"
    }
  },
  {
    "source_key": "bookretreats:6-day-gay-tantric-energy-retreat-cinq-sept-france-29283:2027-04-27",
    "source_url": "https://bookretreats.com/r/6-day-gay-tantric-energy-retreat-cinq-sept-france-29283",
    "source_name": "BookRetreats",
    "title": "6 Day Gay Tantric Energy Retreat, Cinq & Sept, France",
    "summary": "An introduction to Tantric energy work for gay men at the Cinq & Sept gay resort in southern France, using yoga, meditation, breath, touch and massage in a naked group setting.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-27",
    "ends_on": "2027-05-02",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 852,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/29k/29283/p_931427/1000_1641214576.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Cinq & Sept",
    "tour_type": "retreat",
    "description": "An introduction to Tantric energy work for gay men at the Cinq & Sept gay resort in southern France, using yoga, meditation, breath, touch and massage in a naked group setting.",
    "schedule_note": "Hosted by Cinq & Sept. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Gay Tantric Energy Retreat, Cinq & Sept, France",
      "credit": "Cinq & Sept",
      "source_url": "https://bookretreats.com/r/6-day-gay-tantric-energy-retreat-cinq-sept-france-29283"
    }
  },
  {
    "source_key": "bookretreats:4-day-aquatic-tantra-flow-sensuality-gay-mens-retreat-france:2027-06-17",
    "source_url": "https://bookretreats.com/r/4-day-aquatic-tantra-flow-sensuality-gay-mens-retreat-france",
    "source_name": "BookRetreats",
    "title": "4 Day Aquatic Tantra, Flow & Sensuality Gay Men's Retreat, France",
    "summary": "A four-day Tantra retreat for gay men in Montbouy, south of Paris, with practices in a heated outdoor pool, conscious touch and dance.",
    "destinations": [
      "France"
    ],
    "country_codes": [
      "FR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-06-17",
    "ends_on": "2027-06-20",
    "announced_month": null,
    "duration_days": 4,
    "price_from": 859,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/76k/76171/p_2917002/1000_charming-riverside-building-lush-greenery-1790440886.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Men's Hearts",
    "tour_type": "retreat",
    "description": "A four-day Tantra retreat for gay men in Montbouy, south of Paris, with practices in a heated outdoor pool, conscious touch and dance.",
    "schedule_note": "Hosted by Men's Hearts. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "4 Day Aquatic Tantra, Flow & Sensuality Gay Men's Retreat, France",
      "credit": "Men's Hearts",
      "source_url": "https://bookretreats.com/r/4-day-aquatic-tantra-flow-sensuality-gay-mens-retreat-france"
    }
  },
  {
    "source_key": "bookretreats:7-day-ignite-krishna-tantra-awakening-retreat-for-men-in-brazil:2027-05-23",
    "source_url": "https://bookretreats.com/r/7-day-ignite-krishna-tantra-awakening-retreat-for-men-in-brazil",
    "source_name": "BookRetreats",
    "title": "7 Day Ignite: KRISHNA! Tantra Awakening Retreat for Men in Brazil",
    "summary": "A seven-day Tantra retreat for men who love men at Maravilha Retreat above Búzios, Brazil, led by DaddyGuru with Brazilian healer Mara Miranda.",
    "destinations": [
      "Brazil"
    ],
    "country_codes": [
      "BR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-05-23",
    "ends_on": "2027-05-29",
    "announced_month": null,
    "duration_days": 7,
    "price_from": 1999,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/77k/77417/p_2986523/1000_1730134815.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A seven-day Tantra retreat for men who love men at Maravilha Retreat above Búzios, Brazil, led by DaddyGuru with Brazilian healer Mara Miranda.",
    "schedule_note": "Hosted by DaddyGuru. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "7 Day Ignite: KRISHNA! Tantra Awakening Retreat for Men in Brazil",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/7-day-ignite-krishna-tantra-awakening-retreat-for-men-in-brazil"
    }
  },
  {
    "source_key": "bookretreats:6-day-living-tantra-mushlove-integration-for-men-in-costa-rica:2026-12-28",
    "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica",
    "source_name": "BookRetreats",
    "title": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
    "summary": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2026-12-28",
    "ends_on": "2027-01-02",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/54k/54280/p_2017473/1000_1684199493.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "schedule_note": "Hosted by DaddyGuru. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:6-day-living-tantra-mushlove-integration-for-men-in-costa-rica:2027-02-10",
    "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica",
    "source_name": "BookRetreats",
    "title": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
    "summary": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-02-10",
    "ends_on": "2027-02-15",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/54k/54280/p_2017473/1000_1684199493.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "schedule_note": "Hosted by DaddyGuru. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:6-day-living-tantra-mushlove-integration-for-men-in-costa-rica:2027-04-21",
    "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica",
    "source_name": "BookRetreats",
    "title": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
    "summary": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-21",
    "ends_on": "2027-04-26",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/54k/54280/p_2017473/1000_1684199493.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "schedule_note": "Hosted by DaddyGuru. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:6-day-living-tantra-mushlove-integration-for-men-in-costa-rica:2027-07-01",
    "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica",
    "source_name": "BookRetreats",
    "title": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
    "summary": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-07-01",
    "ends_on": "2027-07-06",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/54k/54280/p_2017473/1000_1684199493.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "schedule_note": "Hosted by DaddyGuru. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:6-day-living-tantra-mushlove-integration-for-men-in-costa-rica:2027-10-27",
    "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica",
    "source_name": "BookRetreats",
    "title": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
    "summary": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-10-27",
    "ends_on": "2027-11-01",
    "announced_month": null,
    "duration_days": 6,
    "price_from": 1799,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/54k/54280/p_2017473/1000_1684199493.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A clothing-optional, introductory six-day Tantra retreat near Quepos, Costa Rica, for gay, bi and pansexual cis men and trans men who are attracted to men.",
    "schedule_note": "Hosted by DaddyGuru. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "6 Day Living Tantra + MushLove Integration For Men in Costa Rica",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/6-day-living-tantra-mushlove-integration-for-men-in-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:4-day-daddygurus-one-on-one-gay-tantra-retreat-in-costa-rica",
    "source_url": "https://bookretreats.com/r/4-day-daddygurus-one-on-one-gay-tantra-retreat-in-costa-rica",
    "source_name": "BookRetreats",
    "title": "4 Day DaddyGuru's One-On-One Gay Tantra Retreat in Costa Rica",
    "summary": "A private, clothing-optional four-day Tantra programme with DaddyGuru near Quepos, Costa Rica, for gay men, planned after a consultation and booked on dates of your choice.",
    "destinations": [
      "Costa Rica"
    ],
    "country_codes": [
      "CR"
    ],
    "audience": "gay_men",
    "starts_on": null,
    "ends_on": null,
    "announced_month": null,
    "duration_days": 4,
    "price_from": 2499,
    "booking_status": "on_request",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/33k/33361/p_3009742/1000_1678551934.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "DaddyGuru",
    "tour_type": "retreat",
    "description": "A private, clothing-optional four-day Tantra programme with DaddyGuru near Quepos, Costa Rica, for gay men, planned after a consultation and booked on dates of your choice.",
    "schedule_note": "Hosted by DaddyGuru. Private retreat bookable year-round on dates of your choice. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "4 Day DaddyGuru's One-On-One Gay Tantra Retreat in Costa Rica",
      "credit": "DaddyGuru",
      "source_url": "https://bookretreats.com/r/4-day-daddygurus-one-on-one-gay-tantra-retreat-in-costa-rica"
    }
  },
  {
    "source_key": "bookretreats:5-day-the-art-of-intimacy-gay-men-s-retreat-in-athens-greece:2027-04-29",
    "source_url": "https://bookretreats.com/r/5-day-the-art-of-intimacy-gay-men-s-retreat-in-athens-greece",
    "source_name": "BookRetreats",
    "title": "5 Day The Art of Intimacy Gay Men’s Retreat in Athens, Greece",
    "summary": "A five-day intimacy and personal-growth retreat for gay men at a private villa near Athens, with group sessions and visits to the Acropolis and other ancient sites.",
    "destinations": [
      "Greece"
    ],
    "country_codes": [
      "GR"
    ],
    "audience": "gay_men",
    "starts_on": "2027-04-29",
    "ends_on": "2027-05-03",
    "announced_month": null,
    "duration_days": 5,
    "price_from": 1291,
    "booking_status": "on_sale",
    "image_url": "https://bookretreats.com/assets/photo/retreat/0m/36k/36557/p_2864392/1000_three-men-sitting-pool-enjoying-1790170104.jpg",
    "currency": "USD",
    "alternate_urls": [],
    "organizer": "Angelos Steliou",
    "tour_type": "retreat",
    "description": "A five-day intimacy and personal-growth retreat for gay men at a private villa near Athens, with group sessions and visits to the Acropolis and other ancient sites.",
    "schedule_note": "Hosted by Angelos Steliou. Lowest price per person as shown by BookRetreats in USD (converted; the organiser may price in another currency).",
    "checked_at": "2026-12-19T12:00:00Z",
    "published": true,
    "image_metadata": {
      "kind": "trip",
      "alt": "5 Day The Art of Intimacy Gay Men’s Retreat in Athens, Greece",
      "credit": "Angelos Steliou",
      "source_url": "https://bookretreats.com/r/5-day-the-art-of-intimacy-gay-men-s-retreat-in-athens-greece"
    }
  }
]$retreats$::jsonb);

analyze _rt_import;
create temporary table _rt_event_candidates on commit drop as
select e.id,e.duplicate_of_id,e.website,e.ticket_url,e.start_date,e.data_source,e.external_id,e.created_at
from public.events e where e.duplicate_of_id is null and (
  e.website in (select raw->>'source_url' from _rt_import)
  or e.ticket_url in (select raw->>'source_url' from _rt_import)
  or (e.data_source='trips-tours' and e.external_id in (select raw->>'source_key' from _rt_import))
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
  for r in select raw from _rt_import loop
    v_key := r.raw->>'source_key';
    v_domain := regexp_replace(regexp_replace(r.raw->>'source_url','^https://([^/]+).*','\1'),'^www\.','');
    v_website := 'https://' || v_domain || '/';
    select id into v_org from public.organizations where website_domain=v_domain and duplicate_of_id is null order by created_at limit 1;
    if v_org is null then
      v_org := public.org_mint(r.raw->>'source_name',v_website,null,null,null,'organizer',jsonb_build_object('source','retreats-import','url',r.raw->>'source_url'),'active');
    end if;
    v_event := null;
    if r.raw->>'starts_on' is not null then
      select e.id into v_event from _rt_event_candidates e where e.duplicate_of_id is null
        and (((e.website=r.raw->>'source_url' or e.ticket_url=r.raw->>'source_url')
          and e.start_date::date=(r.raw->>'starts_on')::date)
          or (e.data_source='trips-tours' and e.external_id=v_key))
        order by e.created_at limit 1;
      if v_event is null then
        select id into v_country from public.countries where code=r.raw->'country_codes'->>0 and duplicate_of_id is null limit 1;
        v_slug := regexp_replace(lower(v_key),'[^a-z0-9]+','-','g');
        insert into public.events (
          slug,title,description,images,event_type,start_date,end_date,country_id,country,
          timezone,website,ticket_url,organizer_name,price_min,currency,
          is_free,is_public,status,review_status,data_source,external_id,field_provenance)
        values (
          v_slug,r.raw->>'title',r.raw->>'description',
          case when r.raw->>'image_url' is null then '{}'::text[] else array[r.raw->>'image_url'] end,
          'retreat',
          ((r.raw->>'starts_on')::date::timestamp at time zone 'UTC'),
          (coalesce(r.raw->>'ends_on',r.raw->>'starts_on')::date::timestamp at time zone 'UTC'),
          v_country,r.raw->'country_codes'->>0,'UTC',r.raw->>'source_url',r.raw->>'source_url',
          r.raw->>'organizer',(r.raw->>'price_from')::numeric,r.raw->>'currency',
          false,true,'active',
          'approved','trips-tours',v_key,
          jsonb_build_object('tour_import',jsonb_build_object('source_url',r.raw->>'source_url','checked_at',r.raw->>'checked_at','date_precision','day'))
        ) returning id into v_event;
        insert into _rt_event_candidates
        select e.id,e.duplicate_of_id,e.website,e.ticket_url,e.start_date,e.data_source,e.external_id,e.created_at
        from public.events e where e.id=v_event;
      end if;
    end if;
    update _rt_import set event_id=v_event, organization_id=v_org where raw->>'source_key'=v_key;
  end loop;
end
$load$;

insert into public.tour_departures (
  event_id,organization_id,source_key,source_url,alternate_urls,source_name,title,summary,
  destinations,country_codes,tour_type,audience,starts_on,ends_on,announced_month,duration_days,
  price_from,currency,booking_status,checked_at,schedule_note,published,
  image_url,image_metadata,description)
select i.event_id,i.organization_id,t.source_key,t.source_url,t.alternate_urls,t.source_name,t.title,t.summary,
  t.destinations,t.country_codes,t.tour_type,t.audience,t.starts_on,t.ends_on,t.announced_month,t.duration_days,
  t.price_from,t.currency,t.booking_status,t.checked_at,t.schedule_note,t.published,
  t.image_url,t.image_metadata,t.description
from _rt_import i cross join lateral jsonb_populate_record(null::public.tour_departures,i.raw) t
on conflict(source_key) do nothing;

do $verify$
begin
  if (select count(*) from public.tour_departures t join _rt_import i on i.raw->>'source_key'=t.source_key
      where t.tour_type='retreat')<>63
  then raise exception 'retreat import incomplete';end if;
  if exists(select 1 from public.tour_departures t join _rt_import i on i.raw->>'source_key'=t.source_key
    where t.organization_id is null
      or (t.starts_on is not null and (t.event_id is null or not exists
        (select 1 from public.events e where e.id=t.event_id and e.duplicate_of_id is null))))
  then raise exception 'retreat missing canonical event or host';end if;
  if (public.list_tours('{"section":"retreats"}'::jsonb, date '2026-12-19', 50, 0)->>'total')::int < 63
  then raise exception 'list_tours does not return the imported retreats';end if;
  if exists(select 1 from jsonb_array_elements(public.list_tours('{}'::jsonb, date '2026-12-19', 50, 0)->'items') x
            where x->>'tour_type'='retreat')
  then raise exception 'retreats leak into the Tours list';end if;
end $verify$;
commit;
