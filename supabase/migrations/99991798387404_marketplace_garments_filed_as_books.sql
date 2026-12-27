-- Twelve garments still shown in Books and Art.
--
-- Before 2026-12-25 the tag engine's department classifier matched a bare "print"
-- ("Y2K print") and read title + description as one string, so garments got the
-- label "Books and Art" (fixed in #7249). The v4 taxonomy already overrode the
-- department for 325 of the 340 garment-titled listings carrying that label; these
-- 12 still show department books_art. The engine will not revisit them: "Books and
-- Art" and apparel are the same rating, so it keeps the existing label.
--
-- Each gets a specific merchant-style label. A dry run on prod (rolled back) re-derived
-- all 12 as department apparel: 11 in group tops (fine shirts_blouses or tanks) and the
-- dress in group apparel; content_rating unchanged (sfw). "Apparel and Accessories"
-- was tried first and filed them under accessories, one shirt under fine "flags".
--
-- Read by hand. Three other matches are real books and are excluded by id:
-- "Tank-Topped Bum Boy", "Dress Codes for Small Towns", "The Boy in the Dress".

select set_config('app.actor', 'migration:99991798387404', true);

update public.marketplace_listings l
   set subcategory = v.label
  from (values
    ('7373baa0-f5fe-445c-b235-84b2113919f4'::uuid, 'Tops'),    -- Ancient Greek Lovers Pride Y2K Print Hawaiian Shirt
    ('e98be3c7-16bb-4a57-8362-4cde87510ca7'::uuid, 'Tops'),    -- Cum In Me Bro Low Arm Shredder Tank
    ('528adc78-4b7b-4f86-b408-428f5d749618'::uuid, 'Tops'),    -- Genderqueer Flag Pride Y2K Print Hawaiian Shirt
    ('a81efd79-daad-4295-ad9b-4bb5ef0b7cf4'::uuid, 'Tops'),    -- Glowing Rat On Mushroom Y2K Print Hawaiian Shirt
    ('8f23d859-1daf-495b-84aa-c68e3ac378fd'::uuid, 'Tops'),    -- I Love S Bears Y2K Washed Muscle Tank
    ('e2306362-ec7a-4639-992b-86c929bb7f7c'::uuid, 'Tops'),    -- Just The Tip Low Arm Shredder Tank
    ('df8cc9f8-e813-4afc-bdec-d51f8d068efb'::uuid, 'Tops'),    -- Leader ID Party Singlet Queen
    ('24bb437a-f10d-4a05-8c24-8417bc341e3e'::uuid, 'Tops'),    -- Linked Hearts Pride Y2K Print Hawaiian Shirt
    ('58f95447-b023-4a90-834b-a7c5525354d2'::uuid, 'Tops'),    -- Retro Carabiner Star Pride Y2K Print Hawaiian Shirt
    ('6c5e5282-d66d-4440-b0ed-73f5729cb3fa'::uuid, 'Tops'),    -- Single As Fuck Low Arm Tank
    ('899ba11f-2490-4a97-9b06-aecbae020136'::uuid, 'Dresses'), -- Stars Dress
    ('a9dfac08-0eb1-4141-bdc6-4a946824c28b'::uuid, 'Tops')     -- Tropical Fruit Pride Y2K Print Hawaiian Shirt
  ) v(id, label)
 where l.id = v.id
   and l.subcategory = 'Books and Art';
