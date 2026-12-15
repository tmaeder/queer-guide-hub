begin;
set local lock_timeout='5s';
create temporary table _cruise_photos(event_id uuid primary key,image_url text not null,image_metadata jsonb not null,replace_tour_placeholder boolean) on commit drop;
insert into _cruise_photos select event_id,image_url,image_metadata,replace_tour_placeholder from jsonb_to_recordset($cruise_photos$
[
  {
    "event_id": "021a553a-d01c-4447-bc7c-cab785603f75",
    "title": "Lesbians Aboard: Christmas Markets on the Rhine 2027",
    "image_url": "https://img1.wsimg.com/isteam/getty/2161352190/:/cr=t:12.5%25,l:0%25,w:100%25,h:75%25/rs=w:1240,h:620,cg:true",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://lesbiansaboard.com/christmas-river-cruise",
      "credit": "Lesbians Aboard",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "022a1918-a88d-4152-bcb9-d9a886f620e8",
    "title": "Everything To Sea: Flores, Komodo & Padar Clothing Optional Gay Cruise (Jul 2027)",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "02ba7535-b976-49a3-a001-681d5626cfba",
    "title": "Best of Asia Luxury Gay Group Cruise 2028",
    "image_url": "https://static.wixstatic.com/media/a968f8_f426c77bf5b34b838663b485ee1de33a~mv2.jpg/v1/fill/w_2500,h_2187,al_c/a968f8_f426c77bf5b34b838663b485ee1de33a~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/best-of-asia",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "03adf83d-aed1-4928-aa97-bcdc1d3e4bc6",
    "title": "OUTbound: France Christmas Markets All-Gay River Cruise",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2026/04/27H-Christmas-scaled.jpg",
    "image_metadata": {
      "alt": "Christmas Markets of France Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/french-christmas-markets/"
    }
  },
  {
    "event_id": "03e8a069-8a7b-4bdd-948f-2f3e5c6747d6",
    "title": "Sail in Greece: Corfu Ionian Islands All-Gay Gulet Cruise",
    "image_url": "https://happygaytravel.com/cruises/Greece/Corfu/Corfu_Greece_gay_cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Greece/Corfu_Greece_Gay_Cruise.html",
      "credit": "Sail in Greece",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "04047efe-7758-4ea0-ac8c-9b4c015278b4",
    "title": "OUTbound: Amsterdam Pride 2027 Rhine River All-Gay Cruise",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2026/05/27E-Amsterdam-scaled.jpg",
    "image_metadata": {
      "alt": "Amsterdam Pride River Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/amsterdam-pride/"
    }
  },
  {
    "event_id": "04352b6c-3b8d-4fac-9b93-77b20a492c13",
    "title": "Out Adventures: Baja California Cruise Expedition",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2026/09/Baja-California-tour-thumbnail-NEW-V2.jpg.webp",
    "image_metadata": {
      "alt": "Baja California Cruise Expedition",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/baja-california-gay-cruise-expedition/?departure=58239"
    }
  },
  {
    "event_id": "050983c6-2e4d-4b34-8bde-a589f3e6bb95",
    "title": "Out Adventures: Egypt: Nile River Cruise & Cairo",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2020/07/20-08-04-Egypt-tour-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Egypt Nile River Cruise Cairo",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/egypt-nile-river-cruise-cairo/?departure=50730"
    }
  },
  {
    "event_id": "05a7e34b-8547-40c1-ad36-e72fa7707c45",
    "title": "Everything To Sea: The Deluxe Naked Komodo Sail",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-deluxe-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "0885fa28-d3f6-40f9-8c59-03b070e279a3",
    "title": "Greek Isles & Egypt Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Greece_Egypt/Greek_Isles_Egypt_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Greek_Isles_Egypt_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "096c1a1c-cba2-4243-9ba3-29413684198c",
    "title": "Aquafest: Circle Japan",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/49/9-nights-circle-japan-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0a27e4ee-8248-4a9c-acdf-36027ce3c085",
    "title": "Source Journeys: Treasures of Egypt 2027 (Nile cruise)",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/3/35/LuxorHotelsIbnWalidSt.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Egypt",
      "credit": "Roland Unger",
      "source_url": "https://commons.wikimedia.org/wiki/File:LuxorHotelsIbnWalidSt.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0a46055a-c368-475f-be3b-575f2d36441e",
    "title": "Discover Sardinia & Corsica Gay Sailing Cruise (Jun 5)",
    "image_url": "https://happygaytravel.com/tours/Gay_Tours/Sardinia_Sailing/Sardinia_Corsica_gay_sailing_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/tours/Gay_Tours/Sardinia_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0a6966e6-7edd-4e75-8c02-746e00c010b6",
    "title": "Atlantis Amsterdam to Barcelona Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6e/Amsterdam_Photo_2020_Copernicus_Sentinel-2.jpg/960px-Amsterdam_Photo_2020_Copernicus_Sentinel-2.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Amsterdam",
      "credit": "ESA (European Space Agency)",
      "source_url": "https://commons.wikimedia.org/wiki/File:Amsterdam_Photo_2020_Copernicus_Sentinel-2.jpg",
      "license": "Attribution",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0b66491b-6bdb-4568-b813-0c4237d76d4a",
    "title": "20th Anniversary Cruise",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0bf70c15-a740-4fe3-9de6-1197a5f499a7",
    "title": "VACAYA: 2027 Antarctica Cruise",
    "image_url": "https://cdn.myvacaya.com/wp-content/uploads/2026/03/Trip-Tile-Antarctica-2027-1640x856-FB-email-hero.jpg?x30680",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.myvacaya.com/trip/antarctica-cruise-2027/",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0ca709f2-5dfd-4968-9881-48a8d60c4679",
    "title": "Saltyboys: Sicily Aeolian Islands Nude Gay Cruise",
    "image_url": "https://saltyboys.com/wp-content/uploads/2022/09/Eolian-sailing-pic.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/sicily-july-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0cb05554-1683-4dcf-bb61-d7b594d200b0",
    "title": "Kerle.reisen: Amalfi Coast",
    "image_url": "https://static.wixstatic.com/media/7f116c_4f984493ff4b408aa664197e0894eeb5~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_4f984493ff4b408aa664197e0894eeb5~mv2.jpg",
    "image_metadata": {
      "alt": "Amalfi Coast",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/amalfi-gaysegeln"
    }
  },
  {
    "event_id": "0d6ba5e5-155b-44cd-aea1-6a93088f631b",
    "title": "Lesbians Aboard: Spring Fling 2027",
    "image_url": "https://images.pexels.com/photos/15306385/pexels-photo-15306385.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
    "image_metadata": {
      "kind": "destination",
      "location_name": "San Juan",
      "credit": "San Juan",
      "source_url": "https://images.pexels.com/photos/15306385/pexels-photo-15306385.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "0f4a87b9-4902-47fc-a010-ffcafebd1c85",
    "title": "Dorothy Travel: Germany & Austria Danube Christmas Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Danube_Christmas/Danube_Christmas_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Danube_Christmas_Gay_Cruise.html",
      "credit": "Dorothy Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "100b8182-5329-4938-a0a1-591fb1001b82",
    "title": "HE Travel: Egypt Gay Tour & Nile Cruise – Nile in Style",
    "image_url": "https://hetravel.com/wp-content/uploads/2014/07/800x545-NS-nile-in-style-ss-karim.jpg",
    "image_metadata": {
      "alt": "Nile in Style: Gay Egypt Cultural Tour",
      "kind": "trip",
      "credit": "HE Travel",
      "source_url": "https://hetravel.com/tour/gay-travel-egypt-nile-style-gay-egypt-cultural-tour"
    }
  },
  {
    "event_id": "1103f8b4-a18e-4e94-b64a-b3e71fb8bd59",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "110762e5-e4fe-4fac-b22e-bbb944699e5e",
    "title": "BearCruise: Boston to Caribbean Bears & Gay Cruise 2027 (15th Anniversary)",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/boston2sanjuan2027/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "143f695a-99b4-4f20-98eb-1e7299b10357",
    "title": "Pride Sailing Holidays: Sardinia & Corsica Sailing",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/pride-sailing-rainbow-flags-on-deck.jpg",
    "image_metadata": {
      "alt": "Sardinia & Corsica Sailing",
      "kind": "trip",
      "credit": "Pride Sailing Holidays",
      "source_url": "https://www.pridesailingholidays.com/#dates"
    }
  },
  {
    "event_id": "14854242-06aa-4449-95aa-7caccbd708df",
    "title": "Lesbians Aboard: Summer Glow Up 2027",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Athens",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "14d1822d-27c6-486b-a774-8812591c6feb",
    "title": "Spartacus Gay Cruise 2027: Spain & Morocco",
    "image_url": "https://images.unsplash.com/photo-1680537732160-01750bae5217?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQYWxtYSUyMFNwYWluJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcwODU5Mnww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Palma",
      "credit": "Wikimedia Commons",
      "source_url": "https://images.unsplash.com/photo-1680537732160-01750bae5217?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQYWxtYSUyMFNwYWluJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcwODU5Mnww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "1580fa61-c335-4b69-a2e1-307d24f9f84b",
    "title": "Inca & Panama Canal Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Chile/Inca_South_America_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Inca_Panama_Canal_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "15ae7bce-77c2-4b76-9fc3-486e0fb3eb86",
    "title": "Adventure Bears: Eastern Caribbean Bears & Gay Cruise 2027",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "16bb5c98-612f-4ac8-a0a2-421d321ce4c0",
    "title": "Spartacus Gay Cruise 2025: Adriatic & Italy",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Wikimedia Commons",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "16c7d87c-217b-4ff1-8eba-41762babb8be",
    "title": "Brand g Vacations: 2027 Amazon Cruise & Machu Picchu Luxury Tour",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/11/Peru-People-6-1024x683.jpg",
    "image_metadata": {
      "alt": "2027 Amazon Cruise & Machu Picchu Luxury Tour",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-amazon-cruise-machu-picchu-discovery/"
    }
  },
  {
    "event_id": "173c509c-ce2a-4d7d-960b-220352d0ccae",
    "title": "Pride Sailing Holidays: Sardinia & Corsica Sailing",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/pride-sailing-rainbow-flags-on-deck.jpg",
    "image_metadata": {
      "alt": "Sardinia & Corsica Sailing",
      "kind": "trip",
      "credit": "Pride Sailing Holidays",
      "source_url": "https://www.pridesailingholidays.com/#dates"
    }
  },
  {
    "event_id": "1b08e11a-aa60-442a-bbbf-5780318d66f4",
    "title": "Gay, Lesbian & Gay Friendly CRUISE -  MSC SINFONIA",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/42/South_Africa_-_Durban_%2816447412582%29.jpg/1280px-South_Africa_-_Durban_%2816447412582%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Diriye Amey from Locarno, Switzerland",
      "license": "CC BY 2.0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:South_Africa_-_Durban_(16447412582).jpg",
      "location_name": "Durban",
      "license_url": "https://creativecommons.org/licenses/by/2.0"
    }
  },
  {
    "event_id": "1b329aa3-be50-4689-b13b-8ec8c85cf50e",
    "title": "RSVP 2011 Mediterranean Cruise",
    "image_url": "https://img.queer.guide/city-images/c222e82f33bd445d16f91c2ed3e8f9156cb2f502553aed25f693e6a67489cd1b.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Barcelona",
      "credit": "div class=\"fn value\"\na rel=\"nofollow\" class=\"external text\" href=\"https://500px.com/DenisLintner\"Denis Lintner/a/div",
      "source_url": "https://commons.wikimedia.org/wiki/File:Viva_Barcelona_(253684069).jpeg",
      "license": "CC BY 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1c04284a-bd65-49e9-8b58-b2459ab2bd0c",
    "title": "Alaska Cruise",
    "image_url": "https://cdn.queercalendar.app/assets/2026/11/20/d9a101ad-d150-4a8c-91bd-10ba75b990f4.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://qcal.app/event/alaska-cruise-seattle-wa-us",
      "credit": "qcal.app",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1c3f92f9-dd0f-4dff-9aac-4a88344c2ee9",
    "title": "Greek Isles & Turkey Cruise",
    "image_url": "https://img.queer.guide/country-images/8c81256cb63c7dc5abd0760b1e720de933670754e77094fd991686bcf92e2ffb.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Italy",
      "credit": "Giuseppe  Di Maria",
      "source_url": "https://www.pexels.com/@giuseppe-di-maria-163888120",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1c4b0b8e-7df3-4ccf-b2b8-5614f4805519",
    "title": "Pride Sailing Holidays: Sardinia & Corsica Sailing",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/pride-sailing-rainbow-flags-on-deck.jpg",
    "image_metadata": {
      "alt": "Sardinia & Corsica Sailing",
      "kind": "trip",
      "credit": "Pride Sailing Holidays",
      "source_url": "https://www.pridesailingholidays.com/#dates"
    }
  },
  {
    "event_id": "1c55673b-bd3d-47df-868f-42e7a785225b",
    "title": "Croatia Deluxe LGBT Cruise 2028",
    "image_url": "https://static.wixstatic.com/media/a968f8_a87181b5a5c14db9ac73abf71f29bbb2~mv2.jpg/v1/fill/w_2500,h_1875,al_c/a968f8_a87181b5a5c14db9ac73abf71f29bbb2~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/croatia-overview",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1c74e642-817e-46a1-92c4-bec196a81a27",
    "title": "Kerle.reisen: Montenegro",
    "image_url": "https://static.wixstatic.com/media/7f116c_8b56e4843727445e8220adfc78fd2005~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_8b56e4843727445e8220adfc78fd2005~mv2.jpg",
    "image_metadata": {
      "alt": "Montenegro",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/montenegro-gaysegeln"
    }
  },
  {
    "event_id": "1d1404ff-cd74-4b6c-b8c6-6628ee4f1ee7",
    "title": "Out Adventures: Antarctica Gay Expedition",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/Antartica-trip-slider-rev-THUMB.jpg.webp",
    "image_metadata": {
      "alt": "Antarctica Expedition",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/antarctica-gay-expedition/?departure=50443"
    }
  },
  {
    "event_id": "1dd09bf0-5b1e-4a89-97c7-8479f3ff6d79",
    "title": "Virgin Caribbean Gay Bear Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Caribbean_Bear/Virgin_Caribbean_Gay_Bear_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Virgin_Caribbean_Gay_Bear_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1ddf6951-4bfb-4b58-9bbb-f66804fc6e07",
    "title": "Bare Waves Sailing: Istria Croatia Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2025/11/IMG_0151-2-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/cruising-croatia-3-10-july-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1de69f58-4785-4bfb-9ef8-edf49d3eb0b2",
    "title": "Gay 2 Night Cruise aboard Bahamas Celebration!",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1e08877f-e89f-4691-913d-68e383910bf6",
    "title": "Out Adventures: Vietnam & Cambodia: Mekong Gay River Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2023/10/Vietnam-Mekong-tour-thumbnail_updated.jpg.webp",
    "image_metadata": {
      "alt": "Vietnam Cambodia Mekong River Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/vietnam-cambodia-mekong-gay-river-cruise/?departure=48706"
    }
  },
  {
    "event_id": "1eb00a7e-671b-4cd0-84d1-32e5851e2ab3",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Jun 19)",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/gay-sailing-croatia-yacht-at-anchor.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.pridesailingholidays.com/gay-sailing-croatia/",
      "credit": "pridesailingholidays.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1ec99b31-977a-4816-bf2f-ebfa9f933d77",
    "title": "Atlantis Events: Barcelona to Rome Cruise",
    "image_url": "https://media.atlantisevents.com/cdn-cgi/image/width=2048,fit=scale-down,format=auto,onerror=redirect/https://media.atlantisevents.com/media/wp-e3dbbd5e-RL27_SHIP_HEADER.jpeg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.atlantisevents.com/vacation/2027-bcntorom-cruise",
      "credit": "Atlantis Events",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "1f990222-fc35-4060-9c17-4bc8803c7138",
    "title": "BearCruise: Western Europe Bears & Gay Cruise 2028",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/westerneurope2028/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2019f144-0b3b-4c60-8dc3-f4d904793d59",
    "title": "Olivia: 2027 Grand Japan Luxury Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/70/thumbnails/2027Japan_Thumbnail_4_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2027-grand-japan-luxury-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "205ff8e0-e2a8-4a0c-aca5-0e37f019f41e",
    "title": "Big Gay Cruise: 4 Nights Bahamas Wonder 2027",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/4-nights-bahamas-wonder-2027/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2071d791-e565-4f85-b737-1bd66073c6c8",
    "title": "Brand g Vacations: 2027 Cambodia, Vietnam and Mekong Symphony River Cruise II",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2016/02/Angkor_Thom_Front_Gate_in_Cambodia.jpg",
    "image_metadata": {
      "alt": "2027 Cambodia, Vietnam and Mekong Symphony River Cruise II",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-vietnam-cambodia-mekong-symphony-river-cruise-ii/"
    }
  },
  {
    "event_id": "212194b3-6c42-439d-a381-b5777b8e0790",
    "title": "HUSTLE & SALSA DANCE CRUISE 2016",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "214e6a71-9b6f-4b91-8ba5-c68085cf75c5",
    "title": "Brand g Vacations: 2027 Egypt and the Nile",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2025/09/Photo-Apr-02-2025-9-34-53-AM-1024x768.jpg",
    "image_metadata": {
      "alt": "2027 Egypt and the Nile",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-enchanting-egypt/"
    }
  },
  {
    "event_id": "225b94e7-d18b-44b5-acb6-811a3f774f1a",
    "title": "MyBearCruise: Sitges Gay Bear Cruise from Athens to Barcelona",
    "image_url": "https://img1.wsimg.com/isteam/ip/2206b45c-03b3-4ed8-b7d1-2183fb3a0b06/sitges%20bear%202027%20athens.png/:/rs=w:1240,h:620,cg:true,m/cr=w:1240,h:620",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://mybearcruise.com/sitges-bear-cruise",
      "credit": "MyBearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "22daf61d-35b9-437e-a40d-d7fd7bb1a168",
    "title": "Aquafest: Antarctica Explorer",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/43/13-nights-antarctica-explorer-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "23e58cf3-f7ab-4c8b-9bc5-4bdf7a98f9c7",
    "title": "Saltyboys: Croatia Istria Au Naturel Nude Gay Sailing Cruise",
    "image_url": "https://saltyboys.com/wp-content/uploads/2019/07/Schermafbeelding-2024-11-18-om-21.04.35.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/croatia-august-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "246ae4e8-b2ae-447f-991b-265221455ae3",
    "title": "LezXscape Cruise",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2563d060-b7a8-4153-be6d-d20190c979c0",
    "title": "Concierge Travel: Adriatic Luxury Cruise Dubrovnik to Venice",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Dubrovnik/Dubrovnik_Venice_Luxury_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Dubrovnik_Venice_Luxury_Gay_Cruise.html",
      "credit": "Concierge Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2669e117-8051-46ce-9594-d611cf6e09b2",
    "title": "Monobrow Gay Tours: Greek Isles Ultra Luxury Gay Catamaran Cruise (Jun 11)",
    "image_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Ultra/Greek_Isles_Ultra_Luxury_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Ultra_Luxury_Gay_Catamaran_Cruise.html",
      "credit": "Monobrow Gay Tours",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "284d17dc-8447-49b0-b8f7-84f37c4efe57",
    "title": "Thailand Phuket Gay Pride Sailing Holidays (Apr 17)",
    "image_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Phuket",
      "credit": "Phuket",
      "source_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "298c1c0a-9f76-4b0a-97b8-ccd67c635f78",
    "title": "Independence Caribbean Cruise",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "29e6953d-7c9c-4dbc-acfa-5f2c5f92facf",
    "title": "Brand g Vacations: 2027 Cambodia, Vietnam and Mekong Symphony River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2023/03/trips-vietnam-1024x629.jpg",
    "image_metadata": {
      "alt": "2027 Cambodia, Vietnam and Mekong Symphony River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-cambodia-vietnam-and-mekong-symphony-river-cruise/"
    }
  },
  {
    "event_id": "2a426d38-0872-4070-8c9e-8c6a33aca9d7",
    "title": "Cruising Bears: Tahiti to Fiji – South Pacific Gay & Bears Cruise",
    "image_url": "https://happygaytravel.com/cruises/BearCruise/Tahiti_Fiji/Tahiti_Fiji_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/BearCruise/Tahiti_Fiji_Gay_Bears_Cruise.html",
      "credit": "Cruising Bears",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2a78cd5e-a186-4655-ac53-8c65088781a8",
    "title": "Brand g Vacations: 2028 Bucharest to Budapest Danube River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/10/Budapest-hero-blue-scaled-1024x365.jpg",
    "image_metadata": {
      "alt": "2028 Bucharest to Budapest Danube River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-bucharest-budapest-danube-river-cruise/"
    }
  },
  {
    "event_id": "2aee0309-24b4-475f-b1da-943c38c5a473",
    "title": "Adventure Bears: Mediterranean Bears Cruise, Barcelona to Rome",
    "image_url": "https://img.queer.guide/city-images/c222e82f33bd445d16f91c2ed3e8f9156cb2f502553aed25f693e6a67489cd1b.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Barcelona",
      "credit": "div class=\"fn value\"\na rel=\"nofollow\" class=\"external text\" href=\"https://500px.com/DenisLintner\"Denis Lintner/a/div",
      "source_url": "https://commons.wikimedia.org/wiki/File:Viva_Barcelona_(253684069).jpeg",
      "license": "CC BY 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2b2af4ba-a7e3-45d6-9a9a-55929aed82d8",
    "title": "Ionian Greek Islands Pride Sailing Holidays (Aug 28)",
    "image_url": "https://happygaytravel.com/cruises/PrideSailing/Ionian/Ionian_Greece_Pride_Sailing_Holidays.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/PrideSailing/Ionian_Greece_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2b65765f-de10-41d2-b043-74309795293a",
    "title": "Luxaro Travel: Gay SZN Cruise 2027",
    "image_url": "https://assets.simpleviewinc.com/simpleview/image/upload/c_limit,w_600/f_auto/crm/miamifl/LGBTQ_men_on_dock_looking_at_cruise_ship_iStock_1492643589_1440x900_3405B5F0-F0AF-097F-3E28096E602C453A_3406513d-e24a-f1cc-bd4a6a108306cc7e.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.miamiandbeaches.com/event/gay-szn-cruise-2027-freedom-of-the-seas/41010",
      "credit": "Luxaro Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2d6650b1-58af-4eae-aabc-0d9aabf3f035",
    "title": "Bare Waves Sailing: Mexico Sea of Cortez Yoga Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/05/WhatsApp-Image-2026-05-13-at-22.40.17.jpeg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/gay-mexico-yoga-and-sailing-13-20-february-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "2ed49372-09f2-46bf-ba2d-ef511a6d7755",
    "title": "Out Adventures: Iceland: Gay Cruise & Expedition",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2025/11/Iceland-tour-thumbnail-NEW-V2.jpeg.webp",
    "image_metadata": {
      "alt": "Iceland Cruise Expedition",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/iceland-gay-cruise-expedition/?departure=50341"
    }
  },
  {
    "event_id": "2eee0af7-3753-463a-808c-673bb68fe181",
    "title": "Athens Greece Gay Sailing Cruise (Myrtoan Sea) – Jun 12",
    "image_url": "https://happygaytravel.com/cruises/Bare/Athens/Athens_Greece_Gay_Sailing_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bare/Athens_Greece_Gay_Sailing_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "302e065f-e1c3-4d8e-ad8a-51522e6ff547",
    "title": "Norwegian Fjords & Iceland Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Norway_Iceland/Norwegian_Fjords_Iceland_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Norway_Iceland_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "30d0c96b-1a70-4f2a-a45d-56916e9876fc",
    "title": "Dorothy Travel: Burgundy & Provence France Culinary Cruise",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/France/Delicious_Decadense_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Burgundy_Provence_Gay_Cruise.html",
      "credit": "Dorothy Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "31d55d50-702c-4a5d-adf1-4b091d091320",
    "title": "Ireland & England Gay Group Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Ireland/Ireland_England_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Ireland_England_Gay_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "32cdd5eb-7c93-4869-9957-93608a6bbcc1",
    "title": "Everything To Sea: Flores Indonesia 7 Days Deluxe Gay Cruise (Oct 2027)",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Komodo_Gay_Cruise/Flores_Padar_Deluxe_Nude_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Indonesia_gay_cruise.html",
      "credit": "Everything To Sea",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "338abbba-de95-4f27-a2c9-e82ad25d7654",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Jun 5)",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/gay-sailing-croatia-yacht-at-anchor.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.pridesailingholidays.com/gay-sailing-croatia/",
      "credit": "pridesailingholidays.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "35fdc4a1-4ecb-4dff-9a83-91fcac440387",
    "title": "Brand g Vacations: 2027 Amazon Cruise & Machu Picchu Luxury Tour II",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2017/03/DSC6904-4-1024x683.jpg",
    "image_metadata": {
      "alt": "2027 Amazon Cruise & Machu Picchu Luxury Tour II",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-amazon-cruise-machu-picchu-expedition/"
    }
  },
  {
    "event_id": "362f7c37-10d5-4bee-8e6d-5a5b323717be",
    "title": "DNR Travel: Boston Sea Party – Bermuda Gay Group Cruise",
    "image_url": "https://www.dnrtravel.com/wp-content/uploads/2019/04/peter-hansen-455710-unsplash-crop-edit-1024x568.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.dnrtravel.com/itinerary/boston-sea-party-2028/",
      "credit": "DNR Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "36f86729-cbc4-4add-a30c-a740376cdc32",
    "title": "Atlantis Events: Legendary Greek Isles Cruise",
    "image_url": "https://media.atlantisevents.com/cdn-cgi/image/width=2048,fit=scale-down,format=auto,onerror=redirect/https://media.atlantisevents.com/media/wp-0d3f5f5c-sc27-header-guys.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.atlantisevents.com/vacation/2027-greekisles",
      "credit": "Atlantis Events",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "376d2558-7340-4cae-b605-53497272f2f1",
    "title": "Alaska Luxury Gay Group Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Alaska_Explora/Alaska_Luxury_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Alaska_Luxury_Gay_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "38481c81-0ec9-4fd1-a6b4-39a2033c58c4",
    "title": "Coda: Sea Cloud Canary Islands Luxury Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Coda/Sea_Cloud_Canary/Sea_Cloud_Canary_Islands_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Coda/Sea_Cloud_Canary_Islands_Gay_Cruise.html",
      "credit": "Coda",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "390a6536-407d-465d-a1d4-c6986abb4470",
    "title": "Everything To Sea: Flores, Komodo & Padar Clothing Optional Gay Cruise (Jul 2028)",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Gay_Cruise/Flores_Komodo_Padar_Nude_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Komodo_Gay_Cruise.html",
      "credit": "Everything To Sea",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3a2ba533-89e0-4f1e-8177-c5b3ef3d0622",
    "title": "Source Journeys: Mediterranean Nights – Lisbon to Barcelona",
    "image_url": "https://img.queer.guide/country-images/ed3396cdd13611a0cdf40607cc6eeb2dfb177063a4f34751cb41009e9046ae8d.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Portugal",
      "credit": "a href=\"//commons.wikimedia.org/wiki/User:Barcex\" title=\"User:Barcex\"Barcex/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:Madrid_Gay_Pride_2026_-_Parade_-_260704_202756.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3b60b121-65ae-4830-a0b1-3181e91b30c8",
    "title": "Gay Sailing Cruise Mykonos",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3b9aee8f-5e36-4daf-93ce-6579dbe671a1",
    "title": "Big Gay Cruise: 7 Nights Eastern Caribbean",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3c47630d-ecb3-44af-9a03-32855bef3f9e",
    "title": "HE Travel: Galápagos Gay Cruise & Wildlife Tour",
    "image_url": "https://hetravel.com/wp-content/uploads/2016/07/800x545-gx-glapagos-multisport-group-photo.jpg",
    "image_metadata": {
      "alt": "Gay Galapagos Multisport Adventure",
      "kind": "trip",
      "credit": "HE Travel",
      "source_url": "https://hetravel.com/tour/gay-travel-galapagos-islands-gay-cruise"
    }
  },
  {
    "event_id": "3c8c2e6d-8bcc-406d-947c-993150bf62f1",
    "title": "Aquafest: Christmas Markets Danube",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/59/7-nights-christmas-markets-danube-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3c8c5f18-ddd4-4c83-b528-9700483467c0",
    "title": "Travelgay: Sanremo Music Festival 2027 Gay Group Cruise",
    "image_url": "https://www.travelgay.it/images/offerte/1620ed757ab722b027db7287870b32ca8992e0e8052db2e483ffd81b6e3c287e.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelgay.it/offerta-viaggi-gay-1491-crociera-di-sanremo-costa-toscana-crociera-di-gruppo-friendly.asp",
      "credit": "Travelgay",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3cf77262-0a6f-4480-b93f-4412f54440cb",
    "title": "OUTbound: Magic of Colombia All-Gay River Cruise 2027",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2025/07/27A-Colombia-scaled.jpg",
    "image_metadata": {
      "alt": "Magic of Colombia",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/magic-of-colombia/"
    }
  },
  {
    "event_id": "3d65489f-afa9-43c3-8b37-a9be910e7809",
    "title": "MyBearCruise: Mediterranean Gay & Bears Cruise 2027",
    "image_url": "https://images.unsplash.com/photo-1641758140558-ee487bb94c0e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaXJhZXVzJTIwR3JlZWNlJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcwOTY5MXww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Piraeus",
      "credit": "Piraeus",
      "source_url": "https://images.unsplash.com/photo-1641758140558-ee487bb94c0e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaXJhZXVzJTIwR3JlZWNlJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcwOTY5MXww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3e834644-3c40-44d4-8560-9e2bfc8d50c3",
    "title": "London to Copenhagen Luxury LGBT Cruise 2028",
    "image_url": "https://static.wixstatic.com/media/a968f8_fea7bd7618c64cd48c0591fc957d452b~mv2.jpg/v1/fill/w_1920,h_1080,al_c/a968f8_fea7bd7618c64cd48c0591fc957d452b~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/london-cruise",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3f6eaa14-f7dd-4aab-b3ce-3fb868889f71",
    "title": "Zoom Vacations: Egypt Luxury Gay Tour & Nile River Cruise",
    "image_url": "https://zoomvacations.com/wp-content/uploads/2023/04/Zoom-Egypt-cover1-580x420.jpg",
    "image_metadata": {
      "alt": "Egypt",
      "kind": "trip",
      "credit": "Zoom Vacations",
      "source_url": "https://zoomvacations.com/tours/egypt/"
    }
  },
  {
    "event_id": "3fdfe1d2-54d6-46b3-9b80-735e441b8851",
    "title": "Aquafest: Best of Scandinavia",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/50/13-nights-best-of-scandinavia-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "3fff1d59-b4a6-4b0b-a610-fd37eb29dc59",
    "title": "Out Adventures: Scotland Highlands Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2024/09/Scotland-tour-thumbnail.jpg.webp",
    "image_metadata": {
      "alt": "Scotland Highlands Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/scotland-highlands-gay-cruise/?departure=58286"
    }
  },
  {
    "event_id": "400638b9-2914-4013-869a-4843b0fd7a2e",
    "title": "GaySail: Thailand Nude Gay Sailing Cruise",
    "image_url": "https://images.unsplash.com/photo-1732120969237-cf9a3234b9df?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHw0fHxQYXRvbmclMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3OTE4NjY3MjZ8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Patong",
      "credit": "Patong",
      "source_url": "https://images.unsplash.com/photo-1732120969237-cf9a3234b9df?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHw0fHxQYXRvbmclMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3OTE4NjY3MjZ8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "40f915e7-333c-415a-80da-6125d523e44d",
    "title": "IBC Balcony Bears Bash Cruise",
    "image_url": "https://cdn.queercalendar.app/assets/2026/07/05/46228fe7-6d44-47b1-a5ec-ce2880e3e5ad.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://qcal.app/event/ibc-balcony-bears-bash-cruise-los-angeles-ca-us",
      "credit": "qcal.app",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "411d8b64-ec24-4ded-921a-150bb55789db",
    "title": "Aquafest: Castles Along the Rhine",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/58/7-nights-castles-along-rhine-cruise",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "412b2a1c-b2e2-4c3e-a982-6fd2cdb1ee1c",
    "title": "Baltic Luxury Cruise Copenhagen to Stockholm 2028",
    "image_url": "https://static.wixstatic.com/media/a968f8_845311214f0446d8a75e7d82b3a5fecb~mv2.jpg/v1/fill/w_1744,h_853,al_c/a968f8_845311214f0446d8a75e7d82b3a5fecb~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/copenhagen-cruise",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "41916a0b-0e63-4b07-af58-f004cb48262b",
    "title": "Kerle.reisen: Dalmatia",
    "image_url": "https://static.wixstatic.com/media/7f116c_85d65615606c401ab894ae9b9261cd96~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_85d65615606c401ab894ae9b9261cd96~mv2.jpg",
    "image_metadata": {
      "alt": "Dalmatia",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/dalmatien-gaysegeln"
    }
  },
  {
    "event_id": "41d0fa79-c215-4518-97ba-d64e13a2e4be",
    "title": "Brand g Vacations: 2028 Amazon Cruise & Machu Picchu Discovery I",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2017/03/DSC6904-4-1024x683.jpg",
    "image_metadata": {
      "alt": "2028 Amazon Cruise & Machu Picchu Discovery I",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-amazon-cruise-machu-picchu-discovery-i/"
    }
  },
  {
    "event_id": "41e176a0-073b-495c-80e8-713a3b7b9bfa",
    "title": "BEARS AT SEA: The Mayan Adventure",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "41e4f3ed-56d8-4b30-98b3-56ef3ed2eb9f",
    "title": "Daddy Cruises: New Orleans Mardi Gras Caribbean Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Mardi_Gras/New_Orleans_Mardi_Gras_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Mardi_Gras_Caribbean_Gay_Daddy_Cruise.html",
      "credit": "Daddy Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "422a15fa-e577-46bc-a63e-95bce3917e31",
    "title": "Kerle.reisen: Ionian Sea",
    "image_url": "https://static.wixstatic.com/media/7f116c_0fc7a9dcac4a4e72aa7eb16c8a7f1377~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_0fc7a9dcac4a4e72aa7eb16c8a7f1377~mv2.jpg",
    "image_metadata": {
      "alt": "Ionian Sea",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/ionisches-meer-gaysegeln"
    }
  },
  {
    "event_id": "422de1f5-3343-40d3-8c2b-4ed401a409e8",
    "title": "Bare Waves Sailing: St. Maarten Caribbean Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/07/WhatsApp-Image-2026-08-06-at-11.33.08-scaled.jpeg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/sinner-or-saint-martin-sailing-20-27-march-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "428f6724-4f69-4b76-93b9-25bf342e3840",
    "title": "Lesbian, Gay, Bisexual, Transgender Cruise",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "428f9fd8-c8f1-473f-8993-cb4d198b83fa",
    "title": "Discover Croatia Gay Sailing Cruise (Oct 2)",
    "image_url": "https://happygaytravel.com/tours/Gay_Tours/Croatia_Gay_Sailing/Discover_Croatia_Gay_Sailing_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/tours/Gay_Tours/Croatia_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "42a162b2-6306-43da-88dd-7bae82c0d471",
    "title": "Castro Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2b/NYC_Downtown_Manhattan_Skyline_seen_from_Paulus_Hook_2019-12-20_IMG_7347_FRD_%28cropped%29.jpg/960px-NYC_Downtown_Manhattan_Skyline_seen_from_Paulus_Hook_2019-12-20_IMG_7347_FRD_%28cropped%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "United States",
      "credit": "Fred Hsu on en.wikipedia",
      "source_url": "https://commons.wikimedia.org/wiki/File:NYC_Downtown_Manhattan_Skyline_seen_from_Paulus_Hook_2019-12-20_IMG_7347_FRD_(cropped).jpg",
      "license": "CC BY-SA 4.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "437b6672-3ac6-4abf-a50f-4232c97dacff",
    "title": "VACAYA: Madagascar to Seychelles Cruise 2026",
    "image_url": "https://cdn.myvacaya.com/wp-content/uploads/2025/04/social-share-image-1024x576-1.jpg?x30680",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.myvacaya.com/trip/madagascar-to-seychelles-cruise-2026/",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "443fdfed-6504-4ddd-9647-4ec5fb6250b9",
    "title": "Across The Pond Transatlantic Cruise, Celebrity Infinity",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "445d2742-14b9-4459-a4f5-5fcf0a99ddeb",
    "title": "VACAYA: Tahiti & Polynesia Christmas Luxury All-Gay Cruise",
    "image_url": "https://adonisholiday.com/cruises/Gay_Cruise/Polynesia_Christmas/Polynesia_Christmas_gay_cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://adonisholiday.com/cruises/Gay_Cruise/Tahiti_Christmas_Gay_Cruise.html",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "45722187-fdac-497f-87bc-6514dffd838e",
    "title": "Arno's Bear Cruises: Mexican Riviera Bears & Gay Cruise 2028 (Beef Dip)",
    "image_url": "https://happygaytravel.com/cruises/Arnos/Mexican_Riviera/Mexican_Riviera_Bears_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Arnos/Mexican_Riviera_Gay_Bears_Cruise.html",
      "credit": "Arno's Bear Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "45a583f6-2c81-470c-b471-2a3da294ac4b",
    "title": "TravelingGays: Waterslide Adventure",
    "image_url": "https://static.wixstatic.com/media/d0f3ec_3d89f33ce1384a04b93ab180f22785ba~mv2.jpg/v1/fill/w_2500,h_1250,al_c/d0f3ec_3d89f33ce1384a04b93ab180f22785ba~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelinggays.com/2027-tgg-waterslide-adventure-gay-cruise-group-caribbean",
      "credit": "TravelingGays",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "466577f0-da5d-4b07-b36e-84db8e0e3878",
    "title": "Out Adventures: Galapagos Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/19-06-17-Galapagos-trip-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Galapagos Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/galapagos-gay-cruise/?departure=50743"
    }
  },
  {
    "event_id": "47bc9560-1585-4f7b-a501-38e86ced80ed",
    "title": "Danube River Gay Cruise 2027 & Munich Oktoberfest",
    "image_url": "https://img1.wsimg.com/isteam/ip/bb4f777f-4eaf-4c84-849e-964bf947ae81/4C20C63C-D031-408A-9844-03653BF0D6B6.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://gayvacationtravel.com/danube-gay-river-cruise",
      "credit": "gayvacationtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "47c1762c-beee-42ff-bec4-92058d8a736d",
    "title": "Out Adventures: Vietnam: Hanoi & Ha Long Bay Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/Vietnam-Ha-Long-Bay-tour-thumbnail_updated.jpg.webp",
    "image_metadata": {
      "alt": "Vietnam Ha Long Bay Hanoi",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/vietnam-ha-long-bay-hanoi/?departure=48708"
    }
  },
  {
    "event_id": "4864e714-a2ef-43ca-942a-481c1a4aa6fa",
    "title": "Brand g Vacations: 2027 Burgundy & Provence River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/10/Amadeus-Provence-Shore-Anchoring.jpg",
    "image_metadata": {
      "alt": "2027 Burgundy & Provence River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-burgundy-provence-river-cruise/"
    }
  },
  {
    "event_id": "48d76f20-a933-4b43-a370-b422a98e1f98",
    "title": "Amalfi Coast & Capri Gay Sailing Cruise",
    "image_url": "https://happygaytravel.com/tours/Gay_Tours/Amalfi_Sailing/Amalfi_Coast_Capri_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/tours/Gay_Tours/Amalfi_Coast_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "48de7209-ce45-46b3-aa9f-4cdfbe398178",
    "title": "Everything To Sea: The Naked Komodo Sail",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "48ee9dfe-6225-497e-a447-381ddb19ff5c",
    "title": "Sail in Greece: Zante Ionian Islands All-Gay Gulet Cruise",
    "image_url": "https://happygaytravel.com/cruises/Greece/Zante/Zante_Greece_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Greece/Zante_Greece_Gay_Cruise.html",
      "credit": "Sail in Greece",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "49142dae-4dd9-45fa-b9e5-0bd6ff79176f",
    "title": "Lesbians Aboard: Sisters at Sea 2027",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "49c89148-3aa1-4a37-832f-3347e6adde6c",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4a7fe3c2-4bf2-4256-96a0-24ed5930fae0",
    "title": "Ambientravel: Legend Mediterranean Gay Cruise 2027",
    "image_url": "https://ambientravel.com/wp-content/uploads/2025/08/oferta-crucero-legend-of-the-seas.1-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://ambientravel.com/producto/crucero-gay-mediterraneo-legend-of-the-seas-septiembre-2027/",
      "credit": "Ambientravel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4b3c252c-9e2b-420a-8a5f-17d2ded048df",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4bfce071-3e67-43dc-984b-d224eb3483c1",
    "title": "Adventure Bears: Greek Isles Odyssey Bears & Gay Group Cruise",
    "image_url": "https://images.unsplash.com/photo-1641758140558-ee487bb94c0e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaXJhZXVzJTIwR3JlZWNlJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcwOTY5MXww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Piraeus",
      "credit": "Piraeus",
      "source_url": "https://images.unsplash.com/photo-1641758140558-ee487bb94c0e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaXJhZXVzJTIwR3JlZWNlJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcwOTY5MXww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4d5fef3a-27d1-4602-aa5d-b0b42adce0f6",
    "title": "Out Adventures: Egypt: Nile River Cruise & Cairo",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2020/07/20-08-04-Egypt-tour-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Egypt Nile River Cruise Cairo",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/egypt-nile-river-cruise-cairo/?departure=59474"
    }
  },
  {
    "event_id": "4da1cc73-1f96-4804-87da-3dc77494aed3",
    "title": "MyBearCruise: Croatia Deluxe Gay Cruise from Dubrovnik to Split",
    "image_url": "https://img1.wsimg.com/isteam/ip/2206b45c-03b3-4ed8-b7d1-2183fb3a0b06/croatia%20header.png/:/rs=w:1240,cg:true,m",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://mybearcruise.com/croatia-gay-yacht-cruise",
      "credit": "MyBearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4e119250-e283-4e83-8a9e-9abe15ef8b08",
    "title": "18th Annual Halloweeners Gay Group Cruise",
    "image_url": "https://img.queer.guide/country-images/b07f314c4d6c894cbc1b26ed76dc70413abcb3b58ec1cff605f301648cbae668.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "United States",
      "credit": "Jarek Tuszyński",
      "source_url": "https://commons.wikimedia.org/wiki/File:2017_Capital_Pride_(Washington,_D.C.)_-_039.jpg",
      "license": "CC BY 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4e3deded-abf3-40c7-af32-69bbe60ffbc9",
    "title": "Italy Gay Travels: Sicily Aeolian Islands Gay Sailing Cruise",
    "image_url": "https://www.italygaytravels.com/wp-content/uploads/2017/01/Sailing-shot-hero.jpg",
    "image_metadata": {
      "alt": "Sailing Week Sicily Aeolian Islands",
      "kind": "trip",
      "credit": "Italy Gay Travels",
      "source_url": "https://www.italygaytravels.com/gay-sailing-week/"
    }
  },
  {
    "event_id": "4f506622-68cd-4500-ae95-293d74fc9a3d",
    "title": "Two Bad Tourists: 7 Days in Austria, Slovakia & Hungary Danube River Cruise",
    "image_url": "https://twobadtourists.com/wp-content/uploads/2026/03/IMG_7813-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://twobadtourists.com/st_tour/7-days-in-austria-slovakia-hungary-river-cruise/",
      "credit": "Two Bad Tourists",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "4ff12ee0-dfb9-4856-ba57-e437d6f6a11c",
    "title": "Sail in Greece: Kos Dodecanese Islands All-Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Greece/Kos/Kos_Greece_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Greece/Kos_Greece_Gay_Cruise.html",
      "credit": "Sail in Greece",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "5001a782-a960-415b-8461-fa1f97ed7cd9",
    "title": "Cruise4Bears: Croatia Adriatic Gay & Bears Cruise 2027",
    "image_url": "https://www.cruise4bears.com/wp-content/uploads/2019/12/69147975_10217959827621634_2312543325699178496_o.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.cruise4bears.com/croatia/",
      "credit": "Cruise4Bears",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "51232704-a82c-4859-90cb-078ef2ad4e86",
    "title": "JHT: Best of Italy & French Riviera Gay Group Cruise",
    "image_url": "https://happygaytravel.com/cruises/AllOutVacations/Italy_27/Best_Italy_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/AllOutVacations/Italy_French_Riviera_Gay_Cruise.html",
      "credit": "JHT",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "515fa817-1b3b-4fd5-92ad-c34df84d6192",
    "title": "R Family Vacations: Atlas Yacht Club Reunion: Athens-Nice",
    "image_url": "https://static.wixstatic.com/media/a968f8_0e396c9fc46e472998e71d8522fb4e93~mv2.jpg/v1/fill/w_1200,h_800,al_c/a968f8_0e396c9fc46e472998e71d8522fb4e93~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/athens-nice-overview",
      "credit": "R Family Vacations",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "51d3d30d-2a9f-4056-b09c-06e986eaefea",
    "title": "Coda Tours: BEAUTIFUL GREENS OF THE CANARY ISLANDS Aboard The SEA CLOUD II",
    "image_url": "https://coda-tours.com/data/beautiful-greens-canary-islands/canary-islands-banner.jpg",
    "image_metadata": {
      "alt": "BEAUTIFUL GREENS OF THE CANARY ISLANDS Aboard The SEA CLOUD II",
      "kind": "trip",
      "credit": "Coda Tours",
      "source_url": "https://coda-tours.com/beautiful-greens-canary-islands.html"
    }
  },
  {
    "event_id": "5334ccae-3099-4c01-8c2c-e4bf49f7b4d4",
    "title": "Two Bad Tourists: Rhine Christmas Gay Group River Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/AllOutVacations/Rhine_Christmas/Rhine_Christmas_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/AllOutVacations/Rhine_Christmas_Gay_Cruise.html",
      "credit": "Two Bad Tourists",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "53463827-fe4e-49bd-ad58-62902a851f7d",
    "title": "Bear Cruise - 7 Night Western Caribbean from Houston",
    "image_url": "https://img.queer.guide/city-images/5f0fb042bf0de8edfbe4c47dc0364a1b70bfbf62584543a437a60b4182d0349a.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Houston",
      "credit": "Jim Evans",
      "source_url": "https://commons.wikimedia.org/wiki/File:DePelchin_Faith_Home_--_Houston,_Texas.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "53aead4a-91ff-4899-af16-64e76ba24537",
    "title": "DIVA Destinations: Alaska Cruise 2027",
    "image_url": "https://images.squarespace-cdn.com/content/v1/643ff6cb09c589715c0e7366/1771350963912-F56J0FDK52DQE24NSXN7/Alaska.jpg",
    "image_metadata": {
      "alt": "Alaska Cruise 2027",
      "kind": "trip",
      "credit": "DIVA Destinations",
      "source_url": "https://www.divadestinations.co.uk/upcoming-lesbian-travel-groups/lesbian-alaska-cruise"
    }
  },
  {
    "event_id": "548ec451-969a-4743-becf-e0dc83cdac16",
    "title": "Sardinia & Corsica Gay Pride Sailing Holidays (Jul 10)",
    "image_url": "https://img.queer.guide/country-images/8c81256cb63c7dc5abd0760b1e720de933670754e77094fd991686bcf92e2ffb.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Italy",
      "credit": "Giuseppe  Di Maria",
      "source_url": "https://www.pexels.com/@giuseppe-di-maria-163888120",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "558a490b-35dc-4fd4-8267-452d2e9c1a73",
    "title": "CRUISE - TIME TUNNEL",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d0/Kl-skyline-at-night-2022.jpg/1280px-Kl-skyline-at-night-2022.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Kuala Lumpur",
      "credit": "Shahee Ilyas",
      "source_url": "https://commons.wikimedia.org/wiki/File:Kl-skyline-at-night-2022.jpg",
      "license": "CC BY-SA 4.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "562a4428-5384-49f6-816b-97ad5f8ae84d",
    "title": "Two Bad Tourists: Adriatic / Greek Isles Cruise 2027",
    "image_url": "https://twobadtourists.com/wp-content/uploads/2026/03/croatia_cliff.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://twobadtourists.com/st_tour/12-days-in-greece-croatia-montenegro-turkey-virgin-voyages-cruise/",
      "credit": "Two Bad Tourists",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "58360dc4-b28e-4f9b-847f-bc278c5d294f",
    "title": "Source Journeys: Galapagos: A World Alive 2028",
    "image_url": "https://img.queer.guide/country-images/9f9d6b2c6f9c6ecedc3c2dce0411118f1c0adc1e03245e04ae4b11ad8589a163.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Ecuador",
      "credit": "Cayambe",
      "source_url": "https://commons.wikimedia.org/wiki/File:Quito_as_from_panecillo_Basilica.jpg",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "58fe08a6-85c3-4044-9031-d9dcf405c58c",
    "title": "Brand g Vacations: 2028 Dubrovnik to Venice Luxury Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2022/11/13-Dubrovnik-Eric-Adobe-LicensedPort-Water-1024x681.jpeg",
    "image_metadata": {
      "alt": "2028 Dubrovnik to Venice Luxury Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-dubrovnik-to-venice-luxury-cruise/"
    }
  },
  {
    "event_id": "5975daaf-4cdb-454c-8003-d1d6731592e6",
    "title": "Bare Waves Sailing: Ibiza & Formentera Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/07/Skipper-on-Watch-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/for-men-terra-only-sail-ibiza-formentera-18-25-september-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "5a0a97e1-4c5c-48a5-a00f-ec1e5a9a0806",
    "title": "Gay Sail: Saronic Greece Clothing Optional Sailing Cruise (Athens–Spetses)",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Athens",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "5a70df9b-ed17-4209-8464-dbedf6f923b9",
    "title": "TravelingGays: Mediterranean group",
    "image_url": "https://static.wixstatic.com/media/d0f3ec_ddac9ae1cd1e4b88bdc97a77d9b58494~mv2.jpg/v1/fill/w_1024,h_1024,al_c/d0f3ec_ddac9ae1cd1e4b88bdc97a77d9b58494~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelinggays.com/europe-mediterranean-gay-cruise-group",
      "credit": "TravelingGays",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "5a7a4156-ab2b-45a9-aed1-8fd791d4e047",
    "title": "Everything To Sea: Flores Indonesia 7 Days Deluxe Gay Cruise (Aug 2027)",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-deluxe-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "5a87b556-d208-4745-89be-e5663630ab29",
    "title": "Kerle.reisen: Lipari",
    "image_url": "https://static.wixstatic.com/media/7f116c_cc93678ce3b14d88b49d24e93155f54e~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_cc93678ce3b14d88b49d24e93155f54e~mv2.jpg",
    "image_metadata": {
      "alt": "Lipari",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/sizilien-gaysegeln"
    }
  },
  {
    "event_id": "5ba2e71f-9c71-4401-b30b-bbc659f96104",
    "title": "Detours: Ecuador & Galápagos 8 Days Gay Cruise & Tour (Aug)",
    "image_url": "https://kapuli-application-assets-prod.s3.us-east-1.amazonaws.com/hero_images/4df710b9-4543-4c5a-9ba4-95c9c823b202/galapagos-angel-yacht-exterior1.jpg",
    "image_metadata": {
      "alt": "8 Days in Ecuador & Galapagos (land & sea)",
      "kind": "trip",
      "credit": "Detours Travel",
      "source_url": "https://www.detourstravel.com/gay-tours/ecuador-galapagos-cruise"
    }
  },
  {
    "event_id": "5d598e0b-a9d0-4a01-96d6-851321c33eb5",
    "title": "Sail in Greece: Rhodes Dodecanese Islands All-Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Greece/Rhodes/Rhodes_Greece_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Greece/Rhodes_Greece_Gay_Cruise.html",
      "credit": "Sail in Greece",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6024cb9c-401d-43ba-88f1-02a7424b767a",
    "title": "Bare Waves Sailing: Ionian Islands (Lefkas) Nude Gay Sailing",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/10/Greece-Man-on-deck-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/bare-odyssey-sail-the-ionian-september-4-11-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "60d4e71c-8ef0-4bcb-86ad-81f0efe76442",
    "title": "Spain & Portugal Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Spain_Portugal/Spain_Portugal_Gay_Daddy_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Spain_Portugal_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "60e3727f-51ce-41d9-8250-992c373b601b",
    "title": "Olivia: 2028 Amsterdam to Switzerland Riverboat Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/91/thumbnails/2025SwitzAms_Promo3_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-amsterdam-to-switzerland-riverboat-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "61793230-743f-4881-a3c2-e5d1fa9209f5",
    "title": "MyBearCruise: Alaska Gay & Bears Cruise 2027",
    "image_url": "https://img1.wsimg.com/isteam/ip/2206b45c-03b3-4ed8-b7d1-2183fb3a0b06/ship-glacier-bay-alaska-exterior-side-view_Her.jpg/:/cr=t:0.23%25,l:0%25,w:100%25,h:99.53%25/rs=w:1240,h:620,cg:true",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://mybearcruise.com/alaska-bear-cruise",
      "credit": "MyBearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6240c0f5-3f22-4088-ba79-fd5144937ede",
    "title": "Travelgay: Redefinition Mediterranean Gay Cruise 2027",
    "image_url": "https://www.travelgay.it/images/offerte/05dde97d9dc525597fc6ae509765fdd35f76d448b670a80c56cd3e2a74a7c951.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelgay.it/offerta-viaggi-gay-1625-redefinition-cruise-crociera-gay-di-gruppo-2027.asp",
      "credit": "Travelgay",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6294fafb-a178-4f7f-a90d-bfcea446ae80",
    "title": "Everything To Sea: The Deluxe Naked Komodo Sail",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-deluxe-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "63dc47dd-d2d6-4334-96e9-bc196a2220ec",
    "title": "Brand g Vacations: 2028 Prague & Danube River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/10/Prague-Astronomical-Clock-1024x768.jpg",
    "image_metadata": {
      "alt": "2028 Prague & Danube River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-prague-danube-river-cruise/"
    }
  },
  {
    "event_id": "640cbb0b-5016-488e-a74d-f40a2eab6ec7",
    "title": "Thailand Phuket Gay Pride Sailing Holidays (Apr 3)",
    "image_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Phuket",
      "credit": "Phuket",
      "source_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "64250515-8d6e-4587-bdb5-5afdaabb788c",
    "title": "Ladies Touch Travel: Wild by Day, Virgin by Night: Seattle Pride Kickoff",
    "image_url": "https://cdn.filestackcontent.com/rotate=deg:exif/resize=fit:max,width:1920,height:630/quality=v:65/compress/output=format:jpg/cache=expiry:2628000/fallback=file:ZnoCTNsyTt6imJJXyHNf,cache:2628000/ZnoCTNsyTt6imJJXyHNf?update=2026-11-30T13%3A01%3A37.701Z",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://ladiestouchtravel.wetravel.com/trips/wild-by-day-virgin-by-night-seattle-pride-kickoff-ladies-touch-travel-5028715651",
      "credit": "Ladies Touch Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "64b6fc3b-a179-49a5-baf3-92db2e516335",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Jul 31)",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Dubrovnik",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "64c53262-99cf-4579-a9d6-74e4df06a9ca",
    "title": "RSVP 2016 Caribbean Cruise",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "64d28a2d-278e-4b79-aa5e-5e6650130ef2",
    "title": "Everything To Sea: Turkish Riviera Deluxe Nude Gay Gulet Cruise",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnts-home-banner-boaat-sea-noflag.webp",
    "image_metadata": {
      "alt": "Boat sailing on the Turkish coast",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-naked-turkiye-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "65ee3d88-87c1-40b2-85fd-7124989b3220",
    "title": "Kerle.reisen: Canary Islands",
    "image_url": "https://static.wixstatic.com/media/7f116c_ed45340164f743dfb26887eaf297d86b~mv2.jpg/v1/fill/w_1280,h_960,al_c/7f116c_ed45340164f743dfb26887eaf297d86b~mv2.jpg",
    "image_metadata": {
      "alt": "Canary Islands",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/kanaren-gaysegeln"
    }
  },
  {
    "event_id": "665c2939-084a-4257-8f3e-9c9dccef6bb9",
    "title": "Source Journeys: Dreams of Tahiti Cruise 2027",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5c/Yuan_Wang_6_in_port_at_Papeete_3.jpg/960px-Yuan_Wang_6_in_port_at_Papeete_3.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "French Polynesia",
      "credit": "Michael R Perry",
      "source_url": "https://commons.wikimedia.org/wiki/File:Yuan_Wang_6_in_port_at_Papeete_3.jpg",
      "license": "CC BY 2.0",
      "license_url": "https://creativecommons.org/licenses/by/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "670765c2-a2e0-453c-a303-ab4851efefc0",
    "title": "Brand g Vacations: 2028 Paris, Normandy & the Seine River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/10/Paris-France-dusk-1024x457.jpg",
    "image_metadata": {
      "alt": "2028 Paris, Normandy & the Seine River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-paris-normandy-the-seine-river-cruise/"
    }
  },
  {
    "event_id": "67543a2c-c267-4afc-9428-a1276d2ebbb8",
    "title": "Out Adventures: Galapagos Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/19-06-17-Galapagos-trip-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Galapagos Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/galapagos-gay-cruise/?departure=50594"
    }
  },
  {
    "event_id": "675dad4b-671e-49a3-ac1d-efe37007a9dc",
    "title": "Brand g Vacations: 2028 Egypt and the Nile II",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2025/09/Photo-Apr-02-2025-9-34-53-AM-1024x768.jpg",
    "image_metadata": {
      "alt": "2028 Egypt and the Nile II",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-egypt-and-the-nile-ii/"
    }
  },
  {
    "event_id": "67abab0c-90c0-4eef-82dc-6e37fa357d9a",
    "title": "Croatia Dalmatian Coast Deluxe Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Croatia/Croatia_Gay/Croatia_Deluxe_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Croatia/Croatia_Deluxe_Gay_Cruise_2027.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "69ca129e-9abe-4a63-af10-63a2b2a0d130",
    "title": "Rhine Castles & Amsterdam LGBT River Cruise 2027",
    "image_url": "https://static.wixstatic.com/media/a968f8_d26665b3a7c34e388e443569bf983a2f~mv2.jpg/v1/fill/w_1017,h_1017,al_c/a968f8_d26665b3a7c34e388e443569bf983a2f~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/rhine-castles-overview",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6be27d23-e808-4fe4-887a-4010f4d8a283",
    "title": "Source Journeys: Sacred Bali & Komodo Islands – June 14 (2028)",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/6/64/Tanah-Lot_Bali_Indonesia_Pura-Tanah-Lot-01.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Indonesia",
      "credit": "CEphoto, Uwe Aranas",
      "source_url": "https://commons.wikimedia.org/wiki/File:Tanah-Lot_Bali_Indonesia_Pura-Tanah-Lot-01.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6c42aaa1-4c6c-4fcd-8901-6186bc30f9d5",
    "title": "2014 GAY Oktoberfest & Rhine River Cruise",
    "image_url": "https://images.pexels.com/photos/31780174/pexels-photo-31780174.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Sarasota",
      "credit": "Sarasota",
      "source_url": "https://images.pexels.com/photos/31780174/pexels-photo-31780174.jpeg?auto=compress&cs=tinysrgb&h=650&w=940",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6e41f64b-eba3-4d90-bd6b-b5cada37befd",
    "title": "Pied Piper Travel: Cruise to Bermuda",
    "image_url": "https://www.piedpipertravel.com/img/cruises/PPT_Bermuda_3369517.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.piedpipertravel.com/gaygroupcruises/cruise-info.php?id=825",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6ec9aa53-b995-473d-97cd-d26c913ab67e",
    "title": "Toto Tours: Seychelles Deluxe Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Ambassador/Seychelles_27/Seychelles_Deluxe_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Ambassador/Seychelles_Gay_Cruise_2027.html",
      "credit": "Toto Tours",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "6f5aaffb-510f-4432-957d-2ae3b935af2d",
    "title": "Athens Greece Pride Sailing Holidays (Jul 31)",
    "image_url": "https://happygaytravel.com/cruises/PrideSailing/Athens/Athens_Greece_Gay_Pride_Sailing_Holidays.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/PrideSailing/Athens_Greece_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "710e82d7-6289-41ca-a508-126628829cc9",
    "title": "Source Journeys: Sacred Bali & Komodo Islands – June 5 (2028)",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/6/64/Tanah-Lot_Bali_Indonesia_Pura-Tanah-Lot-01.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Indonesia",
      "credit": "CEphoto, Uwe Aranas",
      "source_url": "https://commons.wikimedia.org/wiki/File:Tanah-Lot_Bali_Indonesia_Pura-Tanah-Lot-01.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "725af2fe-018c-486c-8dce-3656608965c6",
    "title": "Bare Waves Sailing: Corsica Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/10/PHOTO-2026-10-01-14-45-26-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/ile-de-booty-corsica-gay-sailing-august-14-21-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "735372e3-3497-44cd-bd65-d104c843b5fa",
    "title": "Athens to Nice Luxury LGBT Cruise 2027",
    "image_url": "https://static.wixstatic.com/media/a968f8_0e396c9fc46e472998e71d8522fb4e93~mv2.jpg/v1/fill/w_1200,h_800,al_c/a968f8_0e396c9fc46e472998e71d8522fb4e93~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/athens-nice-overview",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "736fec82-a20d-4af2-abb3-5579599193a6",
    "title": "Atlantis Mexico Cruise 2014",
    "image_url": "https://img.queer.guide/city-images/a2c5d02568564bc32002efc15b6da34cc825633c32ed1acfed3f0fd2fd5de362.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Los Angeles",
      "credit": "a href=\"//commons.wikimedia.org/w/index.php?title=User:Dman90988&action=edit&redlink=1\" class=\"new\" title=\"User:Dman90988 (page does not exist)\"Dman90988/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:The_Trevor_Project.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "737f5f35-98bf-4ecc-ac84-4dad24966e38",
    "title": "DNR Travel: South Korea & Japan Gay Group Cruise 2027",
    "image_url": "https://www.dnrtravel.com/wp-content/uploads/2024/11/blossoms-JCBUPDATE0318-bdd7bedb40cb4f1a84d05f98f06bd133.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.dnrtravel.com/itinerary/east-west-2027-dnr-cruise/",
      "credit": "DNR Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "73d0b0de-eb90-41b6-8e5b-8698b100ccb3",
    "title": "Olivia: 2028 Portugal Douro River Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/92/thumbnails/28Douro-ListImage_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-portugal-douro-river-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "740d3da0-342d-4eae-b699-8ba701b05e22",
    "title": "Tahiti, French Polynesia Nude Gay Sailing Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/32/Raiatea_2008.JPG/960px-Raiatea_2008.JPG",
    "image_metadata": {
      "kind": "destination",
      "location_name": "French Polynesia",
      "credit": "United144",
      "source_url": "https://commons.wikimedia.org/wiki/File:Raiatea_2008.JPG",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "74140d42-b4b5-4ba5-934b-10cd57478e4d",
    "title": "Brand g Vacations: 2027 Luxury French Polynesia Cruise: Tahiti, Marquesas and Society Islands",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2025/09/damien-chaudet-SjCHKiGVWH4-unsplash-1024x576.jpg",
    "image_metadata": {
      "alt": "2027 Luxury French Polynesia Cruise: Tahiti, Marquesas and Society Islands",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-luxury-french-polynesia-cruise/"
    }
  },
  {
    "event_id": "74300c42-ce84-46bb-9fb7-561da27af208",
    "title": "Daddy Cruises: Queen Mary 2 Eastbound Transatlantic Crossing",
    "image_url": "https://happygaytravel.com/cruises/Pied_Piper/QM2/QM2_Transatlantic_Crossing_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/QM2_Eastbound_Transatlantic.html",
      "credit": "Daddy Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "74b90d26-b2a8-4a20-ac98-f4263e60765d",
    "title": "Bare Waves Sailing: Greek Isles Luxury Gay Catamaran Cruise (Jul 16)",
    "image_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles/Greek_Isles_luxury_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Luxury_Gay_Catamaran_Cruise.html",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "74f40e19-e162-4754-aabc-e7bdd784bdf3",
    "title": "Pied Piper Travel: Transatlantic Cruise to Morocco and Spain",
    "image_url": "https://www.piedpipertravel.com/img/cruises/PPT_Spain_6672255.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.piedpipertravel.com/gaygroupcruises/cruise-info.php?id=821",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "75966d92-a6c7-436c-842c-6ccb9f1ac43c",
    "title": "Brand g Vacations: 2028 Castles of the Rhine River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2021/12/Rhine-Landscape-36-Amsterdam-Water-Canal-Boat-1024x452.jpg",
    "image_metadata": {
      "alt": "2028 Castles of the Rhine River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-castles-of-the-rhine-river-cruise/"
    }
  },
  {
    "event_id": "760839f4-f03b-482a-bf6e-91006960c0bd",
    "title": "HE Travel: Burgundy by Barge: Gay Hotel Barge Cruise on the Nivernais Canal, France",
    "image_url": "https://hetravel.com/wp-content/uploads/2026/12/luciole-hero-stern.jpg",
    "image_metadata": {
      "alt": "Burgundy by Barge: Gay Hotel Barge Cruise on the Nivernais Canal, France",
      "kind": "trip",
      "credit": "HE Travel",
      "source_url": "https://hetravel.com/tour/burgundy-by-barge-gay-hotel-barge-cruise-on-the-nivernais-canal-france"
    }
  },
  {
    "event_id": "766f1386-d7db-48a0-9648-efd3de8216cd",
    "title": "Kerle.reisen: South Aegean",
    "image_url": "https://static.wixstatic.com/media/7f116c_e2b12bfde9af44499a2515ed9e77b40c~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_e2b12bfde9af44499a2515ed9e77b40c~mv2.jpg",
    "image_metadata": {
      "alt": "South Aegean",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/kykladen-gaysegeln"
    }
  },
  {
    "event_id": "7798b1cb-efb5-42ad-973b-98b1f4db15a7",
    "title": "Everything To Sea: Flores Indonesia 7 Days Deluxe Gay Cruise (Oct 2028)",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Komodo_Gay_Cruise/Flores_Padar_Deluxe_Nude_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Indonesia_gay_cruise.html",
      "credit": "Everything To Sea",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "77d3ee78-78de-48e7-b866-5092663fb786",
    "title": "Casablanca to Seville Luxury Med LGBT Cruise 2028",
    "image_url": "https://static.wixstatic.com/media/a968f8_58ef522ed84e4063a109c723853100e5~mv2.jpg/v1/fill/w_1200,h_800,al_c/a968f8_58ef522ed84e4063a109c723853100e5~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/casablanca-cruise",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "78cf1e68-0b8e-4fac-aafc-4578e782c467",
    "title": "Brand g Vacations: 2028 Lisbon & The Enticing Douro River",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e7/Vila_Nova_de_Gaia_DSC_0001_%2851796277616%29.jpg/960px-Vila_Nova_de_Gaia_DSC_0001_%2851796277616%29.jpg",
    "image_metadata": {
      "alt": "Portugal Lisbon Porto Douro Valley",
      "kind": "destination",
      "credit": "Pedro from Maia (Porto), Portugal",
      "source_url": "https://commons.wikimedia.org/wiki/File:Vila_Nova_de_Gaia_DSC_0001_(51796277616).jpg",
      "location_name": "Portugal",
      "license": "CC BY 2.0",
      "license_url": "https://creativecommons.org/licenses/by/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "794ab151-0539-41b6-982d-c31ba05da530",
    "title": "Gay Cruise",
    "image_url": "https://img.queer.guide/city-images/8769e87ba6b2180b0809bd9e127e1e5fc8a4167ff9b635afd6390b76df0ac28e.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Tampa",
      "credit": "Michelle Maria",
      "source_url": "https://commons.wikimedia.org/wiki/File:Curtis_Hixon_Park_Tampa_Florida_United_States_-_panoramio.jpg",
      "license": "CC BY 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "79eaacd3-bbab-4883-b822-edb22899808c",
    "title": "Kerle.reisen: Mallorca",
    "image_url": "https://static.wixstatic.com/media/7f116c_76254d6d20384897b8e595511f699e2a~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_76254d6d20384897b8e595511f699e2a~mv2.jpg",
    "image_metadata": {
      "alt": "Mallorca",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/mallorca-gaysegeln"
    }
  },
  {
    "event_id": "7a7eb7a8-21b3-4e3a-b120-312d985e610f",
    "title": "Brand g Vacations: 2027 Egypt and the Nile II",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2025/09/Photo-Apr-02-2025-9-34-53-AM-1024x768.jpg",
    "image_metadata": {
      "alt": "2027 Egypt and the Nile II",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-egypt-the-nile/"
    }
  },
  {
    "event_id": "7ab646d4-4565-4796-8232-6c650794268b",
    "title": "TravelingGays: Luxury Executives group",
    "image_url": "https://static.wixstatic.com/media/d0f3ec_df9c329a4e8448eda97f96967ad681f1~mv2.png/v1/fill/w_1620,h_971,al_c/d0f3ec_df9c329a4e8448eda97f96967ad681f1~mv2.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelinggays.com/explora-journeys-luxury-lgbt-executives-cruise",
      "credit": "TravelingGays",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7bd39a49-8dc3-4c10-abc6-51ea54f5b12d",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Jul 17)",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Dubrovnik",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7c0ad2c3-5d09-4f63-92f4-6973bba91cc1",
    "title": "Bare Waves Sailing: Paros Cyclades Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2025/08/IMG_2399-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/greek-wet-dream-sailing-19-26-june-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7c5037b8-9e8e-4131-bb36-19183b8fd5a5",
    "title": "Lesbians Aboard: Valentine's Single Mingle Cruise 2027",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7c6cc3df-310a-436b-8ae7-d3092fe69202",
    "title": "Croatia Deluxe Gay Daddy Cruise",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Croatia/Croatia_Deluxe_Gay_Daddy_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Croatia_Deluxe_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7d1a3baf-5c8b-409a-a2bb-ec0602bca3cc",
    "title": "Cruise4Bears: Andalusia Spain Total Eclipse All-Gay & Bears Guadalquivir River Cruise 2027",
    "image_url": "https://www.cruise4bears.com/wp-content/uploads/2026/04/488260126_1229409948872459_2307345616047554002_n.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.cruise4bears.com/solar/",
      "credit": "Cruise4Bears",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7e1fab6c-61f5-48d1-96bb-6f41236ede50",
    "title": "Costa Rica and Panama Cruise",
    "image_url": "https://img.queer.guide/city-images/9c5e1ea944793030007a7140ef9f4ae49eb7b3c0a66dc5361f8f3b8e1623ca6d.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "San José",
      "credit": "San José",
      "source_url": "https://img.queer.guide/city-images/9c5e1ea944793030007a7140ef9f4ae49eb7b3c0a66dc5361f8f3b8e1623ca6d.jpg",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "7edbc629-eb81-4f53-97b0-3273f077ba88",
    "title": "Lesbians Aboard: Halloween Spooktacular 2027",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "800b24cc-c00f-4a05-9e61-99dcfd188d1d",
    "title": "Bears On Deck Caribbean Gay Bears Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Bearracuda/Bears_on_Deck_2027/Bears_on_Deck_Cruise_2027.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bearracuda/Bears_On_Deck_Caribbean_Cruise_2027.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8086e126-fe46-4bc0-b6ba-6cf58093df21",
    "title": "GaySail: Saint Martin & St. Barth Gay Catamaran Cruise",
    "image_url": "https://img.queer.guide/city-images/1e310c043157b1bcdd800af3e1ba62c0b0cf647161112e4c5a5bc53509879579.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Marigot",
      "credit": "Marigot",
      "source_url": "https://img.queer.guide/city-images/1e310c043157b1bcdd800af3e1ba62c0b0cf647161112e4c5a5bc53509879579.jpg",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8155abbf-9e04-495b-bdb6-c6b06f56af28",
    "title": "Sicily Aeolian Islands Pride Sailing Holidays (Jul 3)",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d5/Capodorlando.jpg/960px-Capodorlando.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Italy",
      "credit": "Goldmund100 (Luca Volpi)",
      "source_url": "https://commons.wikimedia.org/wiki/File:Capodorlando.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "81601d57-0182-4812-b144-da333a81d172",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Jul 3)",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/gay-sailing-croatia-yacht-at-anchor.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.pridesailingholidays.com/gay-sailing-croatia/",
      "credit": "pridesailingholidays.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "82926928-4527-4970-b1fb-ad48e4331acd",
    "title": "Olivia: 2028 Galapagos Adventure Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/99/thumbnails/2028Galapagos_Thumbnail_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-galapagos-adventure-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8357328f-35ff-4964-989a-eb601927ca77",
    "title": "Out Adventures: Greece: Aegean Sea Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2021/09/Greece-tour-thumbnail-updated-V5.jpeg.webp",
    "image_metadata": {
      "alt": "Greece Aegean Sea Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/greece-aegean-sea-gay-cruise/?departure=59502"
    }
  },
  {
    "event_id": "849bce40-f468-400d-a4d2-f5f79c5d78c5",
    "title": "Everything To Sea: Flores, Komodo & Padar Clothing Optional Gay Cruise (Sep 2028)",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Gay_Cruise/Flores_Komodo_Padar_Nude_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Komodo_Gay_Cruise.html",
      "credit": "Everything To Sea",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "84c901dd-4cd3-4c24-b959-64a4d0f0d252",
    "title": "Italy Gay Travels: Mykonos Greece Gay Sailing Cruise",
    "image_url": "https://www.italygaytravels.com/wp-content/uploads/2018/05/Gay-Travel-Mykonos-Sailing-e1687600038868.jpg",
    "image_metadata": {
      "alt": "Gay Travel Mykonos Sailing",
      "kind": "trip",
      "credit": "Italy Gay Travels",
      "source_url": "https://www.italygaytravels.com/gay-boat-greece-mykonos-gay/"
    }
  },
  {
    "event_id": "852f6799-576f-4864-b442-03b14a816f82",
    "title": "Greece Peloponnese Gay Sailing Cruise (May 22)",
    "image_url": "https://happygaytravel.com/tours/Gay_Tours/Greece_Gay_Sailing/Greece_Peloponnese_Gay_Sailing_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/tours/Gay_Tours/Greece_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8597638e-c473-4800-8ae1-1aba34f49ab4",
    "title": "Olivia: 2028 Iceland Luxury Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/98/thumbnails/Trip-Tile_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-iceland-luxury-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "85bf6724-e3a5-4e61-94f9-9373011968fc",
    "title": "Aquafest: Antarctica Voyage",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/45/11-nights-antarctica-voyage",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8603f2d5-84e9-4a7f-b406-04d4afa891d0",
    "title": "OUTbound: Australia & New Zealand All-Gay Cruise 2028",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2026/01/28A-Australia-scaled.jpg",
    "image_metadata": {
      "alt": "New Zealand & Australia",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/australia-new-zealand/"
    }
  },
  {
    "event_id": "883470f1-2484-47e4-be47-c44d9da16d96",
    "title": "BearCruise: Virgin New Year's Ahoy! Bears & Gay Cruise",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/valiant-new-years-bear-cruise-ahoy/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "88a9920f-d70d-4cc5-b59b-a4ac76df3bc0",
    "title": "Pied Piper Travel: Norway and Fjords Cruise",
    "image_url": "https://img.queer.guide/country-images/f9019a79b54980eb91bc065483615b1f1d7b780081f551749788a713984a16b7.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "United Kingdom",
      "credit": "Laura Marks",
      "source_url": "https://unsplash.com/@lauramars",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "88b986c9-6046-470e-a863-7eba7f637823",
    "title": "GaySail: French Riviera Gay Sailing Cruise (May 22)",
    "image_url": "https://img.queer.guide/country-images/487af37f7966745def785bac0304d78a2c280202f20eb3d95d77587fdb89ef2f.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "France",
      "credit": "Euronewsweek Media",
      "source_url": "https://www.pexels.com/@euronewsweek-media-2160861246",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "894f4d99-47d5-4fdd-a5df-0380931c292f",
    "title": "Out Adventures: Egypt: Nile River Cruise & Cairo",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2020/07/20-08-04-Egypt-tour-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Egypt Nile River Cruise Cairo",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/egypt-nile-river-cruise-cairo/?departure=50732"
    }
  },
  {
    "event_id": "8a571223-0f85-4907-ae80-36f482f625c3",
    "title": "Atlantis Events: Halloween Pacific Coast Cruise 2027",
    "image_url": "https://media.atlantisevents.com/media/mx27-web-images-10-2.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.atlantisevents.com/vacation/2027-halloween-cruise",
      "credit": "Atlantis Events",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8afdb5fa-43af-4962-92b6-ac10c6bf4c9d",
    "title": "Halloween Makebelieve Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2b/NYC_Downtown_Manhattan_Skyline_seen_from_Paulus_Hook_2019-12-20_IMG_7347_FRD_%28cropped%29.jpg/960px-NYC_Downtown_Manhattan_Skyline_seen_from_Paulus_Hook_2019-12-20_IMG_7347_FRD_%28cropped%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "United States",
      "credit": "Fred Hsu on en.wikipedia",
      "source_url": "https://commons.wikimedia.org/wiki/File:NYC_Downtown_Manhattan_Skyline_seen_from_Paulus_Hook_2019-12-20_IMG_7347_FRD_(cropped).jpg",
      "license": "CC BY-SA 4.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8bee303a-29d7-4f2a-bb2e-1f89e5e4efc6",
    "title": "French Riviera Côte d'Azur Nude Gay Cruise (Jul 31)",
    "image_url": "https://img.queer.guide/country-images/487af37f7966745def785bac0304d78a2c280202f20eb3d95d77587fdb89ef2f.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "France",
      "credit": "Euronewsweek Media",
      "source_url": "https://www.pexels.com/@euronewsweek-media-2160861246",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8d636738-3c31-4c30-bda7-dc2be80eedfb",
    "title": "DNR Travel: Alaskan Bliss Gay Group Cruise 2027",
    "image_url": "https://www.dnrtravel.com/wp-content/uploads/2022/01/IMG_4597-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.dnrtravel.com/itinerary/alaskan-bliss-2027/",
      "credit": "DNR Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8d907240-45d2-4fb8-944a-526fb4ea2b39",
    "title": "Capital Cities of the Danube! (Danube Capital Cities Luxury LGBT River Cruise 2028)",
    "image_url": "https://happygaytravel.com/cruises/rFamily/Danube_Cruise/Danube_Luxury_LGBT_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/rFamily/Danube_Luxury_LGBT_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "8ee44412-1fc9-4fde-8f3b-bb551ff20fa1",
    "title": "Olivia: 2028 Tahiti Luxury Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/97/thumbnails/Trip-Tile2_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-tahiti-luxury-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "900ba8b5-c5d9-44f1-a6b0-cb0ba7d39816",
    "title": "Source Journeys: Spirit of the Amazon – March 24 (2028)",
    "image_url": "https://img.queer.guide/country-images/8632f1129079c59fb7a3fb6d62789ebe1823c8fbdd32fe2e8b7f0983edb5ae78.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Peru",
      "credit": "Silvia Margaret Bardales Quispe",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marcha_del_orgullo_LGBTIQ%2B_en_Tacna,_Per%C3%BA,_junio_2025_26.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "90d013b6-da55-4f2c-a08a-d3f1b9dbefbc",
    "title": "Bare Waves Sailing: Sicily Aeolian Islands Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/06/PHOTO-2026-07-01-11-38-24-e1794675669393.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/sail-the-aeolians-wild-eruptions-5-12-june-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9182c7a1-0029-4fde-a53f-7e6659268bb7",
    "title": "VACAYA: Total Eclipse Med Cruise 2027",
    "image_url": "https://cdn.myvacaya.com/wp-content/uploads/2026/07/FB-Share-Trip-Tile-2027-Eclipse-Cruise-1200x630-1.jpg?x30680",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.myvacaya.com/trip/total-eclipse-med-cruise-2027/",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "929f5710-8f3e-4a03-9d14-465148d38060",
    "title": "OUTbound: Pharaohs & Pyramids of Egypt All-Gay River Cruise",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2025/11/28B-Egypt-scaled.jpg",
    "image_metadata": {
      "alt": "Pharaohs & Pyramids of Egypt Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/pyramids-of-egypt/"
    }
  },
  {
    "event_id": "929f95b3-1792-4260-879f-afe5bc50fde1",
    "title": "Kerle.reisen: THAILAND Plätze - frei",
    "image_url": "https://static.wixstatic.com/media/7f116c_2821236f8345427c83da2acdae645ed4~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_2821236f8345427c83da2acdae645ed4~mv2.jpg",
    "image_metadata": {
      "alt": "Thailand",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/thailand-gaysegeln"
    }
  },
  {
    "event_id": "9387e325-45c3-4861-a154-404a292fc046",
    "title": "Out in Italy Luxury LGBT Cruise 2027",
    "image_url": "https://static.wixstatic.com/media/a968f8_94e2c04fa0084976843f38b0fc124351~mv2.jpg/v1/fill/w_2500,h_2500,al_c/a968f8_94e2c04fa0084976843f38b0fc124351~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/italy-60th-cruise",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "93a5b938-8de7-4d27-b291-4af58f673a27",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "93d2239c-4043-45a9-b1a0-062dec92f523",
    "title": "Atlantis Sydney Mardi Gras Cruise",
    "image_url": "https://img.queer.guide/city-images/ce1a775d690becb7d25417fc5cdcc9ddd7bd25d59e3121f6e8c1836abc4abb6a.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Sydney",
      "credit": "Martina Martinez",
      "source_url": "https://www.pexels.com/@martina-martinez-504249965",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "94c83b38-3e3d-4c3c-ba25-539f4315d3f9",
    "title": "Brand g Vacations: 2028 Amazon Cruise & Machu Picchu Discovery II",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/08/Photo-Apr-14-12-03-23-PM-1024x768.jpg",
    "image_metadata": {
      "alt": "2028 Amazon Cruise & Machu Picchu Discovery II",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-amazon-cruise-machu-picchu-discovery-ii/"
    }
  },
  {
    "event_id": "94da0ead-7a9a-4a73-aeed-009bd43bd0bc",
    "title": "Brand g Vacations: 2028 Lisbon to London: A Journey Through Historic Ports",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2026/10/London-Bridge-UK.jpg",
    "image_metadata": {
      "alt": "2028 Lisbon to London: A Journey Through Historic Ports",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-lisbon-to-london-luxury-cruise/"
    }
  },
  {
    "event_id": "94f4fa08-0a5a-47cb-9d36-c6fd00549261",
    "title": "Brand g Vacations: 2027 Baltic Luxury Cruise: Norway, Denmark, Poland, Sweden, Estonia, and Finland",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2025/09/Mike-Louagie_850_2331_Le-Jacques-Cartier-2-1024x683.jpeg",
    "image_metadata": {
      "alt": "2027 Baltic Luxury Cruise: Norway, Denmark, Poland, Sweden, Estonia, and Finland",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-baltic-luxury-cruise/"
    }
  },
  {
    "event_id": "94fb8cf5-f3ca-46dd-b858-d9c74513a78b",
    "title": "Gaylight Cruise",
    "image_url": "https://img.queer.guide/city-images/494d79ee712c0e5f15feb9c14f4b05c114906a03f6ccb739893ae2cf4cc2edb2.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Berlin",
      "credit": "a href=\"//commons.wikimedia.org/wiki/User:Lucas_Werkmeister\" title=\"User:Lucas Werkmeister\"Lucas Werkmeister/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:CSD_Berlin_2019_-_Lucas_Werkmeister_-_37_-_BVG.jpg",
      "license": "CC BY 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "95c6085d-3013-4c76-851c-30f5eb3a4e3e",
    "title": "Arno's Bear Cruises: Greece, Egypt & Cyprus Bears & Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Arnos/Greece_Egypt/Greece_Egypt_Cyprus_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Arnos/Greece_Egypt_Cyprus.html",
      "credit": "Arno's Bear Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "95d12ede-f924-422d-966f-9b52b4cd0618",
    "title": "DNR Travel: Love For Sail Valentine's Day Caribbean Cruise",
    "image_url": "https://www.dnrtravel.com/wp-content/uploads/2020/02/85256769_10222554633477833_4513214285324746752_n.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.dnrtravel.com/itinerary/love4sail2028/",
      "credit": "DNR Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "95f964ea-37f4-400b-b175-f5b029cd3b58",
    "title": "Gay Sailing Cruise Mykonos-Santorin-Mykonos",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "96526678-3ecc-4c55-99d6-7742f1de04fc",
    "title": "RSVP Divina Caribbean Cruise",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "97f6721e-e104-4a8c-9a40-f9b8249a3d56",
    "title": "Urban Fantasy Cruise",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "986c1efe-6d2e-4ac1-a228-9055c8c701ea",
    "title": "Concierge Travel: Virgin Caribbean Escape Gay Group Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Caribbean_Escape_27/Virgin_Caribbean_Escape_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Virgin_Caribbean_Escape.html",
      "credit": "Concierge Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9879c03b-c2bd-4b81-8173-53b08bc49c5f",
    "title": "Mexican Riviera Bears & Gay Cruise 2027",
    "image_url": "https://img.queer.guide/city-images/a2c5d02568564bc32002efc15b6da34cc825633c32ed1acfed3f0fd2fd5de362.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Los Angeles",
      "credit": "a href=\"//commons.wikimedia.org/w/index.php?title=User:Dman90988&action=edit&redlink=1\" class=\"new\" title=\"User:Dman90988 (page does not exist)\"Dman90988/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:The_Trevor_Project.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "990c6024-560a-4500-923f-52add150855c",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Aug 14)",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Dubrovnik",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9a642404-66d4-4112-9fa3-983d946157d0",
    "title": "GaySail: St. Martin & St. Barth Gay Nude Catamaran Cruise",
    "image_url": "https://img.queer.guide/city-images/1e310c043157b1bcdd800af3e1ba62c0b0cf647161112e4c5a5bc53509879579.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Marigot",
      "credit": "Marigot",
      "source_url": "https://img.queer.guide/city-images/1e310c043157b1bcdd800af3e1ba62c0b0cf647161112e4c5a5bc53509879579.jpg",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9bd8da92-80b0-47b7-8dc8-ef56e4c29ade",
    "title": "Gruff Cruises: Athens to Rome Mediterranean Bears & Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/BearCruise/Virgin_Athens_Rome/Athens_Rome_Bears_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/BearCruise/Virgin_Athens_Rome_Bears_Cruise.html",
      "credit": "Gruff Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9bf0c382-7ca6-4cf6-bbe7-3064eef973d3",
    "title": "Asia Gay Daddy Cruise 2028",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Asia_28/Asia_Gay_Daddy_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Asia_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9c580953-43ed-4e6e-a672-706a1119a859",
    "title": "OUTbound: Iceland & the Midnight Sun Luxury All-Gay Cruise",
    "image_url": "https://adonisholiday.com/cruises/Outbound/Iceland/Iceland_Luxury_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://adonisholiday.com/cruises/Outbound/Iceland_Luxury_Gay_Cruise.html",
      "credit": "OUTbound",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9c6bbdd8-983d-40aa-8cf0-a03debe1f89f",
    "title": "Just Be Me Retreat Cruise",
    "image_url": "https://img.queer.guide/city-images/bab362e2892f49538f7941432916b9c6a1e39ddb7886d55172231d89a45c333a.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Galveston",
      "credit": "Galveston",
      "source_url": "https://img.queer.guide/city-images/bab362e2892f49538f7941432916b9c6a1e39ddb7886d55172231d89a45c333a.jpg",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9ca143f1-3002-4c10-95d9-6198b67df599",
    "title": "Everything To Sea: Flores Indonesia 7 Days Deluxe Gay Cruise (Aug 2028)",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Komodo_Gay_Cruise/Flores_Padar_Deluxe_Nude_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Indonesia_gay_cruise.html",
      "credit": "Everything To Sea",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9cca7a75-77b8-4479-8bf1-cf92df27ad30",
    "title": "Atlantis Events: Copenhagen to Stockholm",
    "image_url": "https://media.atlantisevents.com/cdn-cgi/image/width=2048,fit=scale-down,format=auto,onerror=redirect/https://media.atlantisevents.com/media/cs27-hero-header-gallery-02.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.atlantisevents.com/vacation/copenhagen-to-stockholm",
      "credit": "Atlantis Events",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9cd9f82b-de40-4590-a6ba-b73a7919b097",
    "title": "Everything To Sea: The Deluxe Naked Komodo Sail",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-deluxe-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "9da7a36e-77e2-4965-914a-a7ef2909eb9f",
    "title": "French Riviera Côte d'Azur Gay Sailing Cruise (Aug 14)",
    "image_url": "https://happygaytravel.com/cruises/GaySail/French_Riviera/Visit_Cote_dAzur.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/GaySail/French_Riviera_Gay_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9e357a14-4bec-46e1-82b1-94820e175d89",
    "title": "Monobrow Gay Tours: Greek Isles Ultra Luxury Gay Catamaran Cruise (Jul 2)",
    "image_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Ultra/Greek_Isles_Ultra_Luxury_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Ultra_Luxury_Gay_Catamaran_Cruise.html",
      "credit": "Monobrow Gay Tours",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9e8ac001-2c5c-4abf-98e7-8ea1f8415ab0",
    "title": "Source Journeys: Spirit of the Amazon – March 31 (2028)",
    "image_url": "https://img.queer.guide/country-images/8632f1129079c59fb7a3fb6d62789ebe1823c8fbdd32fe2e8b7f0983edb5ae78.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Peru",
      "credit": "Silvia Margaret Bardales Quispe",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marcha_del_orgullo_LGBTIQ%2B_en_Tacna,_Per%C3%BA,_junio_2025_26.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9f37413a-5a27-4e44-84f7-08671e618302",
    "title": "Gay Sailing Cruise Mykonos - Athens",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "9f484395-3f8a-48ef-baa7-c4a8f4f07948",
    "title": "RSVP 30th Anniversary Caribbean Cruise",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a005c147-a407-4278-a895-eb7536a8a0ce",
    "title": "RSVP Med to Morocco Cruise",
    "image_url": "https://img.queer.guide/city-images/c222e82f33bd445d16f91c2ed3e8f9156cb2f502553aed25f693e6a67489cd1b.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Barcelona",
      "credit": "div class=\"fn value\"\na rel=\"nofollow\" class=\"external text\" href=\"https://500px.com/DenisLintner\"Denis Lintner/a/div",
      "source_url": "https://commons.wikimedia.org/wiki/File:Viva_Barcelona_(253684069).jpeg",
      "license": "CC BY 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a015013b-6ac9-463e-8c15-0d8622cf27fe",
    "title": "Kerle.reisen: Peloponnese",
    "image_url": "https://static.wixstatic.com/media/7f116c_f53e6c9d93484d0ca3a92eb22dae3395~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_f53e6c9d93484d0ca3a92eb22dae3395~mv2.jpg",
    "image_metadata": {
      "alt": "Peloponnese",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/peloponnes-gaysegeln"
    }
  },
  {
    "event_id": "a0645abc-fbda-4cb4-8b03-5444acc2caa5",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a0a31e5c-ad14-416a-8088-26b7efd7ed0b",
    "title": "Pied Piper Travel: Cunard Four Queens & Baltic Gay Group Cruise",
    "image_url": "https://happygaytravel.com/cruises/Pied_Piper/Cunard_Queens/Cunard_Four_Queens_Celebration_cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Pied_Piper/Cunard_Four_Queens_Baltic_Gay_Cruise.html",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a1c790f5-ab15-4b49-83a8-71c212083d98",
    "title": "Saltyboys: Sweden Stockholm Archipelago Nude Gay Sailing",
    "image_url": "https://saltyboys.com/wp-content/uploads/2026/10/Sweden-sailing-kopie-2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/sweden-july-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a1d31bfd-6970-47ef-9af5-4bc08594a331",
    "title": "Billy's Bearfoot Cruises: Scandinavia Bears & Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/BearCruise/Scandinavia/Scandinavia_Gay_Bears_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/BearCruise/Scandinavia_Gay_Bears_Cruise.html",
      "credit": "Billy's Bearfoot Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a20d3902-40eb-484e-847b-e97320973da1",
    "title": "Saltyboys: Tahiti Au Naturel Nude Gay Sailing Cruise",
    "image_url": "https://saltyboys.com/wp-content/uploads/2025/11/Tahiti-e1765447258414.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/tahiti-april-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a222d50f-ea15-44dc-b6af-abcc931131b5",
    "title": "Athens Greece Pride Sailing Holidays (Jun 26)",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a26a08f1-396c-43c2-8c35-01d75e2c218a",
    "title": "2027 Summer Beach Cruise / LGBT Family & Friends rFamily Caribbean Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/rFamily/Caribbean_2027/LGBT_Family_Caribbean_Cruise_2027.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/rFamily/Caribbean_LGBT_Cruise_27.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a2906aa1-cfba-494c-b2df-4cabf898709a",
    "title": "Source Journeys: Treasures of Egypt 2028 (Nile cruise)",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/3/35/LuxorHotelsIbnWalidSt.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Egypt",
      "credit": "Roland Unger",
      "source_url": "https://commons.wikimedia.org/wiki/File:LuxorHotelsIbnWalidSt.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a39349ad-13bc-4cfd-afba-e86483fd6bfa",
    "title": "Adventure Bears: Japan Cherry Blossom Bears & Gay Cruise 2028",
    "image_url": "https://img.queer.guide/city-images/d6eb02476c50ff88dcf9425665adf33d000f75a705d91bbf2452dcaf18f69c14.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Tokyo",
      "credit": "Ambassador Rahm Emanuel (United States Embassy in Japan)",
      "source_url": "https://commons.wikimedia.org/wiki/File:Rahm_Emanuel_Tokyo_Rainbow_Pride_(FuYh8mhaIAElFMa).jpg",
      "license": "Public domain",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a3e17213-a1fe-4ce1-96e6-2a82a7bd0e38",
    "title": "Coast to Ghost Murder Mystery Cruise!!!",
    "image_url": "https://img.queer.guide/city-images/bab362e2892f49538f7941432916b9c6a1e39ddb7886d55172231d89a45c333a.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Galveston",
      "credit": "Galveston",
      "source_url": "https://img.queer.guide/city-images/bab362e2892f49538f7941432916b9c6a1e39ddb7886d55172231d89a45c333a.jpg",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a433f294-9628-4f9b-b3ab-bea8c5df55df",
    "title": "GAY Sailing Cruise Greece",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Athens",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a4fc87dc-a167-491c-928d-9eb42b727bc1",
    "title": "GaySail: Croatia Luxury Nude Gay Sailing Cruise, Split to Dubrovnik",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a540cffc-4139-4fe3-b159-6d841162deb6",
    "title": "Olivia: 2028 Greek Isles with Lesbos Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/100/thumbnails/Trip-Tile_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-greek-isles-with-lesbos-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a546c729-a413-4012-868c-30591b9ad3f4",
    "title": "Pied Piper Travel: Alaska Cruise",
    "image_url": "https://www.piedpipertravel.com/img/cruises/PPT_Alaska_9636005.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.piedpipertravel.com/gaygroupcruises/cruise-info.php?id=820",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a5703970-adbf-4593-9497-022b41db9b3c",
    "title": "Detours: Ecuador & Galápagos 8 Days Gay Cruise & Tour (Jul)",
    "image_url": "https://kapuli-application-assets-prod.s3.us-east-1.amazonaws.com/hero_images/4df710b9-4543-4c5a-9ba4-95c9c823b202/galapagos-angel-yacht-exterior1.jpg",
    "image_metadata": {
      "alt": "8 Days in Ecuador & Galapagos (land & sea)",
      "kind": "trip",
      "credit": "Detours Travel",
      "source_url": "https://www.detourstravel.com/gay-tours/ecuador-galapagos-cruise"
    }
  },
  {
    "event_id": "a5e7f982-b37d-43cc-adb1-ec4c06243a3e",
    "title": "Brand g Vacations: 2027 Prague & Danube River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2022/01/Danube-18.jpg",
    "image_metadata": {
      "alt": "2027 Prague & Danube River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-prague-danube-river-cruise/"
    }
  },
  {
    "event_id": "a60c589f-0de1-4731-b2f6-0a01d202ecb9",
    "title": "Arno's Bear Cruises: Western Caribbean Bears & Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Arnos/Caribbean_2027/Western_Caribbean_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Arnos/Western_Caribbean_Gay_Bears_Cruise_2027.html",
      "credit": "Arno's Bear Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a80425c3-917c-40f1-b65a-9606acb83b2b",
    "title": "EveryQueer: Croatia: Island Hopping by Private Yacht",
    "image_url": "https://everyqueer.com/wp-content/uploads/elementor/thumbs/11-ri1t66myccwy4yn5tqkjxsjw6ukbhipfd5ats2s0bw.png",
    "image_metadata": {
      "alt": "11",
      "kind": "trip",
      "credit": "EveryQueer",
      "source_url": "https://everyqueer.wetravel.com/trips/croatia-island-hopping-by-private-yacht-everyqueer-8814883488"
    }
  },
  {
    "event_id": "a815e578-9f00-494f-a192-dc5a27789aba",
    "title": "Vienna & Budapest Danube Christmas Daddy Cruise",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Christmas_27/Danube_Christmas_Gay_Daddy_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Danube_Christmas_Daddy_Cruise_27.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a8b64eca-aead-4d90-a388-0146d1a7ce23",
    "title": "French Riviera Côte d'Azur Gay Sailing Cruise (Sep 11)",
    "image_url": "https://img.queer.guide/country-images/487af37f7966745def785bac0304d78a2c280202f20eb3d95d77587fdb89ef2f.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "France",
      "credit": "Euronewsweek Media",
      "source_url": "https://www.pexels.com/@euronewsweek-media-2160861246",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a8c22487-bf24-4342-b1e2-457d4798709a",
    "title": "Saltyboys: Athens (Saronic Islands) Au Naturel Nude Gay Sailing Cruise",
    "image_url": "https://saltyboys.com/wp-content/uploads/2019/12/IMG_3617-scaled-e1577629771794.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/greece-june-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "a8de4299-f657-4fba-b9e6-ddb47ba221c4",
    "title": "Out Adventures: Croatia Gay Dalmatia Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/18-07-19-update-Croatia-rev-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Croatia Dalmatia Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/croatia-gay-dalmatia-cruise/?departure=59501"
    }
  },
  {
    "event_id": "a98abc3e-4f69-441b-9e7f-ce0d6afb9166",
    "title": "KICK OFF BABYLON CRUISE",
    "image_url": "https://img.queer.guide/city-images/4803fe4cafb18e4be36f64b555fa722fb0104a7735dccf634ae2b81c775ed034.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Cologne",
      "credit": "a href=\"//commons.wikimedia.org/wiki/User:Cccefalon\" title=\"User:Cccefalon\"CEphoto, Uwe Aranas/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:Cologne_Germany_Cologne-Gay-Pride-2015_Parade-06.jpg",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "aa25a116-dd11-4013-a224-b53a9991528a",
    "title": "Japan & South Korea Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Japan/Japan_Gay_Daddy_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Japan_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "aa3901b4-3a6d-4072-8857-e1a08e3e79cd",
    "title": "Aquafest: Circle Mediterranean",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/51/11-nights-circle-mediterranean-cruise-",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ab5b8dbb-ff4b-45e4-90c5-b6112fc7cbba",
    "title": "CANDY CHRISTMAS CRUISE 27-28 NOVEMBER",
    "image_url": "https://img.queer.guide/city-images/7a37945528f59800d3b4891173bae526e6e8cb089789f870ae80c771c8cd1b9a.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Stockholm",
      "credit": "Jonatan Svensson Glad (Josve05a)",
      "source_url": "https://commons.wikimedia.org/wiki/File:People_Attending_Stockholm_Pride_2015_-_45561628235.jpg",
      "license": "CC BY-SA 2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ab92cd2e-6b47-4a14-8876-ba829aa6790b",
    "title": "Everything To Sea: The Naked Komodo Sail",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "aba3d8c9-dba9-46bc-b79c-50cb19b39336",
    "title": "2028 Olivia VOL 55: Anniversary Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/93/thumbnails/vol.55tileforsearch(2)_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-olivia-vol55-anniversary-cruise",
      "credit": "2028 Olivia VOL 55",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "abcd441e-5384-4877-b2b4-73e75f979f9d",
    "title": "GAY CRUISE with Never Mind & DFDS Seaways",
    "image_url": "https://img.queer.guide/city-images/8d467ada6919b1fa745a585960b82dc98b6b809cf2e0614f8f78946af0b0e4e7.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Copenhagen",
      "credit": "Leif Jørgensen",
      "source_url": "https://commons.wikimedia.org/wiki/File:Copenhagen_bus_line_350S_on_Bremerholm.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "abff75d8-cb37-4ecc-a886-966e76946f52",
    "title": "Saltyboys: Ibiza & Formentera Au Naturel Nude Gay Sailing",
    "image_url": "https://saltyboys.com/wp-content/uploads/2026/10/Naamloos-scaled.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/ibiza-september-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ac852058-59e1-4961-8a0f-d664c6e1c9d1",
    "title": "RSVP Blue Danube River Boat Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/fd/Sz%C3%A9chenyi_Chain_Bridge_in_Budapest_at_night.jpg/1280px-Sz%C3%A9chenyi_Chain_Bridge_in_Budapest_at_night.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Wilfredo Rodríguez (Wilfredor)",
      "license": "CC0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:Sz%C3%A9chenyi_Chain_Bridge_in_Budapest_at_night.jpg",
      "location_name": "Budapest",
      "license_url": "http://creativecommons.org/publicdomain/zero/1.0/deed.en"
    }
  },
  {
    "event_id": "ae1b7193-1e31-424c-b2c2-f9a80b681112",
    "title": "Saltyboys: Brazil Au Naturel Nude Gay Sailing Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3e/2024-09-06_Edif%C3%ADcio_%C3%A0_Avenida_J%C3%BAlio_C%C3%A9sar_de_Noronha%2C_22_-_01.jpg/960px-2024-09-06_Edif%C3%ADcio_%C3%A0_Avenida_J%C3%BAlio_C%C3%A9sar_de_Noronha%2C_22_-_01.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Brazil",
      "credit": "Minerva97",
      "source_url": "https://commons.wikimedia.org/wiki/File:2024-09-06_Edif%C3%ADcio_%C3%A0_Avenida_J%C3%BAlio_C%C3%A9sar_de_Noronha,_22_-_01.jpg",
      "license": "CC BY-SA 4.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "aeaa6913-7b60-46ad-9cd3-da41f8c35e49",
    "title": "GaySail: Thailand Gay Catamaran Sailing Cruise",
    "image_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Phuket",
      "credit": "Phuket",
      "source_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b17595f0-8cb6-4651-aa57-4fb17fa01ee5",
    "title": "Waves of Pride Caribbean LGBT Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Waves_of_Pride_27/Waves_of_Pride_Gay_Cruise_2027.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Waves_of_Pride_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b18eb3f4-d22e-4152-95d1-5f634f353d19",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b1cf16ba-8fde-4abe-bab3-2ce244b9d14f",
    "title": "NCL EPIC CRUISE",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b2056be6-5412-4505-8a94-d9d68a0c5f3c",
    "title": "IGT: Greek Isles Boutique Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Ambassador/Greece/Greek_Isles_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Ambassador/Greek_Isles_Gay_Cruise.html",
      "credit": "IGT",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b5ef0bde-6be6-48bc-975c-37886c9c5e03",
    "title": "Atlantis Events: Epic Caribbean Cruise 2027",
    "image_url": "https://media.atlantisevents.com/cdn-cgi/image/width=2048,fit=scale-down,format=auto,onerror=redirect/https://media.atlantisevents.com/media/al27-web-1-2-3ce6edab.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.atlantisevents.com/vacation/epic-allure-caribbean-cruise",
      "credit": "Atlantis Events",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b6a10cdf-7004-4f43-8298-8e29b303c177",
    "title": "BearCruise: Key West & Bimini MayDaze Bears & Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/BearCruise/MayDaze_27/MayDaze_Bears_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/BearCruise/MayDaze_Gay_Bears_Cruise_2027.html",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b8277b45-0462-43ee-8aca-ca1c66ddf796",
    "title": "Croatia Pride Sailing Holidays from Dubrovnik (Aug 28)",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Dubrovnik",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b8e34370-a106-4ddf-8543-6ce6f1dd802b",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b94e2645-e69d-468e-8b23-e2fa0be02d67",
    "title": "Pride Sailing Holidays: Sicily – Aeolian Islands Sailing",
    "image_url": "https://img.queer.guide/country-images/8c81256cb63c7dc5abd0760b1e720de933670754e77094fd991686bcf92e2ffb.jpg",
    "image_metadata": {
      "alt": "Gay hiking tour of the Aeolian Islands: volcanoes, sea and local flavours",
      "kind": "destination",
      "credit": "Pink Alpine",
      "source_url": "https://pinkalpine.ch/tours/gay-wanderreise-aeolische-inseln/?termin=2027-10-02",
      "location_name": "Aeolian"
    }
  },
  {
    "event_id": "b98d7df6-6ae4-4280-8c93-16578cf1f16a",
    "title": "Big Gay Cruise: 9 Nights Southern Caribbean",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/9-nights-southern-caribbean/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "bbdc7a26-c7a4-4ce9-86ce-9d1dbee50b81",
    "title": "Pride Sailing Holidays: Greece – Ionian Islands Sailing",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "alt": "Ionian Sea",
      "kind": "destination",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "location_name": "Ionian Sea",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "bc7c6ade-c901-4ebb-b86e-cbfaacec1e44",
    "title": "VACAYA: North Pole Expedition 2028",
    "image_url": "https://cdn.myvacaya.com/wp-content/uploads/2026/03/social-share-image-1-1024x683-1.jpg?x30680",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.myvacaya.com/trip/north-pole-expedition-2028/",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "bc90c614-7e11-4394-b34d-40aeb8ea3242",
    "title": "Out Adventures: Croatia Gay Dalmatia Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/18-07-19-update-Croatia-rev-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Croatia Dalmatia Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/croatia-gay-dalmatia-cruise/?departure=49139"
    }
  },
  {
    "event_id": "bd0bd607-78e9-41c9-b644-5d0bef891988",
    "title": "Wonders of Vietnam & Cambodia River Cruise 2027",
    "image_url": "https://static.wixstatic.com/media/a968f8_6f0c736ce6e3467c93b6e2288ffaad69~mv2.jpeg/v1/fill/w_2500,h_1408,al_c/a968f8_6f0c736ce6e3467c93b6e2288ffaad69~mv2.jpeg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/vietnam-cruise",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "bdeb1943-3c4f-425f-999a-eeffdff7c84b",
    "title": "RSVP Vacations Summer Alaska Cruise",
    "image_url": "https://img.queer.guide/country-images/b07f314c4d6c894cbc1b26ed76dc70413abcb3b58ec1cff605f301648cbae668.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "United States",
      "credit": "Jarek Tuszyński",
      "source_url": "https://commons.wikimedia.org/wiki/File:2017_Capital_Pride_(Washington,_D.C.)_-_039.jpg",
      "license": "CC BY 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "bf78076d-ebc3-4326-a3f1-033a983fff9c",
    "title": "Brand g Vacations: 2028 Cambodia, Vietnam and Mekong Jewel River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/08/Vietnam-Cambodia-1024x684.jpg",
    "image_metadata": {
      "alt": "2028 Cambodia, Vietnam and Mekong Jewel River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-cambodia-vietnam-and-mekong-jewel-river-cruise/"
    }
  },
  {
    "event_id": "bfb19bff-30cd-43ae-a8a1-e1ec1db817df",
    "title": "TravelingGays: Gay Cruise Takeover",
    "image_url": "https://static.wixstatic.com/media/d0f3ec_51a6750704c94be6add5976df00ed53a~mv2.jpg/v1/fill/w_1024,h_1024,al_c/d0f3ec_51a6750704c94be6add5976df00ed53a~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelinggays.com/2027-tgg-gays-for-days-cruise",
      "credit": "TravelingGays",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c054d3ad-8d46-45b4-9579-89552acff321",
    "title": "Bare Waves Sailing: Croatia Dubrovnik Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/06/Daniel.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/dare-to-sail-in-dubrovnik-15-22-may-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c07a54d6-db6a-46d2-be1a-c09d7588c49a",
    "title": "Everything To Sea: The Naked Komodo Sail",
    "image_url": "https://cdn7860.templcdn.com/wp-content/uploads/2026/11/tnks-OA-home-banner-boat.webp",
    "image_metadata": {
      "alt": "Komodo sailing boat",
      "kind": "trip",
      "credit": "Everything To Sea",
      "source_url": "https://everythingtosea.com/experiences/the-naked-komodo-sail/",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "c0a5a1db-8c43-4172-a39c-c1e7e5c3276c",
    "title": "Spartacus Gay Cruise 2024: Aegean & Egypt",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Athens",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "c1c4fc02-a428-41e2-b1cb-2b11c2e8e7c1",
    "title": "Source Journeys: Luxury Galapagos Cruise 2027",
    "image_url": "https://img.queer.guide/country-images/9f9d6b2c6f9c6ecedc3c2dce0411118f1c0adc1e03245e04ae4b11ad8589a163.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Ecuador",
      "credit": "Cayambe",
      "source_url": "https://commons.wikimedia.org/wiki/File:Quito_as_from_panecillo_Basilica.jpg",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c227c2f0-a0d0-41c6-853a-da8c57dec3c5",
    "title": "Aquafest: Halloween Transatlantic",
    "image_url": "https://aquafestcruises.com/images/banners_home/celebrity-constellation-kees-torn-adv0164-banner.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://aquafestcruises.com/cruise/52/17-nights-halloween-constellation-transatlantic-cruise-",
      "credit": "Aquafest",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c291f018-85c0-4387-a608-04a933907e8f",
    "title": "Coda: Sea Cloud Caribbean Luxury Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Coda/Sea_Cloud/Sea_Cloud_Caribbean_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Coda/Sea_Cloud_Caribbean_Gay_Cruise.html",
      "credit": "Coda",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c2bd484c-e6b1-4232-98d4-5dda43daf9fc",
    "title": "Everything To Sea: Flores, Komodo & Padar Clothing Optional Gay Cruise (Sep 2027)",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Gay_Cruise/Flores_Komodo_Padar_Nude_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Flores_Komodo_Gay_Cruise.html",
      "credit": "Everything To Sea",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c2ee063d-7b51-44e7-96ea-d12d7df9c092",
    "title": "Amalfi, Sicily & Greece Mediterranean Bears Cruise",
    "image_url": "https://img.queer.guide/city-images/c222e82f33bd445d16f91c2ed3e8f9156cb2f502553aed25f693e6a67489cd1b.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Barcelona",
      "credit": "div class=\"fn value\"\na rel=\"nofollow\" class=\"external text\" href=\"https://500px.com/DenisLintner\"Denis Lintner/a/div",
      "source_url": "https://commons.wikimedia.org/wiki/File:Viva_Barcelona_(253684069).jpeg",
      "license": "CC BY 3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c338fd07-3341-409d-8f40-8ec4e4bbb06f",
    "title": "Mexican Riviera New Year 2028 Gay Group Cruise",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Mexico_New_Year/Mexican_Riviera_New_Year_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Mexican_Riviera_Gay_New_Year.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c3690c6a-015d-4e16-beb7-ee07cba2514b",
    "title": "Norway & Iceland Luxury LGBT Cruise 2027",
    "image_url": "https://static.wixstatic.com/media/a968f8_266a925c9eae4431802704e9aeb57c3f~mv2.jpeg/v1/fill/w_2232,h_1256,al_c/a968f8_266a925c9eae4431802704e9aeb57c3f~mv2.jpeg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.kelligreggtravel.com/iceland-cruise",
      "credit": "kelligreggtravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c376b5ce-d8bd-4592-8231-5d3e6dea100a",
    "title": "Cruising Bears: HiBearNation Caribbean Bears & Gay Cruise 2027",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c3ca8f39-22ca-4d05-aab4-63d07fc55ac5",
    "title": "Adventure Bears: Alaska Gay Bears Cruise 2027 & Denali Explorer",
    "image_url": "https://img.queer.guide/city-images/618279d7e1d1ddfcff2273b9b13ec07a8fe9b10e5977cb71e722a0152da36559.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Vancouver",
      "credit": "a href=\"//commons.wikimedia.org/w/index.php?title=User:Morycm&action=edit&redlink=1\" class=\"new\" title=\"User:Morycm (page does not exist)\"Lidia Morycinska/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:Giant_Rainbow_Flag.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c405ce8a-f7bc-4151-9ee1-ac3527f29184",
    "title": "Bare Waves Sailing: Greek Isles Luxury Gay Catamaran Cruise (Sep 3)",
    "image_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles/Greek_Isles_luxury_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Luxury_Gay_Catamaran_Cruise.html",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c417c4cd-ab4c-43ad-bf88-a7ac6f69846a",
    "title": "Mawari: Antarctica Expedition Boutique Gay Cruise 2028",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Antarctica/Antarctica_Expedition_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Antarctica_Gay_Cruise.html",
      "credit": "Mawari",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c452dd3d-d5ea-4aae-b2a4-f00bcb9699d5",
    "title": "Daddy Cruises: Eastern Caribbean Gay Singles Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Caribbean_Singles_27/Caribbean_Gay_Singles_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Caribbean_Gay_Singles_Cruise.html",
      "credit": "Daddy Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c4f7701f-0384-4eda-9ed4-0521f8985ea1",
    "title": "Pied Piper Travel: Westbound Transatlantic Crossing",
    "image_url": "https://www.piedpipertravel.com/img/cruises/PPT_Transatlantic_London_4180715.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.piedpipertravel.com/gaygroupcruises/cruise-info.php?id=822",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c5a6ffb1-188b-43c9-ba55-b3068cf5ec34",
    "title": "Thailand Phuket Gay Pride Sailing Holidays (Mar 27)",
    "image_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Phuket",
      "credit": "Phuket",
      "source_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c5cf905f-9f8c-40cd-9c87-4e136e0b9ccb",
    "title": "OUTbound: Temples & Traditions of Japan All-Gay Cruise 2027",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2024/12/27B-Japan-scaled.jpg",
    "image_metadata": {
      "alt": "Temples & Traditions of Japan Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/temples-of-japan-cruise/"
    }
  },
  {
    "event_id": "c61c72b3-313b-4137-8f89-95e6ff2e55e6",
    "title": "Gay Sailing Cruise Mykonos-Santorin-Mykonos",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c6513246-fa4b-4de8-aa52-c7393052bb8d",
    "title": "PITBULL - 2014 Caribbean Cruise",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c7a976ad-2729-49f2-bd1e-a03f90070426",
    "title": "Monobrow Gay Tours: Greek Isles Luxury Gay Catamaran Cruise (May 28)",
    "image_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles/Greek_Isles_luxury_gay_cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Bare/Greek_Isles_Luxury_Gay_Catamaran_Cruise.html",
      "credit": "Monobrow Gay Tours",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c7bcc384-241e-43c7-bc4b-b104a94f704e",
    "title": "Pride Sailing Holidays: Sicily – Aeolian Islands Sailing",
    "image_url": "https://img.queer.guide/country-images/8c81256cb63c7dc5abd0760b1e720de933670754e77094fd991686bcf92e2ffb.jpg",
    "image_metadata": {
      "alt": "Gay hiking tour of the Aeolian Islands: volcanoes, sea and local flavours",
      "kind": "destination",
      "credit": "Pink Alpine",
      "source_url": "https://pinkalpine.ch/tours/gay-wanderreise-aeolische-inseln/?termin=2027-10-02",
      "location_name": "Aeolian"
    }
  },
  {
    "event_id": "c81c623e-3537-4c97-8714-94ea1f99b43c",
    "title": "Big Gay Cruise: 5 Nights Western Caribbean 2027",
    "image_url": "https://biggaycruise.com/wp-content/uploads/2025/04/8-3-1024x1024.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://biggaycruise.com/5-nights-western-caribbean-2027/",
      "credit": "Big Gay Cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c87a6e39-0add-4441-bdfd-b1191e7a72ed",
    "title": "TUI Cruises: Rainbow Cruise: the next chapter – A future of unity",
    "image_url": "https://assets.meinschiff.com/images/nl4z0p8934li/PortImage10001026/1b4f6f058900767c534c7b936a6a0df4/hafenbild-palermo--sizilien-.jpg?w=1200&h=630&fit=fill",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.meinschiff.com/en/trips/5-nights-rainbow-cruise-the-next-chapter-fromto-palma-ZWO2732SEE",
      "credit": "TUI Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c895a794-e94a-457c-bb46-3b64160cf393",
    "title": "Croatia Luxury Clothing Optional Gay Sailing, Split–Dubrovnik",
    "image_url": "https://happygaytravel.com/cruises/GaySail/Croatia_Luxury/Croatia_gay_sailing_cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/GaySail/Croatia_Luxury_Gay_Cruise_Split_Dubrovnik.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "c9bb9aa9-0f97-4310-90af-0610b050c777",
    "title": "Coda Tours: SAILING IN THE LEEWARD & WINDWARD ISLANDS aboard the SEA CLOUD II",
    "image_url": "https://coda-tours.com/data/sailing-in-the-leeward-and-windward-islands/sailing-banner-new.jpg",
    "image_metadata": {
      "alt": "SAILING IN THE LEEWARD & WINDWARD ISLANDS aboard the SEA CLOUD II",
      "kind": "trip",
      "credit": "Coda Tours",
      "source_url": "https://coda-tours.com/sailing-in-the-leeward-and-windward-islands.html"
    }
  },
  {
    "event_id": "c9ebd1f2-c3f5-4bb0-b9f0-371594c5685f",
    "title": "Gruff Cruises: Virgin French Riviera, Spain & Ibiza Bears & Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/BearCruise/Virgin_French_Riviera/French_Riviera_Bears_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/BearCruise/Virgin_French_Riviera_Bears_Cruise.html",
      "credit": "Gruff Cruises",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ca9470d2-a8a2-4f44-b505-dd2be9388ab9",
    "title": "OUTbound: African Safari Cruise",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2025/09/27E-Africa-scaled.jpg",
    "image_metadata": {
      "alt": "African Safari Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/africa-safari-cruise/"
    }
  },
  {
    "event_id": "cb9a10f6-9db9-4390-9b40-a1da8a5e32f8",
    "title": "Saltyboys: Turkey (Bodrum) Au Naturel Nude Gay Gulet Cruise",
    "image_url": "https://saltyboys.com/wp-content/uploads/2019/08/Gulet-cruise-2022.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://saltyboys.com/sailingcruise/turkey-2027/",
      "credit": "Saltyboys",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "cbe99d52-24db-420f-a87e-3f540ab9fdcb",
    "title": "Out Adventures: Egypt: Nile River Cruise & Cairo",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2020/07/20-08-04-Egypt-tour-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Egypt Nile River Cruise Cairo",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/egypt-nile-river-cruise-cairo/?departure=59473"
    }
  },
  {
    "event_id": "cc0a5228-29d7-4a07-909b-bc9e48dc491a",
    "title": "Brand g Vacations: 2028 Egypt and the Nile I",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/07/Egypt-6-1-1024x682.jpg",
    "image_metadata": {
      "alt": "2028 Egypt and the Nile I",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-egypt-and-the-nile-i/"
    }
  },
  {
    "event_id": "cc996beb-e038-491a-8865-d68796413b9d",
    "title": "Thailand Phuket Gay Pride Sailing Holidays (Apr 10)",
    "image_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Phuket",
      "credit": "Phuket",
      "source_url": "https://images.unsplash.com/photo-1687269708079-60a84b1e9fec?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxQaHVrZXQlMjBUaGFpbGFuZCUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDk5Njh8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "cda64c9b-fa36-41e8-95f6-4ce5c215b729",
    "title": "MardiGras Bear Cruise",
    "image_url": "https://img.queer.guide/city-images/8874a4a15a95636251f45a0f2271a48e8f45cd457ee946cd31fc9aa79dc416b1.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Fort Lauderdale",
      "credit": "Alexa Mazzarello alexamazzarello",
      "source_url": "https://commons.wikimedia.org/wiki/File:Fort_Lauderdale,_United_States_(Unsplash_VlvXJs1v5tQ).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ce47e8a7-0f8c-49ef-a504-c7c7c8128372",
    "title": "Disney Gay Group Cruise",
    "image_url": "https://images.unsplash.com/photo-1589417601256-ab3a09fab758?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxMYWd1bmElMjBCZWFjaCUyMFVuaXRlZCUyMFN0YXRlcyUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDgxMjZ8MA&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Laguna Beach",
      "credit": "Laguna Beach",
      "source_url": "https://images.unsplash.com/photo-1589417601256-ab3a09fab758?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxMYWd1bmElMjBCZWFjaCUyMFVuaXRlZCUyMFN0YXRlcyUyMGNpdHklMjBza3lsaW5lJTIwYXJjaGl0ZWN0dXJlfGVufDB8MHx8fDE3Nzk3MDgxMjZ8MA&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "cfea0a5d-4ee1-42ea-a6fe-8c546600efc6",
    "title": "MLK Weekend Cruise",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d1d2525d-ebae-4f13-b631-3f0bca91a347",
    "title": "GaySail: Croatia Exclusive Clothing Optional Gay Sailing: Dubrovnik–Brač–Split",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Dubrovnik",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d2619a36-c018-4850-8ee2-e5848f5b860c",
    "title": "\"Bears at Sea\" Alaska Voyage of the Glaciers Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4a/Anchorage_on_an_April_evening.jpg/960px-Anchorage_on_an_April_evening.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "United States",
      "credit": "Frank K. from Anchorage, Alaska, USA",
      "source_url": "https://commons.wikimedia.org/wiki/File:Anchorage_on_an_April_evening.jpg",
      "license": "CC BY 2.0",
      "license_url": "https://creativecommons.org/licenses/by/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d28ecdba-2494-411b-86cb-91ec17f0c7ac",
    "title": "Live Love Podcast Mexican Riviera Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Mexican_Riviera_27/Live_Love_Mexican_Riviera_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Mexican_Riviera_Gay_Cruise_2027.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d4352f34-5c4e-4da1-a2ee-b2df680977a7",
    "title": "Travelgay: Mediterranean Gay Summer Redefinition Cruise",
    "image_url": "https://www.travelgay.it/images/offerte/45e8067811c373e639c37f38a66c09f3ce679ed36b7a49a071444675de29751a.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.travelgay.it/offerta-viaggi-gay-1669-redefinition-cruise-summer-2027.asp",
      "credit": "Travelgay",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d4d77782-4bfc-4e13-b27e-5c37ce230f24",
    "title": "Out Adventures: Galapagos Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/19-06-17-Galapagos-trip-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Galapagos Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/galapagos-gay-cruise/?departure=59503"
    }
  },
  {
    "event_id": "d6224a76-7619-4665-84db-6648c09b6c02",
    "title": "GaySail: French Riviera Nude Gay Cruise (Jun 5)",
    "image_url": "https://img.queer.guide/country-images/487af37f7966745def785bac0304d78a2c280202f20eb3d95d77587fdb89ef2f.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "France",
      "credit": "Euronewsweek Media",
      "source_url": "https://www.pexels.com/@euronewsweek-media-2160861246",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d6a1b2aa-85a8-4bdd-904c-691cde9a0d32",
    "title": "Source Journeys: Into the Arctic Light: Svalbard, Greenland & Iceland",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7b/Longyearbyen_colourful_homes.jpg/960px-Longyearbyen_colourful_homes.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Svalbard and Jan Mayen",
      "credit": "Svalbard Global Seed Vault/Peter Vermeij",
      "source_url": "https://commons.wikimedia.org/wiki/File:Longyearbyen_colourful_homes.jpg",
      "license": "Attribution",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "d7f57ec8-e0b9-4b1f-87c8-6a470b30b373",
    "title": "Spartacus Gay Cruise 2023: France & Italy",
    "image_url": "https://img.queer.guide/city-images/06f85fb6e819e9af33ac8ef5c69718de0541fe907ae833c29b22901bd5609225.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Marseille",
      "credit": "a rel=\"nofollow\" class=\"external text\" href=\"https://www.flickr.com/people/26369041@N04\"Lee Bob Black/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:Pride_Marseille,_July_4,_2015,_LGBT_parade_(19452898181).jpg",
      "license": "CC BY-SA 2.0",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "d7faa6eb-c52c-424e-939c-943ed8fd598d",
    "title": "DIVA Destinations: Croatia Islands Luxury Cruise 2028",
    "image_url": "https://images.squarespace-cdn.com/content/v1/643ff6cb09c589715c0e7366/1786633035087-W5BJ6616ORWYE2EC4617/maritimo-ship.webp",
    "image_metadata": {
      "alt": "Croatia Islands Luxury Cruise 2028",
      "kind": "trip",
      "credit": "DIVA Destinations",
      "source_url": "https://www.divadestinations.co.uk/upcoming-lesbian-travel-groups/luxury-boat-croatian-island-cruise-2026-wx2xf"
    }
  },
  {
    "event_id": "d8227e64-3dad-4958-b31c-d8cce99bace0",
    "title": "Atlantis Greek Isles & Istanbul Cruise",
    "image_url": "https://img.queer.guide/city-images/8c81256cb63c7dc5abd0760b1e720de933670754e77094fd991686bcf92e2ffb.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Rome",
      "credit": "Giuseppe  Di Maria",
      "source_url": "https://www.pexels.com/@giuseppe-di-maria-163888120",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "da4e0947-4831-4a26-a9b7-b135c2dac843",
    "title": "HE Travel: Antarctica Gay Adventure Cruise 2027",
    "image_url": "https://hetravel.com/wp-content/uploads/2016/08/800x545-ad-australia-melbourne-cityscape.jpg",
    "image_metadata": {
      "alt": "Gay Australia: Dreamtime",
      "kind": "trip",
      "credit": "HE Travel",
      "source_url": "https://hetravel.com/tour/gay-travel-antarctica-adventure-tour-gay-cruise"
    }
  },
  {
    "event_id": "da591e51-0806-4d11-85ab-b7fdcd6411e9",
    "title": "Los Angeles to Sydney South Pacific Gay Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Pacific/South_Pacific_Crossing_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Los_Angeles_Sydney_Gay_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "de5be01c-3bce-4e83-b7cb-73f4ffe6e94e",
    "title": "Brand g Vacations: 2027 India & The Ganges River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/11/India-1-1024x683.jpg",
    "image_metadata": {
      "alt": "2027 India & The Ganges River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-india-the-ganges-river-cruise/"
    }
  },
  {
    "event_id": "dee82213-f703-4063-8b2b-1323a29c5105",
    "title": "DIVA Destinations: Mediterranean Cruise 2027",
    "image_url": "https://images.squarespace-cdn.com/content/v1/643ff6cb09c589715c0e7366/1771613974648-C69BX8X3RRLEL66SJ7G8/tania-mousinho-vF0l0bqLRKY-unsplash.jpg",
    "image_metadata": {
      "alt": "Mediterranean Cruise 2027 ",
      "kind": "trip",
      "credit": "DIVA Destinations",
      "source_url": "https://www.divadestinations.co.uk/upcoming-lesbian-travel-groups/lesbian-med-cruise"
    }
  },
  {
    "event_id": "dfb91139-384d-4646-a61c-0f28b874cb39",
    "title": "Discover Croatia Gay Sailing Cruise (Jun 12)",
    "image_url": "https://happygaytravel.com/tours/Gay_Tours/Croatia_Gay_Sailing/Discover_Croatia_Gay_Sailing_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/tours/Gay_Tours/Croatia_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e1a67356-ce7a-4f37-9168-6d78442afee9",
    "title": "Lesbians Aboard: School's Out 4 Summer 2027",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e2c3510d-116b-4c32-b773-2b9431d2386c",
    "title": "Out Adventures: Galapagos Gay Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/19-06-17-Galapagos-trip-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Galapagos Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/galapagos-gay-cruise/?departure=59504"
    }
  },
  {
    "event_id": "e3010341-bfbf-4704-99ca-c81229fa4f4c",
    "title": "Sail in Greece: Mykonos Cyclades All-Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Greece/Mykonos/Mykonos_Greece_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Greece/Mykonos_Greece_Gay_Cruise.html",
      "credit": "Sail in Greece",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e335e413-85cf-4766-a637-f3e4ac774af6",
    "title": "Sicily Aeolian Islands Pride Sailing Holidays (Sep 4)",
    "image_url": "https://happygaytravel.com/cruises/PrideSailing/Sicily/Sicily_Aeolian_Islands_Sailing_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/PrideSailing/Sicily_Aeolian_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e3431886-8c5b-4f53-aa6f-ac38bb88324d",
    "title": "King Vip Big Boy & Chaser B Day Bash Cruise",
    "image_url": "https://img.queer.guide/city-images/b07f314c4d6c894cbc1b26ed76dc70413abcb3b58ec1cff605f301648cbae668.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Washington, D.C.",
      "credit": "a href=\"//commons.wikimedia.org/wiki/User:Jarekt\" title=\"User:Jarekt\"Jarek Tuszyński/a",
      "source_url": "https://commons.wikimedia.org/wiki/File:2017_Capital_Pride_(Washington,_D.C.)_-_039.jpg",
      "license": "CC BY 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e3436b4c-83ba-4cad-a3ed-e462a4d329cf",
    "title": "OUTbound: British Isles Luxury All-Gay Cruise 2027",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2025/05/27D-British-Isles-scaled.jpg",
    "image_metadata": {
      "alt": "British Isles Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/british-isles/"
    }
  },
  {
    "event_id": "e4e8f588-a84f-4c08-a843-2854c7cf98d2",
    "title": "Bare Waves Sailing: Kos Greece Nude Gay Sailing Cruise",
    "image_url": "https://barewavessailing.com/wp-content/uploads/2026/10/PHOTO-2026-10-01-14-49-16-e1794675713836.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://barewavessailing.com/shop/kos-tume-optional-sail-dodecanese-october-2-9-2027/",
      "credit": "Bare Waves Sailing",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e5242936-c314-4a5b-9045-f0b8a9e2b64c",
    "title": "Brand g Vacations: 2027 Cambodia, Vietnam and Mekong Jewel River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/08/Vietnam-Cambodia-1024x684.jpg",
    "image_metadata": {
      "alt": "2027 Cambodia, Vietnam and Mekong Jewel River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-cambodia-vietnam-and-mekong-jewel-river-cruise/"
    }
  },
  {
    "event_id": "e52aa509-e432-444c-b45a-de00169057a8",
    "title": "South America Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/South_America/South_America_Gay_Daddy_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/South_America_Gay_Daddy_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e56a2703-f607-4a59-9171-c698f3129fe8",
    "title": "Ionian Greek Islands Pride Sailing Holidays (Jun 12)",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/62/20140412_lefkada194.JPG/960px-20140412_lefkada194.JPG",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "Jean Housen",
      "source_url": "https://commons.wikimedia.org/wiki/File:20140412_lefkada194.JPG",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e59972e5-2f1d-4989-83d4-19c8be000c20",
    "title": "OUTbound: Mediterranean Islands & Empires Gay Cruise 2027",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2026/06/27F-Empires-scaled.jpg",
    "image_metadata": {
      "alt": "Italy & the Islands of the Med Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/islands-of-the-med/"
    }
  },
  {
    "event_id": "e697136f-8eee-4fad-bc25-af04de483548",
    "title": "Pride Sailing Holidays: Croatia – Split to Dubrovnik Sailing",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e6daec99-c857-43e0-96ef-46c47af63753",
    "title": "Cruising Bears: Sitges Gay Bear Mediterranean Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Gay_Cruises/Sitges/Sitges_Gay_Bear_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Gay_Cruises/Sitges_Bear_Cruise.html",
      "credit": "Cruising Bears",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e6ee4e84-2124-4f43-8763-da5d6e618da2",
    "title": "Out Adventures: Patagonia Gay Cruise Expedition",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2026/03/Patagonia-cruise-thumbnail-V3.jpg.webp",
    "image_metadata": {
      "alt": "Patagonia Cruise Expedition",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/patagonia-gay-cruise-expedition/?departure=53890"
    }
  },
  {
    "event_id": "e7f59da5-137a-4c8a-a8ab-f37cb8f45014",
    "title": "VACAYA: Europe Christmas Markets Cruise 2027",
    "image_url": "https://cdn.myvacaya.com/wp-content/uploads/2026/04/Social-share-image-2027-Europe-Christmas-Markets-River-Cruise.jpg?x30680",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.myvacaya.com/trip/europe-christmas-markets-cruise-2027/",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e8937e27-5f50-4011-92a9-4e7ddccfdbc2",
    "title": "DIVA Destinations: EGYPT & RIVER NILE ADVENTURE 2028",
    "image_url": "https://images.squarespace-cdn.com/content/v1/643ff6cb09c589715c0e7366/1785156406849-SL1JVEEZPJFDF4LD1YG0/Group+3.jpg",
    "image_metadata": {
      "alt": "EGYPT &amp; RIVER NILE ADVENTURE 2028",
      "kind": "trip",
      "credit": "DIVA Destinations",
      "source_url": "https://www.divadestinations.co.uk/upcoming-lesbian-travel-groups/egypt-2028"
    }
  },
  {
    "event_id": "e8b6a8ae-aa46-44b8-877a-c35eee99db3f",
    "title": "Greece & Turkey Luxury Gay Group Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/rFamily/Greece_27/Greece_Turkey_Luxury_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/rFamily/Greece_Turkey_Gay_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "e8c11306-306a-43c0-b409-1976c79ce52d",
    "title": "Sardinia Italy Gay Sailing Cruise",
    "image_url": "https://www.italygaytravels.com/wp-content/uploads/2024/09/328519151_750182722837561_8018123644288212453_n-e1725965476537.jpg",
    "image_metadata": {
      "alt": "Sailing Week Sardinia Mediterranean Islands",
      "kind": "trip",
      "credit": "Italy Gay Travels",
      "source_url": "https://www.italygaytravels.com/gay-sail-sardinia-week/"
    }
  },
  {
    "event_id": "eacd26c3-c2e9-464d-9c7f-1230097445e4",
    "title": "Kerle.reisen: Sardinia",
    "image_url": "https://static.wixstatic.com/media/7f116c_9800a306d3a7448399d01add38d90cbb~mv2.jpg/v1/fill/w_1280,h_720,al_c/7f116c_9800a306d3a7448399d01add38d90cbb~mv2.jpg",
    "image_metadata": {
      "alt": "Sardinia",
      "kind": "trip",
      "credit": "Kerle.reisen",
      "source_url": "https://www.kerle.reisen/sardinien-gaysegeln"
    }
  },
  {
    "event_id": "eb0372b8-8219-401d-8cad-6cdde451f1a1",
    "title": "Spartacus Gay Cruise 2026: Baltic Sea",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/62/KielerStadtzentrumLuftaufnahme.jpg/960px-KielerStadtzentrumLuftaufnahme.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Kiel",
      "credit": "Klaas Ole Kürtz (Drbashir117)",
      "source_url": "https://commons.wikimedia.org/wiki/File:KielerStadtzentrumLuftaufnahme.jpg",
      "license": "CC BY-SA 2.5",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.5",
      "checked_at": "2026-12-15"
    },
    "replace_tour_placeholder": true
  },
  {
    "event_id": "eb1c7257-433a-44cd-937f-85990d90add0",
    "title": "Croatia Pride Sailing Holidays from/to Split",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg/960px-Marina_Ka%C5%A1tela_I_%2841189931530%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Croatia",
      "credit": "Michael Staats from Duisburg, Germany",
      "source_url": "https://commons.wikimedia.org/wiki/File:Marina_Ka%C5%A1tela_I_(41189931530).jpg",
      "license": "CC BY-SA 2.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/2.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ebc88699-99c5-47a8-bdfb-80408f436a0e",
    "title": "DIVA Destinations: Journey to the Antarctic 2029",
    "image_url": "https://images.squarespace-cdn.com/content/v1/643ff6cb09c589715c0e7366/1779968776090-MWUPO4TSZLPSD47AGNJF/SeaKayakers_KinnesCove_AcaciaJohnson.jpg",
    "image_metadata": {
      "alt": "Journey to the Antarctic 2029",
      "kind": "trip",
      "credit": "DIVA Destinations",
      "source_url": "https://www.divadestinations.co.uk/upcoming-lesbian-travel-groups/antarctic-adventure"
    }
  },
  {
    "event_id": "ec337691-cbc6-46f4-b0f1-98c9f48fccbe",
    "title": "Gay Greece Nude Sailing Cruise: Spetses – Epidaurus – Athens",
    "image_url": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg/1280px-Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Greece",
      "credit": "A.Savin",
      "source_url": "https://commons.wikimedia.org/wiki/File:Attica_06-13_Athens_50_View_from_Philopappos_-_Acropolis_Hill.jpg",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ecc2fdef-abac-4314-b80a-0ee39c261f47",
    "title": "New Zealand & Australia Gay Daddy Cruise 2028",
    "image_url": "https://adonisholiday.com/cruises/Daddy_Cruise/New_Zealand/New_Zealand_Gay_Daddy_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://adonisholiday.com/cruises/Daddy_Cruise/New_Zealand_Gay_Daddy_Cruise.html",
      "credit": "adonisholiday.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ed51843d-5372-415d-9a48-04ddd8ccdcb9",
    "title": "French Riviera Nude Gay Cruise (Sep 4)",
    "image_url": "https://happygaytravel.com/cruises/GaySail/French_Riviera/Visit_Cote_dAzur.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/GaySail/French_Riviera_Gay_Cruise.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ee3c91dd-6332-464d-ae9f-5d5ed8abe1d6",
    "title": "Brand g Vacations: 2027 Castles of the Rhine River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2023/10/Inveraray-Castle-2.jpg",
    "image_metadata": {
      "alt": "2027 Castles of the Rhine River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-castles-of-the-rhine-river-cruise/"
    }
  },
  {
    "event_id": "eec16ba6-c395-4c18-aff5-60b3bc9f0b28",
    "title": "Backstreet Boys Cruise 2014",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Miami",
      "credit": "Joshua Peacock jcpeacock",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "license": "CC0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "ef354db5-c2b6-4877-8245-78126e481cd5",
    "title": "Brand g Vacations: 2028 India & The Ganges River Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2020/11/India-1-1024x683.jpg",
    "image_metadata": {
      "alt": "2028 India & The Ganges River Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-india-the-ganges-river-cruise/"
    }
  },
  {
    "event_id": "efa7533f-23ec-4c60-88e3-906e63bb89f2",
    "title": "OUTbound: African Safari Cruise",
    "image_url": "https://iamoutbound.com/wp-content/uploads/2025/09/27E-Africa-scaled.jpg",
    "image_metadata": {
      "alt": "African Safari Cruise",
      "kind": "trip",
      "credit": "OUTbound",
      "source_url": "https://iamoutbound.com/africa-safari-cruise/"
    }
  },
  {
    "event_id": "f110ef51-0567-45ba-a116-1574f01a221b",
    "title": "Out Of Office: India and the Ganges: Gay River Cruise",
    "image_url": "https://img.queer.guide/country-images/f265b6f83efbbbef7e59b1fc0d571357aaa25f177080aac90807531a1056d094.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "India",
      "credit": "Ghoshavijit21",
      "source_url": "https://commons.wikimedia.org/wiki/File:Flaring_Freedom.jpg",
      "license": "CC BY-SA 4.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f1cd521f-8042-4679-bccb-c68c8e5ad258",
    "title": "BearCruise: Best of the British Isles Bears & Gay Cruise 2027",
    "image_url": "https://www.bearcruise.com/wp-content/uploads/2017/07/bc_homeogo.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.bearcruise.com/british_isles_2027/",
      "credit": "BearCruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f23ddea4-e22d-4bed-9b92-1508fe9b4b0a",
    "title": "Adventure Bears: Germany Magical Christmas Markets Bears Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/52/Nuremberg%2C_view_from_Sinwell_Tower_2012.06.16_-_panoramio.jpg/960px-Nuremberg%2C_view_from_Sinwell_Tower_2012.06.16_-_panoramio.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Germany",
      "credit": "YuTrofimov",
      "source_url": "https://commons.wikimedia.org/wiki/File:Nuremberg,_view_from_Sinwell_Tower_2012.06.16_-_panoramio.jpg",
      "license": "CC BY 3.0",
      "license_url": "https://creativecommons.org/licenses/by/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f281a11d-a44c-40b1-92c0-437797ead7e1",
    "title": "Out Adventures: Croatia Gay Dalmatia Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/18-07-19-update-Croatia-rev-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Croatia Dalmatia Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/croatia-gay-dalmatia-cruise/?departure=59500"
    }
  },
  {
    "event_id": "f2b55e3a-f288-47c4-9d07-e0db22492ed8",
    "title": "All Out Vacations: Prague & Out on the Romantic Danube Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/AllOutVacations/Romantic_Danube/Out_On_The_Romantic_Danube_Gay_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/AllOutVacations/Out_On_Danube_Gay_Cruise.html",
      "credit": "All Out Vacations",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f3958523-195d-43e0-95e7-5f95e3615704",
    "title": "Virgin Voyages: Pride 2027",
    "image_url": "https://vvinsider.com/wp-content/uploads/2026/12/Virgin20Voyages20to20Launch20Pride20Voyage20in20June202027-172617071225.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://vvinsider.com/virgin-voyages-to-launch-pride-voyage-in-june-2027/",
      "credit": "Virgin Voyages",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f3c30637-fde7-4be6-8924-5b81fc8959ff",
    "title": "GaySail: French Riviera Gay Sailing Cruise (Jun 19)",
    "image_url": "https://img.queer.guide/country-images/487af37f7966745def785bac0304d78a2c280202f20eb3d95d77587fdb89ef2f.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "France",
      "credit": "Euronewsweek Media",
      "source_url": "https://www.pexels.com/@euronewsweek-media-2160861246",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f3f07fc6-7f08-4f02-b680-abba59524fbc",
    "title": "Tahiti, French Polynesia Gay Sailing Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/32/Raiatea_2008.JPG/960px-Raiatea_2008.JPG",
    "image_metadata": {
      "kind": "destination",
      "location_name": "French Polynesia",
      "credit": "United144",
      "source_url": "https://commons.wikimedia.org/wiki/File:Raiatea_2008.JPG",
      "license": "CC BY-SA 3.0",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f5f4a4a6-0190-4bd1-b77d-599cc0be136f",
    "title": "Olivia: 2028 Spain & Italy Luxury Cruise",
    "image_url": "https://www.olivia.com/uploads/trips/94/thumbnails/GettyImages-2165594474_Tuscany_larger_0_1200x1200.webp",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.olivia.com/explore-trips/2028-spain-and-italy-luxury-cruise",
      "credit": "Olivia",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f6162653-954a-4de8-9891-19d39846475b",
    "title": "Greece Peloponnese Gay Sailing Cruise (Sep 18)",
    "image_url": "https://happygaytravel.com/tours/Gay_Tours/Greece_Gay_Sailing/Greece_Peloponnese_Gay_Sailing_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/tours/Gay_Tours/Greece_Gay_Sailing.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f6632d40-ebb2-4dfa-9b22-de4130235b10",
    "title": "Pied Piper Travel: Christmas and New Years Caribbean Cruise",
    "image_url": "https://www.piedpipertravel.com/img/cruises/PPT_Caribbean_7353237.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.piedpipertravel.com/gaygroupcruises/cruise-info.php?id=823",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f67a7dbe-9774-4e9c-9185-67792c5aabe3",
    "title": "Sail in Greece: Athens Harmony Greek Islands All-Gay Cruise",
    "image_url": "https://happygaytravel.com/cruises/Greece/Harmony/Harmony_Greek_Islands_Gay_Cruise.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Greece/Harmony_Greece_Gay_Cruise.html",
      "credit": "Sail in Greece",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f78a7a5e-31f9-488a-94f5-92d4dc4f94ab",
    "title": "Bermuda Gay Daddy Cruise 2027",
    "image_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Bermuda_27/Bermuda_Gay_Daddy_Cruise_2027.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Daddy_Cruise/Bermuda_Gay_Daddy_Cruise_2027.html",
      "credit": "happygaytravel.com",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f7af6e76-a19a-47e7-9057-034e311afd50",
    "title": "Sardinia & Corsica Gay Pride Sailing Holidays (Aug 28)",
    "image_url": "https://img.queer.guide/country-images/8c81256cb63c7dc5abd0760b1e720de933670754e77094fd991686bcf92e2ffb.jpg",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Italy",
      "credit": "Giuseppe  Di Maria",
      "source_url": "https://www.pexels.com/@giuseppe-di-maria-163888120",
      "license": "Pexels License",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f801eca0-3a81-4dc1-a7c8-710cdbfa75bc",
    "title": "Out Adventures: Croatia Gay Dalmatia Cruise",
    "image_url": "https://outadventures.com/wp-content/smush-webp/2019/08/18-07-19-update-Croatia-rev-thumb.jpg.webp",
    "image_metadata": {
      "alt": "Croatia Dalmatia Cruise",
      "kind": "trip",
      "credit": "Out Adventures",
      "source_url": "https://outadventures.com/gay-tours/croatia-gay-dalmatia-cruise/?departure=55000"
    }
  },
  {
    "event_id": "f96feb5c-e956-4c4e-85af-365c995f9ae8",
    "title": "GaySail: Croatia Luxury Nude Gay Sailing Cruise, Dubrovnik to Split",
    "image_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Dubrovnik",
      "credit": "Dubrovnik",
      "source_url": "https://images.unsplash.com/photo-1555990793-da11153b2473?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxEdWJyb3ZuaWslMjBDcm9hdGlhJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDI5M3ww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "f9cc1e88-baf8-46cd-8a02-9ff986043f52",
    "title": "VACAYA: 2027 Europe Pride River Cruise",
    "image_url": "https://cdn.myvacaya.com/wp-content/uploads/2026/04/Social-share-image-2027-Europe-Pride-Cruise.jpg?x30680",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.myvacaya.com/trip/europe-pride-river-cruise-2027/",
      "credit": "VACAYA",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "fbd3f2e5-c16a-4ef8-9091-72a64a5941fd",
    "title": "Brand g Vacations: 2027 Luxury Greek Isles Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2025/09/rhodes-4404841_1280-1024x576.jpg",
    "image_metadata": {
      "alt": "2027 Luxury Greek Isles Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2027-luxury-greek-isles-cruise/"
    }
  },
  {
    "event_id": "fc40efcd-4af6-4347-bd1a-d9ba773356fb",
    "title": "Diva: Croatia Deluxe All-Lesbian Cruise 2028",
    "image_url": "https://happygaytravel.com/cruises/Diva/Croatia_28/Croatia_Deluxe_Lesbian_Cruise.png",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://happygaytravel.com/cruises/Diva/Croatia_Lesbian_Cruise_28.html",
      "credit": "Diva",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "fd48c925-d5d9-4f85-a3f0-e265d18c2270",
    "title": "Brand g Vacations: 2028 Philippines, Taiwan and Japan Luxury Cruise",
    "image_url": "https://www.brandgvacations.com/wp-content/uploads/2026/10/18-Japan-Giesha-1024x627.jpg",
    "image_metadata": {
      "alt": "2028 Philippines, Taiwan and Japan Luxury Cruise",
      "kind": "trip",
      "credit": "Brand g Vacations",
      "source_url": "https://www.brandgvacations.com/trip/2028-philippines-taiwan-and-japan-luxury-cruise/"
    }
  },
  {
    "event_id": "fdd52db3-2c6a-4444-a369-ad79670bae83",
    "title": "Source Journeys: Journey to Antarctica (Atlas World Navigator)",
    "image_url": "https://images.unsplash.com/photo-1726510423030-db343e0d448a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxVc2h1YWlhJTIwQXJnZW50aW5hJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDE2OHww&ixlib=rb-4.1.0&q=80&w=1080",
    "image_metadata": {
      "kind": "destination",
      "location_name": "Ushuaia",
      "credit": "Ushuaia",
      "source_url": "https://images.unsplash.com/photo-1726510423030-db343e0d448a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3wzMjMwMDB8MHwxfHNlYXJjaHwxfHxVc2h1YWlhJTIwQXJnZW50aW5hJTIwY2l0eSUyMHNreWxpbmUlMjBhcmNoaXRlY3R1cmV8ZW58MHwwfHx8MTc3OTcxMDE2OHww&ixlib=rb-4.1.0&q=80&w=1080",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "fdf3d576-7cee-477a-9774-6af3cd0b2c64",
    "title": "Pied Piper Travel: Independence Day Celebration Cruise",
    "image_url": "https://www.piedpipertravel.com/img/cruises/PPT_Fireworks_9941983.jpg",
    "image_metadata": {
      "kind": "trip",
      "source_url": "https://www.piedpipertravel.com/gaygroupcruises/cruise-info.php?id=818",
      "credit": "Pied Piper Travel",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "fe133b52-b16d-4319-a021-b62a36304da8",
    "title": "Lesbians Aboard: Arctic Circle & Norwegian Fjords",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/23/Autumn_landscape_near_Gullesfjordbotn%2C_Hinn%C3%B8ya%2C_2010_September.jpg/1280px-Autumn_landscape_near_Gullesfjordbotn%2C_Hinn%C3%B8ya%2C_2010_September.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Ximonic (Simo Räsänen)",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:Autumn_landscape_near_Gullesfjordbotn,_Hinn%C3%B8ya,_2010_September.jpg",
      "location_name": "Norway",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0"
    }
  },
  {
    "event_id": "fed61962-2346-4575-a604-464a5e8865ff",
    "title": "Pride Sailing Holidays: Sardinia & Corsica Sailing",
    "image_url": "https://www.pridesailingholidays.com/wp-content/uploads/2026/12/pride-sailing-rainbow-flags-on-deck.jpg",
    "image_metadata": {
      "alt": "Sardinia & Corsica Sailing",
      "kind": "trip",
      "credit": "Pride Sailing Holidays",
      "source_url": "https://www.pridesailingholidays.com/#dates"
    }
  },
  {
    "event_id": "21129f57-98ac-4745-b9f2-000035359933",
    "title": "R Family Vacations: Castles along the Rhine & Amsterdam!",
    "image_url": "https://static.wixstatic.com/media/a968f8_d26665b3a7c34e388e443569bf983a2f~mv2.jpg/v1/fill/w_1017,h_1017,al_c/a968f8_d26665b3a7c34e388e443569bf983a2f~mv2.jpg",
    "image_metadata": {
      "kind": "trip",
      "credit": "KelliGregg Travel",
      "source_url": "https://www.kelligreggtravel.com/rhine-castles-overview",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "aca3d7cb-61c9-402d-a710-de1b0e18bfc1",
    "title": "R Family Vacations: Nordic & Icelandic Wonders Cruise! 2027",
    "image_url": "https://static.wixstatic.com/media/a968f8_266a925c9eae4431802704e9aeb57c3f~mv2.jpeg/v1/fill/w_2232,h_1256,al_c/a968f8_266a925c9eae4431802704e9aeb57c3f~mv2.jpeg",
    "image_metadata": {
      "kind": "trip",
      "credit": "KelliGregg Travel",
      "source_url": "https://www.kelligreggtravel.com/iceland-cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "b730c9e9-9f9b-41d1-b253-dafd647d26c9",
    "title": "R Family Vacations: Timeless Wonders of Vietnam, Cambodia & the Mekong!",
    "image_url": "https://static.wixstatic.com/media/a968f8_6f0c736ce6e3467c93b6e2288ffaad69~mv2.jpeg/v1/fill/w_2500,h_1408,al_c/a968f8_6f0c736ce6e3467c93b6e2288ffaad69~mv2.jpeg",
    "image_metadata": {
      "kind": "trip",
      "credit": "KelliGregg Travel",
      "source_url": "https://www.kelligreggtravel.com/vietnam-cruise",
      "checked_at": "2026-12-15"
    }
  },
  {
    "event_id": "5cdae5ad-ce38-4fd6-9def-575d91759437",
    "title": "Atlantis Tahiti Cruise",
    "image_url": "https://images.pexels.com/photos/10288161/pexels-photo-10288161.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940",
    "image_metadata": {
      "kind": "destination",
      "credit": "Sébastien Vincon",
      "license": "Pexels License",
      "checked_at": "2026-12-15",
      "source_url": "https://www.pexels.com/photo/scenic-view-of-trees-on-the-mountains-10288161/",
      "location_name": "French Polynesia"
    }
  },
  {
    "event_id": "93386e3f-d69a-4c09-bc24-5bc1b645c7ef",
    "title": "Gay Sailing Cruise Saint Martin",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/61/Concordia%2C_Marigot%2C_Collectivity_of_Saint_Martin_-_panoramio_%281%29.jpg/960px-Concordia%2C_Marigot%2C_Collectivity_of_Saint_Martin_-_panoramio_%281%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Luboš Holič",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:Concordia,_Marigot,_Collectivity_of_Saint_Martin_-_panoramio_(1).jpg",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "location_name": "Saint Martin"
    }
  },
  {
    "event_id": "e06a8f5e-9d10-40d0-b7e8-84efa0e5a857",
    "title": "Gay Nude Sailing Cruise",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/6/61/Concordia%2C_Marigot%2C_Collectivity_of_Saint_Martin_-_panoramio_%281%29.jpg/960px-Concordia%2C_Marigot%2C_Collectivity_of_Saint_Martin_-_panoramio_%281%29.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Luboš Holič",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:Concordia,_Marigot,_Collectivity_of_Saint_Martin_-_panoramio_(1).jpg",
      "license_url": "https://creativecommons.org/licenses/by-sa/3.0",
      "location_name": "Saint Martin"
    }
  },
  {
    "event_id": "c133e97c-6ac3-4f2a-b576-23e01e599a4e",
    "title": "Lesbians Aboard: Alaskan Getaway 2027",
    "image_url": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/36/SeattleI5Skyline.jpg/1280px-SeattleI5Skyline.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Cacophony",
      "license": "CC BY-SA 3.0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:SeattleI5Skyline.jpg",
      "location_name": "Seattle",
      "license_url": "http://creativecommons.org/licenses/by-sa/3.0/"
    }
  },
  {
    "event_id": "faa53f4d-c976-418a-b0b6-2e0d41663c0f",
    "title": "Lesbians Aboard: Valentine's Single Mingle 2028",
    "image_url": "https://img.queer.guide/city-images/260d2820bac025e3c866efb3b6ac2be7023a519245fdaeaa6768af2bcf564f75.jpg",
    "image_metadata": {
      "kind": "destination",
      "credit": "Joshua Peacock jcpeacock",
      "license": "CC0",
      "checked_at": "2026-12-15",
      "source_url": "https://commons.wikimedia.org/wiki/File:Miami,_United_States_(Unsplash_DOdp8RKBfcw).jpg",
      "location_name": "Miami"
    }
  }
]
$cruise_photos$::jsonb) as x(event_id uuid,title text,image_url text,image_metadata jsonb,replace_tour_placeholder boolean);
update public.events e set images=array[p.image_url],field_provenance=coalesce(e.field_provenance,'{}'::jsonb)||jsonb_build_object('cruise_photo',p.image_metadata)
from _cruise_photos p where e.id=p.event_id and e.event_type='cruise' and e.duplicate_of_id is null and coalesce(array_length(e.images,1),0)=0;
-- Replace imported vector badges and disclaimer icons with verified photographs.
update public.tour_departures t set image_url=p.image_url,image_metadata=p.image_metadata
from _cruise_photos p where p.replace_tour_placeholder and t.event_id=p.event_id and t.image_url ~* '(\.svg($|\?)|Disclaimer-Icon)';
do $photo_contract$
declare definition text; select_anchor text:='e.ticket_url, e.images, e.city_id,'; json_anchor text:=$a$'image',             b.images[1],$a$;
begin
 definition:=regexp_replace(pg_get_functiondef('public.list_cruises(date,date,text,text,text,uuid,integer,integer,boolean,integer,integer,boolean,text)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position('as image_metadata' in definition)>0 then return;end if;
 if position(select_anchor in definition)=0 or position(json_anchor in definition)=0 then raise exception 'Cruise list image contract changed';end if;
 definition:=replace(definition,select_anchor,select_anchor||$a$ e.field_provenance->'cruise_photo' as image_metadata,$a$);
 execute replace(definition,json_anchor,json_anchor||$a$ 'image_metadata',b.image_metadata,$a$);
end $photo_contract$;
commit;
