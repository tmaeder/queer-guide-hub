-- Decisions reviewed against public publisher captures for completed events.
-- The source ID and digest bind each decision to the reviewed occurrence and copy.
create function api_private.completed_publisher_tag_decisions()
returns table(proposal_id uuid,source_id uuid,slug text,copy_hash text,verdict text,basis text,evidence_kind text,excerpt text)
language sql immutable set search_path='' as $fn$
  select v.proposal_id::uuid,v.source_id::uuid,v.slug,v.copy_hash,v.verdict,v.basis,v.evidence_kind,v.excerpt
  from (values
    ('016edb75-d865-4eb3-9936-6eea38cdf07e','8a154b3a-1ce7-47bc-a0cf-439b48268fae','leather','f57f00a582c8e75776e6356b3000b982','approve','attire','publisher-capture','Quimica 12 - 41015 Sevilla) Sports - Urban - Clubbers - Leather - Rubber - Army - Jockstraps - Underwear - Naked www.intothetank.o'),
    ('d320dc5a-45c7-4016-87d4-2ea3e6f5ed72','a626da6a-2fd5-4a16-be1e-6b6ddb54f21b','leather','68568bf423472740e6d0d70a61a5ddab','approve','attire','publisher-capture','LIZAR CUALQUIER TIPO DE UNIFORME ★★★ militar, deportiva, Leather, ropa de goma, jockstraps, calzoncillos, médico, policía, bombero,'),
    ('2f2a3d25-45cb-4092-9d15-282a2649af26','d9f7ca16-817e-4d65-be03-c2d1c74840cc','leather','090bd43a62a841a92995232b6529a848','supersede','organizer-or-credit','publisher-capture','Cascadia Leather Rising Productions presents the 2015 Northwest Puppy and Handler C'),
    ('b3ba3963-8d8e-4d64-a62f-29111737a2f2','2288bb0f-7b85-4ffe-a3be-a80884927652','leather','de7f1169ec1de42fd4198277bfa00786','approve','attire','publisher-capture','EE Champaign Toast LIVE DJ MONEY BALLOON DROP! Keywords: Leather, Gear, Sports, Bear, Latex, Uniform, Business, Formal, Casual, Lum'),
    ('cf94897f-de92-431f-8642-b98a0196defa','b44c14c7-c59c-4237-b2b2-8c9d722a04db','leather','0453dd75d6f469b0050dfa9b5e30a4fa','approve','program','publisher-capture','rance, Soul of Pride African Diaspora Stage and Village, Leather Alley, Asian & Pacific Islander Community Pride Stage & Pavilion,'),
    ('65e74b9f-c29c-4af9-a88a-693347f156df','48434812-957c-48fa-a4c8-cf40aa324f54','leather','92ed48ce6ee09be7cafe79ed41bb9df0','supersede','unrelated-use','publisher-capture','be.com/user/HoneySoundsystem/videos GODDOLLARS Raised in leather by lesbian wolves Facebook: https://www.facebook.com/GODDOLLARS So'),
    ('792ea2a9-cefb-4654-9c2e-7a77319e5030','1dfcfac3-d583-46dd-b7bf-7c681f47a5d9','leather','85d24f17c841edae215df485f7e64a9d','supersede','organizer-or-credit','publisher-capture','Have questions about PrEP? Want to meet Mr. Los Angeles Leather 2014? Join us for a weekend of PrEP awareness and conversation! On'),
    ('2f19a85e-b920-4236-966c-4c5472b41e6d','49e7b495-abce-4f93-86fd-0fa01459b209','leather','26eddafb3d31d9f7cbfafd42623ce06a','supersede','advertising-or-other-event','publisher-capture','for purchase in San Francisco at BODY on Castro and Mr S Leather in SoMa. $40 (full price) tickets will be available for sale at th'),
    ('8be67de1-05ec-49d8-8db6-e1b92b460b87','bf131ee1-2ea8-4c54-b157-fb5b067c4a57','leather','448b7747216c607abab1ab257dcec178','approve','program','publisher-capture','Mid-Winter Leather Convergence'),
    ('e7da87cb-08a7-477d-b359-79b51e100648','f3b0d672-13d7-404e-89d8-058497060da8','leather','d5a9c48d55886cc04b1071bdc72405c3','approve','program','publisher-capture','iNrg dance floor, Beer Gardens, Cool Zone for those 55+, Leather Realm, Interfaith Pavilion, Art of Pride (LGBT local artists), You'),
    ('45838cf2-fb5c-4524-b197-0f7ee2bcc0b1','9c4e4fb9-74a2-4b98-8b01-556577225fc9','leather','988de598236b099d1fa20b2fa2330f0b','approve','attire','publisher-capture','e best way to see in ANZAC Day. Dress: Casual, Military, Leather, Rubber, Gear Free entry | Men only VCAT H18/2018 2going Tweet'),
    ('b3fe1a84-4968-40d4-be8f-8eec8e5526c8','5407b025-4c4b-4581-a658-a28e38c220ba','leather','0ee43824b1552032bbaa1e3f616ff533','supersede','organizer-or-credit','publisher-capture','oudness Female Favorite - Alison Foster! Also - The CSRA Leather Bears will auction off some the hottest grown men they can find as'),
    ('31a2fa6e-a5a9-4855-ba10-ffa947a99145','d8620c1b-4e9f-46ff-b64b-73561970bb95','leather','31cec5dcac77820bb02ec7be5476aeb7','approve','attire','publisher-capture','your head! DJ MATT SPHAR spinning the grooves! Black or Leather attire encouraged. DANCE, DANCE, DANCE! 13going Tweet'),
    ('6319536f-d142-459d-b719-aa60387e1bb2','d34a8e5b-0a5e-46c6-a1f7-12b0d83e148e','leather','9a183d01e1eff86fa5b3217410ab305e','approve','program','publisher-capture','oney (Alexa Fraser-Herron) at the Door Sponsored by Mr-S-Leather http://sfbaloney.com Tickets: http://sfoasis.com/event.cfm?cart&id'),
    ('20792d78-d483-4c94-984e-5481b7d763f3','faecee26-7e81-4b1a-929f-aa734c5a2fae','leather','1e998dcc5c5550ca953e31c271325350','supersede','unrelated-use','publisher-capture','and lace-up boots. You can hear the constant sound of a leather whip making contact with some poor souls tender skin. There is fog'),
    ('cb72744f-40fe-43f9-970a-ebf59e6a4ac9','a7b75ccd-809e-40b6-94e6-8f9eff836dd5','leather','23a43783652105434945157dbc1c6bf4','approve','program','publisher-capture','the Bear Bust we''re making it MARDI GROWL! It''s a bear & leather style Mardi Gras celebration you won''t want to miss! Come out and'),
    ('f15ffca1-b6b3-4e24-9fbb-8c3668ad3cd3','7ac1427c-6dd0-463e-bd2e-8f8ff6c8b0e4','leather','3f09ba947849d91e846fc260c873ea5c','supersede','advertising-or-other-event','publisher-capture','own), Bil Todd (RAW DC) $15 tix at Bearracuda.com, Mr. S Leather or BODY on Castro Lighting by: Robert Sanders (RAGErLAZER) Hey guy'),
    ('0ac91f69-54b0-4886-9006-6319912cfc6e','81baf866-cc61-4d32-8dac-29ab2059a959','leather','d2ed95e82daba5e455775fec4d83eae9','supersede','advertising-or-other-event','publisher-capture','ORKS - 161 Erie, San Francisco $20 advanced tix at Mr. S Leather or BODY after Sept 1st or Bearracuda.com NOW Main Room: Exclusive'),
    ('a9bde458-9e8a-498b-b0ff-b8e0a00d8fa4','88335787-3701-42cf-b75b-0fae5c5bea4a','leather','5e3bcb330073e8d6228cd5ec36a9e496','approve','program','publisher-capture','its signature event every year around Easter. The theme, leather, and pool parties are a magnet for bears the world over, an...'),
    ('a269bca5-447e-4172-8865-8f0defa568db','c51162f3-ad99-4fa3-b228-e568ae4081cb','leather','f2a9f73cd59ad09ad0367f55e56e1105','supersede','organizer-or-credit','publisher-capture','als courtesy of Absolut, Jameson, Jager and Miller! Mr-S-Leather looks for our gogos, courtesy of Santiago Salsido and a fast-paced'),
    ('87a2f53a-45b6-49b1-930e-71158e070413','fcbe020e-4111-4b53-9224-45249470a57c','leather','f2e4c74882dc985f09455cc60b1f5699','supersede','organizer-or-credit','publisher-capture','Dandies will be back, showing SF how SoMa does it! Mr. S Leather will be gearing up our gogo troupe, Brent will pull no stops with'),
    ('9fc5991c-2650-4223-b246-3a4c4c9febdf','3f5db6fe-ba5d-48f8-862b-34f949206668','leather','d7555ff491ec6861f7464c94554349e3','supersede','organizer-or-credit','publisher-capture','hush little Walter, don''t you cry." Santiago from Mr. S Leather can''t wait to outfit our gogo pigs with the slickest and sickest g'),
    ('61d7fed1-ad8f-4cbf-972e-726312019650','cc6e7207-0d26-4b30-9dc4-d845e6d5533d','leather','732a10f72b4d29dbd9c58e4898f57e8d','approve','program','publisher-capture','Join us for one of the best leather events in St. Louis! It''s a weekend of fun, food, games, parties,'),
    ('7854eb26-2eb8-466a-a02e-5eb7e22d96fe','91e301ee-6a96-43c4-b6f0-6dd94420b915','leather','91d7515bfe1386ed45fa3a2d13b6bb8b','approve','attire','publisher-capture','ottest crowd in Hawaii! Come dressed in your best black, leather, rubber, spandex or gear! We''ve moved to Waikiki! Look to the Blac'),
    ('152d7e4a-e4ee-4ee9-8d41-95fad4a9b4f6','a02cb7d1-6bfd-4888-8007-37b7e4142b4c','leather','23a8f2b470e93bc5dc7277b32487edfe','supersede','organizer-or-credit','publisher-capture','o transform the back room. Our guest GoGo Dancers: Pat N Leather and Eve Volution More events at Q Bar» 8going Tweet'),
    ('0b11cad7-5962-4945-b1d3-4de6990e0556','2dae90dc-a847-4222-b0fb-128c71ce851c','leather','d097cd5866dfbc8b2ab8d3e1aa2aa0a0','supersede','unrelated-use','publisher-capture','ughout the collection including; “future suede”, “future leather” and “future wool”, which are superior to less durable fibers deri'),
    ('cb4d44c8-740e-477b-bc12-0ba6528972cb','d7c5554c-f761-4ca1-a452-a20ccdbfe333','leather','ac5d1165a18f4bd8985f0a6c2cc7e077','supersede','organizer-or-credit','publisher-capture','nous Pariah Leo the Human Gumby, Little Brooklyn, Stormy Leather, Deity DelGado, The Spill Sisters, Fancy Fan Cy Feast Lazlo Perlma'),
    ('4a432e08-4695-41d5-8e3c-56cd929ac577','f8770ff4-f55b-4a5d-a763-5c0e74812a25','leather','735434fcc50a0df27585e068a1080c83','supersede','organizer-or-credit','publisher-capture','m/) The Watergarden (http://www.thewatergarden.com/) and Leather Masters San Jose (http://www.leathermasters.com/) Make sure you ch'),
    ('eeb29a64-98f6-4fa4-a1f0-fa61b3250569','9edab481-848e-49ff-b351-be8aa8bb71f6','leather','69239ac966d2db5372d75709643a8f29','approve','program','publisher-capture','e raffle for General Admission Tickets to the Northbound Leather Ltd. Fashion Show SCANDAL. Lash For Cash: For a donation participa'),
    ('82e9b00f-b284-4392-a63e-09444f3c8d18','6ea2b509-78ae-4fa4-9eb2-e475696946d3','leather','aafd048705182ec13848042249588559','approve','program','publisher-capture','CHOMP - Leather Benefit for Our LGBT Center''s HIV Services'),
    ('0319596e-3d8d-456c-a5da-a4f9b4254d42','76992465-74d1-44da-a351-e637094b0067','leather','f91c60f69bcf75b0793ce277a078c6e0','supersede','advertising-or-other-event','publisher-capture','friends who are going Location More events in Melbourne Leather Lungs: Son of a Preach... Hares Hyenas 9pm-10pm 155 going Jan 18 -'),
    ('0e34fc5f-aa8d-4db8-a305-f97b43025c17','b4308ef5-b83d-4a62-960b-c791901560bd','leather','63192b25ea74f5890fa965e545d30379','approve','program','publisher-capture','Cleveland Leather Awareness Weekend (CLAW) 12! Hosted again this year at the Hilton-'),
    ('546054e7-212d-4753-9908-70a35ea300f6','99dbd12a-28f0-4b6d-918e-313fdc2333f5','leather','26cc75c15f6dbade2061d2bdf88a579e','approve','attire','publisher-capture','os DJ Mikey Cee - DJ Dirty Nelly DRESS CODE ENCOURAGED ! Leather, Rubber, Uniform, Sports MEMBERS - $20.00 (SOLD OUT PRE-SALE - $25'),
    ('634e6fbf-5893-4870-aeb5-f1319fd45b13','22f24326-98ed-4b05-aa4f-2917472816ce','leather','4b2d8457ecda4402b62c2262397efbff','approve','attire','publisher-capture','lub -11am close. www.facebook.com/events/455522497842135 Leather, Denim, Sports Gear encouraged. DJ''s - Mikey Cee I DJ Bolt I Frank'),
    ('45c17aab-5532-4780-ab7f-af5a407193db','d41a97a3-33c9-421e-a25a-caf269f3f76c','leather','121d87e0f1e0ab15bfb420ecf5b8726a','approve','program','publisher-capture','beats. Come party with us and help us continue BRINGING LEATHER BACK TO CASTRO. More events at Edge» 13going Tweet'),
    ('8df32100-8693-4638-8673-a4de44c8a225','0a978294-d9a8-44bb-95c4-9d053f3556bd','leather','bfd73857c83dafcce45c01b192da1170','approve','program','publisher-capture','ub night, Jello shots, beer bust and brotherhood for the Leather/Levi community. club meeting for members, associate members and th'),
    ('fc58473b-a888-46ae-b19d-99fef44510e4','2d049ece-eed5-4e45-bb95-9931db94050c','leather','ed5fea87f6da466af7746c8025662d1d','supersede','advertising-or-other-event','publisher-capture','an''t miss the last of our parties before G.L.U.E. (Gear, Leather, Uniforms, Etc.) Weekend. The Theme is ETC. FETISH NIGHT! Pick you'),
    ('8277bc5c-c111-42b3-8ec0-98221b1db65d','5aa77173-9068-41b2-8e40-83085c1f8c61','leather','315254b71d3061cae7503f5fccd5e9f2','supersede','advertising-or-other-event','publisher-capture','The official countdown to G.L.U.E. (Gear, Leather, Uniforms, Etc.) weekend continues....! Join us this Saturday nigh'),
    ('5fab04fb-3d60-4775-a2bc-aa1a319d757b','993cd22f-be93-40e6-8a20-23698c85fbf9','leather','b887f7d81520ca3d98e8b18415eda538','supersede','unrelated-use','publisher-capture','ince we''ve begun transforming one of LA''s most notorious leather bars into our very own enchanted forest every first Friday of the'),
    ('a9bd1440-ed6e-4178-a57b-13a20db2949b','a6c5cd72-2e11-411d-b156-ae9750559bcf','leather','9f5f9fc82b16d903df45f51b8b46aa72','approve','attire','publisher-capture','hat: This traveling international party is for the bear, leather, pup, and gear daddies ... as well as the boys who love them. ...'),
    ('898a71cc-dd61-43db-8907-7f965f6e8342','bb8c0e4a-69c1-4514-8b24-92f8645dc2e9','leather','342f3c40143199bc9c660873d98f9025','approve','attire','publisher-capture','Dîner fetish'),
    ('3da2fb10-c138-4981-b0d6-b48eec79e3bf','7c04158a-ae76-4409-a19d-56db48d5c00c','leather','3f376e436443a47933bea4af77052963','approve','attire','publisher-capture','$2 wells/domestics. No cover before 8, without shirt, in leather OR disco attire. 9going Tweet'),
    ('fc2a969c-a27d-4491-ad46-c2f357a7b6d3','de536052-68de-452e-bc2d-fee17e11d7bb','leather','e4947fa6bca14aeb6c4d91f988a4416a','supersede','advertising-or-other-event','publisher-capture','____________________________________________________ T&A Leather www.facebook.com/TandAleather www.tandaleather.com Jumbie Art www.'),
    ('0a5b6a73-f901-4d74-9e51-79a963ca6275','831ae3a8-e719-4819-af6c-387f10c7e9a6','leather','9f8f6d5061d73b10c3e65d18964d239e','supersede','unrelated-use','publisher-page-rechecked','wearing a leather jacket'),
    ('3abc9ea5-8155-440e-b163-d0ae869c50aa','90b1f3b5-57de-4742-87cc-9348bd015e6a','leather','5a38b57df22f3ea5106487eb6bbd5638','approve','program','publisher-capture','JACKIE BEAT A Dance Party & Celebration of Drag, Filth, Leather & Glamour --------------------------------------------------------'),
    ('3be5b363-4c1d-4d8d-a569-b94f2acadda1','d0402cd5-4cfc-412d-88fa-30da3275b3d2','leather','1fea417bb6ad64fcfdc03245bc52389b','supersede','advertising-or-other-event','publisher-capture','Fair weekend make sure and go to V is For... Virgins in Leather *Folsom Street Fair Kick Off Party* brought to you by She Said ***'),
    ('3e55ddfc-6c38-496c-a283-86a37405e905','0e254ef7-e546-429b-80c6-e926669d9fd4','leather','b10a923253f58504a20aad70a5f49690','supersede','organizer-or-credit','publisher-capture','$2 wells/domestics, DJ JD Arnold behind the turntables. Leather provided by Bayou Bear Leather...." More from the organizers » Twe'),
    ('c22a4199-773f-45d0-9f6a-7407fc160edd','e5942746-7b96-4767-8bb2-a3b7503be3e8','leather','9cd075077b41a07c22bae3c4d84f5be9','supersede','unrelated-use','publisher-capture','start hanging at the Eagle! Check it out Pups, Bears and Leather People all in one place! Imagine that. Disclaimer: This is not a b'),
    ('7bd7b41f-ceda-4c57-a250-78cf02259bc7','be21d9d1-5e8d-4941-9c38-58ab85b44772','leather','4d7521fdac5504092dbb65f5a82a329d','supersede','organizer-or-credit','publisher-capture','On April 6,2014 join the Leather Fire Gryphon Emperor Robert Rodriguez n The Titanium R.A.M. Empres'),
    ('455b3d17-d5b1-4e11-af23-a4eaf4533eaf','0b9a0aa3-d4b4-42ba-a527-b9e4cfb25321','leather','2b8b4b69fef3c89b8e99dd758004588a','supersede','unrelated-use','publisher-capture','ing a screening of the only holiday movie with skintight leather bodysuits, a fervent appreciation for hair styling and topiary mai'),
    ('eb5f42ae-ef27-4a24-b36e-cdaa7ff005c8','d2a660c2-dd97-4670-957f-9324e6e0d4ca','leather','f1954b32bf77cc81f5806ca9f9195aa4','supersede','unrelated-use','publisher-capture','te Fashion week Brooklyn Style? Grit Gear is my wearable leather art line, pushing the boundaries of art and fashion to new heights'),
    ('26c9d10c-80f4-4d77-b110-cdd6856078c8','288e2523-701a-4ec4-9b9e-8635d4bb992f','leather','6153062accba98f19e5c179ffa6ef965','supersede','unrelated-use','publisher-capture','le supplies last, and 20% off any handbag, belt or small leather good. Shoe care demos will take place in-store. FAÇONNABLE | Join'),
    ('2b72bac6-2c63-463d-b00c-8e83760a5a54','e12521b9-a3b5-43bf-b641-0e8202c48547','leather','db339c58317e50d770e9e74046b58ac2','approve','attire','publisher-capture','month...Drink Specials for everyone in gear....L.U.R.E. Leather, Uniforms, Rubber, Etc. What would the Village People wear? Also P'),
    ('8d964d37-ccfc-4da9-9f7e-fbc94322c3c7','6f8522c8-e3f7-4430-9e2c-d291e4770542','leather','d902d9068384932deaaa483ee02e6d4f','approve','attire','publisher-capture','Dresscode is required, you can change at the lockers. - Leather - Rubber - Skin - Uniform - Jeans - Sportswear - Underwear - Naked'),
    ('2a3323a5-57eb-4890-a697-d2a9111b13e0','4d233139-ca1a-4653-ac8f-4441f84691b8','leather','3c176ec0f3c4e296cdcb8dcfdb4edb38','approve','attire','publisher-capture','Gear Up, Get Laid! Leathermen, Rubber Pups, Wrestlers, Jocks - what''s your fetish? Fly your frea'),
    ('13025df6-4208-4195-9211-173aa263b007','bf08bd83-42ac-482c-8b30-68f2014cad02','leather','09d4d4ffca8246c880f47fa0244df1bc','approve','program','publisher-capture','went Save Event Thursday Jul 13, 2017 · 6:15pm Lets get Leathered up with FOLK shirts and leather and a debrifing dinner at Cane Ros'),
    ('58196a82-5337-412a-bd74-369bdce12a6b','5679359d-7e8e-4837-958a-b2f878cbb4c8','leather','eb0fc3b13a378fcfcfcde515550fca31','approve','attire','publisher-capture','Leather daddies, leather pups, hairy hoarders, and cubs are all welcome at'),
    ('be5e17a1-4fc2-4d8b-bf7e-a9cfbf4b6cc6','ac8259c0-8c73-4239-814b-82621f9e80cc','leather','24789e4580ada713089bef0f4735162c','supersede','organizer-or-credit','publisher-capture','urbomb contest with prizes from our amazing sponsor Mr-S-Leather and Images and Porn via Lavender Lounge. Come have a hoot & a holl'),
    ('7ab6b42c-d90d-4ef4-9a5f-c348660051fb','1dd29654-b450-46bd-b979-7626a1829f44','leather','66aaeed8a5d7230550d2a0f94ee9e2b7','supersede','organizer-or-credit','publisher-capture','king hot Go Go Fur, Great FurBomb prizes ,courtesy Mr.S. Leather,naughty images and porn donation by Lavender Lounge, BearzBub on t'),
    ('7492bd77-31a6-4e99-9c02-ba4c3d6b4597','584d456f-25c5-4efb-a5e3-976c3ae68fb6','leather','3e0804e3997ce406d4ee7391b1746f4f','approve','program','publisher-capture','u''re into domination, submission, flogging, CBT, rubber, leather, or bondage, we''d love to have you. GearUp encourages all forms of'),
    ('009c6b02-e3cf-4ec6-986e-ef83da09ade3','a5ce75c7-f523-45b7-8281-8d531e20eada','leather','5c9b3c243c1ee4db47453f03152030cd','approve','program','publisher-capture','ever gear you need, and come party with Philly’s hottest leather men and athletes at Philly’s best, and only, gear party! Whatever'),
    ('8447e724-ea74-4719-878e-509122ae1341','24e88897-d58f-4dfa-b7c5-72dfc6944311','leather','161f3e7f06ecbffdf436e5424bcb919e','supersede','advertising-or-other-event','publisher-capture','e and enjoy giveaways of an iPad, Cellblock13 underwear, leather goods by Black Hawk Leather and more!! 9pm to very late on March 8'),
    ('a6a56ceb-3f1c-47df-be0b-5ea82e6202fb','61a4697f-7160-49a4-b8c1-6458523de0db','leather','413b3cef57f0e1ea79695101c7b49608','approve','program','publisher-capture','arty w/ Dru Bruin Friday, November 19, 10pm-4am GRRRRRR! Leather, Bondage, & BEARS - Oh My! Join us for our first ever Bear party,'),
    ('5bc694c0-2378-4e55-aa70-bc75ef5f8bdf','4e3bd242-9e8e-4a7d-8991-367611657d77','leather','8dc6ab7cbe8835ce449e83e7ccd877fd','approve','program','publisher-title','Hard leather Nice so Fétiche #8'),
    ('dab12fa8-71e8-40ee-aaba-80be06722930','0d665c96-0c29-4b74-b007-5e3a0616f4b2','leather','ea09d33a7ba1bebaccdc776aa8f49a4d','supersede','organizer-or-credit','publisher-capture','EN, LADIES, TRANNY''S, BEARS, JOCKS, MUSCLE BOYS, TWINKS, LEATHER DADDIES, BOYS, CIRCUIT QUEENS, CELESBIANS, DRAG QUEENS, LIPSTICKS,'),
    ('7ec0c161-b79b-4145-a7f3-2be455290974','8583221f-40f0-4eec-862e-6415ed1812cd','leather','c1559f0b0e5b83115497aaecb865cc3c','supersede','organizer-or-credit','publisher-capture','EN, LADIES, TRANNY''S, BEARS, JOCKS, MUSCLE BOYS, TWINKS, LEATHER DADDIES, BOYS, CIRCUIT QUEENS, CELESBIANS, DRAG QUEENS, LIPSTICKS,'),
    ('5f3b6444-6a73-43e5-b3c7-2e7bc5265281','33bcddbc-f5e8-49ad-9624-0c8a7751a8ef','leather','34b64f5e43e0b8fd5c6a3b709eb74f37','supersede','organizer-or-credit','publisher-capture','is is a fundraiser for the Broadway Youth Center and The Leather Heart Foundation. There will a costume contest, jello shots, our t'),
    ('38715ce9-a040-489f-807d-e6f7f900ac23','1a91abff-56a1-4096-9ec9-4862d2ac3e2a','leather','218c450a9f0042822570741db6265faf','approve','attire','publisher-capture','e) To qualify,audience costume must be in Latex, Rubber, Leather, Neoprene, Spandex, or similar associated fabrics. If in doubt ask'),
    ('0e0ee1ca-d9be-4768-94fe-fa76b1ade8b7','527bba01-9fa8-4061-9ea9-f431141ae539','leather','ab54740fcc7e20de394391c5542aed51','supersede','organizer-or-credit','publisher-capture','m barracks at The Eagle London. Hosted by The Knights of Leather porn stars Disco Dirk will be spinning the vinyl and joined by Ton'),
    ('6c7c9616-70b4-466f-957d-28bc32aec426','6369857c-7c36-46d7-be97-cf4fcde7fbdf','leather','c63d5424876d35cc9e3265cd3f5feab7','supersede','organizer-or-credit','publisher-title','Drag Brunch (benefiting Arizona Women of Leather)'),
    ('48c79233-c222-4a58-8ae3-96ae9b28f3bd','5b91b4fe-88fd-469d-a407-c0e2b8503700','leather','e2fbe3064daab64062c144a098638cdf','supersede','advertising-or-other-event','publisher-capture','Announcement Lucky Draw - Home Set Skincare by Kiehl''s, Leather Card Holder by Volare Caution!! Special gift traveling skincare se'),
    ('8123b7a7-c391-4c25-9866-49e8c6799598','bdc2e353-8ac3-4771-9584-e4b46ebbed99','leather','bb904adad797e1fe2c67d2b69951445a','approve','program','publisher-capture','Come out to Night In Black Leather SUMMER TEA DANCE series all proceeds to go to charities in Houston'),
    ('66d2ac71-271d-4531-acf1-f2d45e9b9cc7','ee8b6240-945b-4fde-9734-0cc16d557ac3','leather','81cd48e06a505f9218b5ddf01719aeb8','approve','attire','publisher-capture','what a Hunkut this will be... So, Are YOU fetish ? Fancy leather, sportswear, rubber, neoprene, army, police, uniforms or simply sk'),
    ('0dc11e4a-703d-4d9b-9f09-59306f230fa9','ad431e50-f51d-444c-b090-5a1b68f64fca','leather','358df923a81c50c7560cb35b3fd95094','supersede','unrelated-use','publisher-capture','into the capital''s finest late night lounge with lavish leather interior against red brick back drops. Its a hidden gem, this venu'),
    ('2e41dc90-1a6f-4579-9cbc-548c98e8a33f','55d29e6d-1a40-4345-8863-0a9f49603e8a','leather','2d0aba4c9d611b88c65fea09392cf502','approve','attire','publisher-page-rechecked','Leather, rubber, harness or jock: wear it.'),
    ('612312aa-c33d-4346-855f-94244661c522','9d037f99-12ff-4768-b428-2ba82f2d38a2','leather','2f608db2f4584db9df49f3d1f75d31cc','approve','program','publisher-capture','cramento 2012, and wishes good luck on International Mr. Leather 2012 everybody is welcome to come for the send off party on May 19'),
    ('d7a0ac79-1488-4628-b95d-01b60676068d','b3f5311e-ad7f-4e62-aeb0-87e9e62872e1','leather','29bbea30c9c66f0e32e37ba812d20fd1','supersede','advertising-or-other-event','publisher-capture','WLr Rock Phoenix 9pm-2am 33 are going Dec 31 Mr. Phoenix Leather 2018 Phoenix, AZ 7pm-6pm 2 are going Jan 4 - 7'),
    ('f177e4e1-0bf9-4df8-8674-adcc9d9042ef','a9ab6c9f-e069-40d0-87c1-e4e265a937fa','leather','c628de871536ee2f4ce0298e240c1e87','approve','attire','publisher-capture','LEATHER | RUBBER | SPORTSWEAR | WORKWEAR | PUPPY | LYCRA | NEOPRENE | BIKE'),
    ('8d91a611-e2bb-433f-bacf-aaa2940a303c','d4a6368d-563e-4434-a69d-1ff62ea72d4e','leather','5db747fbd72bdc286e1bac3f179f85bd','approve','program','publisher-capture','Leather dyke munch'),
    ('239d64f7-fbed-4222-8816-f86f90d62c52','e77f65f2-296b-454c-adc0-3abd2d98ab15','leather','385c3307395a8217b0bab40be32861f4','approve','program','publisher-capture','Leather vs Feathers'),
    ('e181cc42-0c4d-4bf4-ae7a-ec0387d72b57','35257822-6a16-4fca-af5c-c80a780b9c47','leather','dd1c80e34a3ae6dab55d1f2056be946b','approve','program','publisher-title','Leather/second skin'),
    ('42bb1e56-bcb9-412c-9689-f98a5e5ac389','5540ad7d-b60e-47a2-ab33-7ab1a3cdc719','leather','6c853c64566b33bc8253ca5f644407c5','supersede','unrelated-use','publisher-capture','mentary glass of Champagne to sip in the comfort of this leather seated area overlooking the Main Room. VIPs also get an exclusive'),
    ('1ea34704-45fc-4759-a3d5-d4a0349502aa','f39e2ce5-02e8-4a46-aa4d-e3c92cd47c3e','leather','a91dc975fb1abfd24b82d53565b43366','supersede','organizer-or-credit','publisher-capture','www.facebook.com/TodEppersonMemorialFund) Sponsors: Mr S Leather, Eros More events at Powerhouse» 4going Tweet'),
    ('e14b6650-6af6-4a8a-bb88-75026c26f69a','deaba83a-5f8a-477b-ba55-514b5d55d70a','leather','89224131fddcd588fbcb9ac83ff73237','supersede','organizer-or-credit','publisher-capture','neficiaries: Breast Cancer Emergency Fund Sponsors: Mr-S-Leather, wüfGear, 9x6 Pure Silicone Stay up to date with upcoming events b'),
    ('c09b2294-6117-4b41-8457-49096858c008','82e5eb5a-c734-40d5-8897-197ba92f8bf9','leather','958d83bcc15ea430d2bf94b8c21c41f3','supersede','unrelated-use','publisher-capture','Some are satin some are steel Some are silk and some are leather They''re the faces of the stranger" More events at SF Eagle» 4going'),
    ('a225757a-2071-4b75-9bf5-6dcd80051ce5','9cc90b94-dcd3-41c5-adf2-99f617ee992b','leather','1465e41496a8980de7873d419704906b','supersede','advertising-or-other-event','publisher-capture','S inspirations have included Leigh Bowery, Stevie Nicks: Leather & Lace, The Factory (Andy Warhol, the Velvet Underground), Grace J'),
    ('f9397b85-14b0-442a-ac01-038ff3428f5f','2645cdaf-830f-4e97-9f26-34c175d34462','leather','d0ecdf18e422d580d7bad533d6753070','approve','program','publisher-capture','e party has proven to be a staple in the Fort Lauderdale Leather and bear scene for a few years now and it is happening again on Fr'),
    ('14f3bca3-0a25-485f-96ff-5cf72b433145','8831de17-5027-4ad9-834f-2ba16289565b','leather','1fc6146c78a3ea3a6d320a65918023a5','supersede','unrelated-use','publisher-capture','shirt tucked in with belt and belt buckle, LAPD or Black Leather FBI shirts,Aviator Glasses, Plastic Shiny Badges, Fake Police hats'),
    ('6ded69e2-9a9b-4c59-820c-8329915c456b','2334ad41-f715-4055-af1a-a246e8c97963','leather','218c254f4e5e8a841b3a4a9b00a5eb1e','supersede','advertising-or-other-event','publisher-capture','hours of operation. 410-679-1777 - IN DUNDALK: Hide Away Leather Inc. 6713 Holabird Ave Dundalk, MD 21222 (410) 285-7769 Baseball C'),
    ('190059ae-a16e-4cdf-a46a-b576b5f7438a','e7c3ad49-4d72-4d7c-a6a9-6dc4d486d87a','leather','11abe2ead3f12003cf4efd429d50617f','supersede','organizer-or-credit','publisher-capture','! Meatball Turkey Day Dinner 3 presented by Mr San Diego Leather 2012 - Aaron Duke and your hostess, Glitz Glam. ALL proceeds from'),
    ('7682d836-8d71-46a3-aeea-88822f53b3d7','c0402192-0b9d-4b56-ae37-e852fac6713d','leather','0c202ad5ba08324211d6f4061b5b66c0','supersede','advertising-or-other-event','publisher-capture','Every Month ARRESTED: San Diego''s Only After-Hours Bear, Leather, & Levi Night with Top DJ''s at Spin NightClub - 2nd Saturday of Ev'),
    ('9401a30d-a5df-4a82-8282-7554e3127432','6bbc4798-aa59-49a0-beb6-b0e601e6109f','leather','98e1f746bd42ceddb636675f85f4525b','supersede','unrelated-use','publisher-capture','Come out Friday, October 7th as Triple LLL Leons Leather Lounge proudly presents: Miss Gay Maryland United States at Large'),
    ('900440ba-3a62-4e2d-b36e-357c8711f5e3','0c181ced-ac2a-4638-8991-9e01afa9481a','leather','6855c53804f53352372d417ca7d861dc','approve','attire','publisher-capture','to de Palma 1st Floor Restricted Dress Code Access Only: Leather & Ruber After Party - Trombeta Bath 3going Tweet'),
    ('023ecd01-095f-48f7-b6d5-8fe7523d61c2','3bb94032-8f56-4686-bbed-fffe732cab95','leather','e3cdead8a3e6b79d45bee40472aaec06','supersede','advertising-or-other-event','publisher-capture','WLr Rock Phoenix 9pm-2am 33 are going Dec 31 Mr. Phoenix Leather 2018 Phoenix, AZ 7pm-6pm 2 are going Jan 4 - 7'),
    ('3b74d72f-8e5a-4ac5-b326-29c1d86e30d9','79d28b6a-e89b-4ea6-9b83-fc37c7b4ad06','leather','379264a173afe46874dbf247c992d159','approve','attire','publisher-capture','ad the word and invite your friends. Wear something red (leather, jocks and underwear always encouraged) and let''s make this a Vale'),
    ('5a234e41-7e94-4bdd-a6ff-ccaa8f7b73a5','faecf1eb-1b69-4834-a3cb-8b2800d677e9','leather','0d312cd72926aeb93a10014dfc5e41d9','approve','program','publisher-capture','one and only SF Eagle. We will be presenting our newest leather title holder in the Mr. SF Leather 2015 contest and celebrating 2'),
    ('4254e93e-74a3-41ba-a122-ccfab6b3736a','975890f1-bfde-4073-a7ad-b87f55091018','leather','0f17f077f841b389d013405ca6461279','approve','program','publisher-capture','ment in a row to go on to win the coveted title of Mr LA Leather. Four of the last five Mr LA Leather titleholders were Mr Regiment'),
    ('8238b088-60b2-49aa-8ba4-cea1df8a7c98','9911a946-5981-430a-b98a-db7c78092d56','leather','ba560464680dd613e4eaa1071d3ebf7c','supersede','unrelated-use','publisher-capture','OUSE we encourage creative couture, from sexy pajamas to leather to pink panties. DRESS UP TO DRESS DOWN. RSVP NOW. FOR LANDLORD RE'),
    ('0db25245-d38c-4ae3-8144-80db9cf7ad64','e22d75ce-9a33-4a99-a9a4-18e3a71082fb','leather','a9fac7c0a3316afc257c88243aacf712','supersede','unrelated-use','publisher-capture','OUSE we encourage creative couture, from sexy pajamas to leather to pink panties. DRESS UP TO DRESS DOWN. RSVP NOW. FOR LANDLORD RE'),
    ('64b4cd1a-c27d-40b2-977a-e432edfd4655','5ab2ffe1-46b1-4dc6-8e94-999a0298a09f','leather','21d204f22d86b0437664ca41dd611856','supersede','advertising-or-other-event','publisher-capture','regularly priced items from both Priape and North-Bound Leather when you visit and buy in person in the stores (not applicable for'),
    ('0b4b9e16-8567-4e20-947e-e316e023e5af','f02a488b-c004-41ea-8dab-3459e089aeda','leather','c607e8547bfeec1d50ddadf530be0471','approve','attire','publisher-capture','y will allow you to express yourself. Wear your favorite leather, underwear, jockstrap or plainly shirt off and be naughty with our'),
    ('1c5e9aba-1e2a-412f-8761-f870c0599b25','f4126692-469d-4c5b-910b-605c65ccade3','leather','ea1440a9698d771988522413c735bb04','approve','program','publisher-capture','ington DCRing in the New Year at the DC Eagle with their Leather and Lace Ball. ATTIRE: Leather/Lace/Rubber/Casual Sexy Chic Light'),
    ('a7269b15-7244-43f7-a580-ec70f088f8c0','10a14303-2cfb-4171-a392-835596d5c61e','leather','593e588020a7ed03d6e1eb9f68182362','supersede','organizer-or-credit','publisher-capture','eans •Jock Straps for contestants donated by Second Skin Leather at 521 Saint Philip St in the French Quarter• Fine Print: ***Regis'),
    ('2ce5f83e-8d11-4bf2-be1f-796e20915218','8ca52f36-4e59-4673-9ca7-317311ed8753','leather','394a79f4b8a648d9720be7a1599c7802','supersede','organizer-or-credit','publisher-capture','nd Chillout - Free food and drink hosted by Mr Tri-State Leather Russ Donaldson. Plus: local vendors, booths, and organizations. DJ'),
    ('97f190d0-3cfb-4134-b3b0-d94da93a8bc6','2a78a7da-7e87-4746-b3dc-cf11712f8380','leather','86cd822cd9e2a811173f204d256c8d70','supersede','unrelated-use','publisher-capture','meanour, a tempered maturity and an optional interest in leather. This includes those typically known as "cubs", "chubs", "chasers"'),
    ('df7f2294-a391-4228-9d6a-ab607c47734d','a73c977b-6d83-4e5a-b903-4befccddfd03','leather','caa58a70b9abd36a28e16077ee76ca43','supersede','unrelated-use','publisher-capture','t elegance that only The Polo Lounge can liberally give. Leather couches, intimate corners, an extensive wine and cheese list and t'),
    ('1206a0b3-c484-4fc9-875b-1eaac7210c5a','f98b751a-faee-4c29-b100-6a7a8bc74cff','leather','f5e87f8a2ad2a971a5253fc6bcbf521e','approve','program','publisher-capture','cks off with a Bear Luau and also includes pool parties, leather and uniform cigar parties, The Big Gay Game Show, Karaoke, our own'),
    ('ffaf0a64-70da-4c5a-a0c8-9fd0a2bd07ca','8ebed074-818c-4a85-80b4-cb693fceb219','leather','637bc2abe4845d80403931b4e9d3c291','supersede','organizer-or-credit','publisher-capture','vanlozano.net) Sponsored by: The Bijou Theater - Chicago Leather Archives & Museum Gramaphone Records The Men''s Room - Chicago Grab'),
    ('06debfe2-a7d0-4ec8-ba67-b7be135833d4','de34938c-5ffc-4172-9ebb-d692d964519f','leather','3a14a582b6824f36086afa034542068d','supersede','advertising-or-other-event','publisher-capture','lowMoSexual No Fun Bar 8pm-2:30am 262 going Jan 21 Queer Leather Dinner Crush Bar 7pm-9pm 112 going Jan 23 RuPaul''s Drag Race All S'),
    ('2025ec7a-6b4f-44b3-9462-11e37fedd4a6','4b0f0286-b62f-4454-91c8-01800585d0d2','leather','62fba6b555fea7ea83a454e0edb9a831','supersede','advertising-or-other-event','publisher-capture','WLr Rock Phoenix 9pm-2am 33 are going Dec 31 Mr. Phoenix Leather 2018 Phoenix, AZ 7pm-6pm 2 are going Jan 4 - 7'),
    ('4abc1e63-163c-45e3-96b4-d3393ee6e0d4','d8fda16f-a991-4cec-8eb7-81ad7af54af6','leather','01f553a3c358a705518e022dac7f12bb','supersede','advertising-or-other-event','publisher-capture','upgraded w/GROWLr Explore Jan 4 - 7 7pm-6pm Mr. Phoenix Leather 2018 Explore'),
    ('093e689c-9725-4c27-abf2-6f4baeb7ce41','26346c85-f140-4a6c-83d0-2a5db8e4498e','leather','08bbd755090ada276769e1e7b692511a','supersede','unrelated-use','publisher-capture','ll feature up to 200 painters, photographers, sculptors, leather and metalwork, glass blowers, jewelers and crafters! The Festival'),
    ('85c5d813-c847-4bb0-b306-7aa4c67eca49','f3c825b3-81e7-4981-ac6a-efd48cbe93d0','leather','4dab7df451c6d945219fd61340423f49','approve','program','publisher-capture','ar, Pig promises to bring together thousands of Europe''s leather lovers. There are many parties surrounding the street fair, but th'),
    ('8419268e-e5b6-4702-81a0-e619f9a1326e','359d67eb-6462-4d77-a81a-e374dcf32471','leather','72442f5acb9dfd597e4b6afbcc5b16a5','approve','program','publisher-capture','ies and events at Club Fort Lauderdale, Ramrod, Hunters, Leather Werks, and more. Its time to get Filthy, so check out all of the d'),
    ('181be653-2049-47b2-97ff-83c14a2d3405','4d494581-f050-4ca1-87ad-18269fc5a9bc','leather','b42503a9c6a6aeb2e15bad591ae38189','supersede','organizer-or-credit','publisher-capture','TOY DRIVE SPECIAL GUEST HOST: MR CHRISTOPHER STREET WEST LEATHER SATURDAY, 12/20 9PM - 2AM NO COVER. ALL. NIGHT. LONG 1/2 PRICE DRI'),
    ('17c181ec-e9a0-43f5-ac70-587bf44632c8','41841a0f-cd4f-4f2d-a6a6-ca75f47fa8cd','leather','2834fa3d6b29185640e95957497be57f','supersede','advertising-or-other-event','publisher-capture','$25 - Retail $25 - Online $30 - Door Retail Outlets Mr S Leather - 385 8th Street PO Plus - 584 Castro Street Sui Generis - 2265 Ma'),
    ('ba336ea1-f46e-4c60-bc6c-c7c914a382ab','5701dc48-e015-4844-bb7f-b8c7f339f885','leather','74d63a734da6797857e76f3ca3e8d5b9','supersede','organizer-or-credit','publisher-capture','back; sounds by Ambrosia Salad, Bathhouse, Braxley, Hot Leather, and sensual artscapes by Tim Nguyen l Artist & Fashion Designer.'),
    ('01d41b6d-1ea0-4c75-b4f4-2e9fba596177','d4d5429b-4581-45a3-b3dd-756a6093c904','leather','63c46c73890e382116bda1980c5c9fec','approve','attire','publisher-capture','PERSTAR "DEREK PARKER" & THE INCREDIBLY HOT "MIKE" **ALL LEATHER WEAR AND GEAR IS SUGGESTED** PLEASURE DOME WELCOMES EVERYONE WHO W'),
    ('0ee8d98a-7f12-4dfe-8619-7b9dba585ee3','dd9ee014-a982-48e9-afe0-7d731c742db9','leather','ac09961177438d9d2fbf7aa73c8e3772','supersede','organizer-or-credit','publisher-capture','Mr. LA Leather and national HIV activist, Eric Paul Leue, will team up with local'),
    ('27641c68-e194-405f-82d6-7561ed2e29d1','3c272585-a440-4d72-8810-0aac9a181ee3','leather','f300311c4be13ee114d64eb5bb32bac3','approve','program','publisher-capture','verse stages, Beverage Gardens, Cool Zone for those 55+, Leather Realm, Art of Pride (LGBT local artists), Youth Zone, Children''s G'),
    ('d947f480-3314-4772-9d61-6d7ba6feb33e','c1b4983c-4865-4b58-bdff-ab72b9e5c28b','leather','6a13d0a9dfabf48adcae6161a9a9ba48','approve','attire','publisher-capture','k Party, Because it Felt So Good the First Time! A black leather, rubber, neoprene or gear dance party. This event was a wild hit t'),
    ('95eac6ca-70e1-42b8-b72e-73e909b9299f','95ec06fd-599e-4ae5-96bd-ab7e33cdded8','leather','f5fe6b216be26d6b1dcca3bf2811a43e','supersede','organizer-or-credit','publisher-capture','d to cover their naughty bits while outside.) Northbound Leather supports the Black Eagle Kennel Klub. Come out and register as a m'),
    ('13352ec0-e40b-4db2-a102-db72b16079ef','5e973f60-91e7-4d6c-bc37-deb24c59cc18','leather','08f50dd8ea42b78d310ab0b2992a9a04','supersede','organizer-or-credit','publisher-capture','Join Tri State Leather for Pup/Handler night at the 501 Eagle! Information sessions for P'),
    ('0082eed1-80d2-40b6-a1b5-ba2bef890a11','602d418c-2953-4287-a571-cf194e249185','leather','7441eaf7fbc71ac1e9cd13a658ceba31','supersede','advertising-or-other-event','publisher-capture','friends who are going Location More events in Melbourne Leather Lungs: Son of a Preach... Hares Hyenas 9pm-10pm 155 going Jan 18 -'),
    ('cb66c249-ca93-4639-84d7-9ebf5fb56c4b','27f10414-d4c9-4440-bb7b-9c75e9304da5','leather','016c8f6d86198c01b7bdc4f906c23ebd','supersede','advertising-or-other-event','publisher-capture','upgraded w/GROWLr Explore Jan 4 - 7 7pm-6pm Mr. Phoenix Leather 2018 Explore'),
    ('0ecf5ee3-f0f8-4d50-85c1-0ced4221e7c2','e751cd12-141b-464a-98bd-a974ef1835ea','leather','1df0a9bfa443597a798a26a831092d57','approve','attire','publisher-capture','s!) in some of your favourite gear – by all means DO IT! Leather, Denim, Sports Gear, jockstrap, boots, masks, uniform….whatever yo'),
    ('effa8233-e159-4336-8aaa-3efac50b5f0c','6c4d7b6a-3ea1-434b-83e2-5022698bff42','leather','7352f2842f321c0e6f5d49579eedf2eb','supersede','advertising-or-other-event','publisher-capture','=171125 Also available at these Manhattan locations: THE LEATHER MAN: 111 Christopher Street STEEL GYM: 146 West 23rd Street SCREAM'),
    ('b1f4aebd-7127-41e9-9055-1e6524825846','04639fb5-b9a2-4af6-8ad6-b664d5fe1987','leather','bdb66e53bcade71b07d62397d6f40d91','supersede','organizer-or-credit','publisher-capture','e liquid latex And more... Hosted by the Phoenix boys of Leather at the Anvil Leather/Levi/Latex Bar! 4going Tweet'),
    ('79477966-d966-47a0-9058-c4110b434ee8','b6a19b4b-eecd-4a66-af96-7e63dd30d7d2','leather','578c44ee342960ce44d0374d086bd521','supersede','organizer-or-credit','publisher-capture','harge will be donated to the following charities: 1) The Leather Foundation https://www.facebook.com/groups/theleatherfoundation/ 2'),
    ('badcf221-c2d5-4c23-a078-7a592e917f96','d7184ea7-1cc4-49e5-b594-1c3da8e44b15','leather','6c31f7fcdd36a03e3e84db8fd48b8415','supersede','unrelated-use','publisher-capture','rageous Costumes, Over-The-Top Wigs, Big Easter Bonnets, Leather Daddy Gear,Drag Wear, Rainbow Flags, Bear Flags, Leather Flags, Ti'),
    ('bdcddade-00e1-4205-93d1-64c45364c82c','e711d833-300c-4918-88e0-73206356f6d6','leather','4629b4caa483fbf5f814419825a3f03e','supersede','unrelated-use','publisher-capture','still include some favorite activities like photos with Leather Santa, prizes and raffles, free gifts and more! Please bring a new'),
    ('eb38838b-1bab-43e7-b4d6-6d9af3c5ac8a','94ce8117-663e-48a3-ac7b-d5784b3a4641','leather','e78453916edae0b2b7bfa306bb7a3cc4','approve','attire','publisher-capture','e includes but is certainly not limited to - vinyl, pvc, leather, rubber, bondage, straps, chaps, full-on goth, punk, cyber, tuxedo'),
    ('51a64470-2a88-4ece-bef8-b8362e387b9a','44df588b-74e3-461c-9b1d-e35eccfbcd88','leather','95880162b5a93e15ff1acf6f5b98c67b','supersede','advertising-or-other-event','publisher-capture','ht Dallas Eagle 9pm-11pm 88 going Jan 20 Mr. & Ms. Texas Leather 2018 W... Dallas Eagle 7pm-10pm 229 going Jan 26 - 27'),
    ('15e64ec4-9afa-431e-b97e-780625a63bff','b8f58782-d961-489a-8cd8-33be0cb4703a','leather','62b9c0618c6a64cf4af584dae53914ad','approve','program','publisher-capture','hot and sweaty. Downstairs in The Mineshaft, will be the Leather lounge for all those guys into Leather and Rubber--along with thei'),
    ('e60d7ce3-910e-4e72-95a0-cfc8db66d90f','c10b0850-b8b5-4b69-a75f-bf3973f85c90','leather','c6cc2fd1d7bb34ecbe8e7597a92ac037','approve','program','publisher-capture','SD Leather Art Club'),
    ('f7437962-e792-463b-a39f-345fd3ab51ad','69667a88-e294-4503-aabb-1c1b1ae8b7ae','leather','34137e9aaf5c6d1e4f5167cb2a2c4e4f','supersede','unrelated-use','publisher-capture','ecycled wood, tile floors, salvaged lighting, over-sized leather booths and plasma televisions. 4going Tweet'),
    ('4aa0ad78-a38b-496f-8aef-c9b72edbeaa1','75d4b4c8-eb67-46c2-96fe-54382d315c64','leather','47218934b8b099ecbd18e3936f1408e7','supersede','unrelated-use','publisher-capture','tury masonry walls. New couches in a deep whorehouse red leather accentuate the sexy vibe which permeates the space. A killer new s'),
    ('b0a3868c-131a-4dfb-93c4-77a7bad45fc5','af7f4cb7-0556-4f0b-a686-79a700740c3a','leather','170a5e5e1c9af6ba85e47243b2a4f6ff','approve','program','publisher-capture','doled out to those that deserve it. There will also be a leather auction, and the South Florida Boys of Leather will be on hand as'),
    ('11f7e40d-449b-4129-999f-32131089c859','3af1e03d-0262-4d66-971c-974b2bf15e47','leather','2f8dc28c15bdb79f5d554d25dad9eb58','supersede','advertising-or-other-event','publisher-capture','long as well. SPONSORED BY: MANHUNT: www.manhunt.net and Leather Rack: www.theleatherrack.com Wet: www.wetplatinumman.com $5 Cover'),
    ('dc72ac8d-dea1-4744-947a-8b4d64284263','ea677d56-5f8f-425a-a949-f14f9154fed0','leather','4a66fa45869aa10505c71a14f1f898de','supersede','unrelated-use','publisher-capture','Sober New Year''s Eve at Twin Cities Leather & Latte'),
    ('3a2ae80a-035f-4763-af4c-a286e15fe396','ae18e258-53ab-4113-8661-f3f0ef2ddb24','leather','170670a759261b2af1a96c70b94dd92c','approve','program','publisher-page-rechecked','get to know people in the club'),
    ('783c188c-3fb1-465e-b618-b19d15820f5e','bbb374fe-37bb-432f-b001-4a554457bac5','leather','0996e610d649a4c96faf4cde9e145d88','approve','program','publisher-capture','South Florida Sir boy Leather 2014 Contest'),
    ('0198e31a-22aa-4b44-8d8a-6083bee0cd9a','326168e5-eb9f-4cc6-a1a0-e493343ea8be','leather','f092227288c22382da1a0076c2e801dc','supersede','unrelated-use','publisher-capture','t you are welcome to wear any other Gear that you enjoy (leather, rubber, uniform, etc). See Mr. DC''s Allan in Gear and receive spe'),
    ('4218c28c-287e-4758-926c-5a827a579f0b','39645dbf-0492-489c-a0df-f327c7110280','leather','64c0731d8cbc012220af01e651d6b4d9','supersede','advertising-or-other-event','publisher-capture','upgraded w/GROWLr Explore Jan 4 - 7 7pm-6pm Mr. Phoenix Leather 2018 Explore'),
    ('63b8a02e-2e5f-4aca-816e-e72ebe473749','0d90033e-b2b5-4dce-b323-8412d29ced71','leather','ca418e8c6fffaaf20c4e64a8ff6618db','approve','program','publisher-capture','Stud 79 aka leather fux'),
    ('4bc8a638-fa7b-467d-9357-eb2966ed2f3a','0272709b-06eb-4f80-b739-16ca9e2c40cf','leather','d0d3377f67513aed7808dd746b8c6579','supersede','unrelated-use','publisher-capture','Free Parking Top shelf cash bar Bottle service available Leather Cushioned VIP seating Call to reserve tables & VIP seating No wait'),
    ('bf5e40dc-113e-4503-b6a7-1986ceb57687','ed2ef0d7-9a84-45f9-a739-fee9a3db5122','leather','43e22a57f6ddd82958cdd271bcc96e2d','approve','attire','publisher-capture','Margaritas. $2 Domestics! Break out the Gear, put on the leather and let your Fur Flag fly! 1going Tweet'),
    ('3e56abac-600e-4d77-8219-b25b55a1cc7d','42344689-ca4c-427f-ba89-d58b50eb6a2c','leather','272feafce9963c867a885e3bfe401b33','supersede','unrelated-use','publisher-capture','p hip hooray, its our third birthday. Lets celebrate our leather anniversary in style at Trigger, the Castros premier fun & upscale'),
    ('c23db186-5169-4c4f-a56b-f128bdd80ba8','56ddbaa1-0d1b-4eb2-bddb-0c2d8b7aeae6','leather','a90fa2a82a054b6e23fff4fe842eb829','approve','program','publisher-capture','les articles latex, cuir, pvc'),
    ('24814c71-d737-4d76-bfa3-4676b1d90f29','dc5b4433-efd1-48db-ad33-43c98d1e0e16','leather','4398373249eb3f07a6d3ebc024c1ab6b','supersede','organizer-or-credit','publisher-capture','lebrity judges, Miss Raquela, Miss Gypsy Love, And Mr SF Leather 2012 Jessie Vanciel as they compete for $50 1St place and cyrstal'),
    ('cdc7c036-8e99-4ea0-ba7c-0418e8f46951','fc6a60f9-44de-48d1-82c3-781b27217e18','leather','d7755b40878ed144c2f8ab664473f0aa','supersede','unrelated-use','publisher-capture','g. For booking please contact serpentdancer69@gmail.com. LEATHER WORK JAfantasyArt JAFantasyArt creates custom leather armor, costu'),
    ('f385c416-59bf-40ac-82d0-3a9dccbccde7','aeecdf98-741d-4377-9180-ebaabf9e4b80','leather','8f6da9ee20b0004e5175bf99be44525b','supersede','advertising-or-other-event','publisher-capture',':... Precinct DTLA 9pm-2am 127 going Jan 13 Eagle LA Mr. Leather 2018 Eagle LA 9pm-2am 22 going Jan 13 Stacey Q LIVE at Faultline:'),
    ('ad8804b6-081a-4524-bff4-0618f9bd0a85','b7d5b613-e209-4c47-ad1e-5f395775e734','leather','86e8c128f074b780dd6804428b975111','supersede','advertising-or-other-event','publisher-capture','h some spirited characters and some spirits. We''ll have: Leather Gear Raffle (including additional items non-leather) that were don'),
    ('d0c92157-19a0-40e1-96eb-6abb390518e7','dd311534-09ad-4308-bde8-7a3b634ce207','leather','f55b0ecaee750a736b104dff4e39451d','supersede','organizer-or-credit','publisher-capture','Y 94.9 SameSame.com.au Mannhaus DT''s Pub The Laird Eagle Leather Hilton Hotels & Resorts Hyatt Hotels and Resorts Careers Planetdwe'),
    ('db4067d4-79d4-4847-8523-919faefbfdc6','45ecc460-4fcd-4aa7-b741-f054207e5186','leather','389e19177298dc8e191b861934e59e05','supersede','unrelated-use','publisher-capture','ಠ_ಠ label THOTS be like ಠ_ಠ last call THOTS be like ಠ_ಠ leather THOTS be like ಠ_ಠ magazine THOTS be like ಠ_ಠ mile high THOTS be li'),
    ('00dd4557-1d8a-47d5-9dd9-fd2292a1f9f5','d93226de-7d6c-40b9-a137-d6a2f4a53936','leather','044cd9f0737e437993f4cfae5485ffba','supersede','unrelated-use','publisher-capture','from the everyday nightlife experience. Dark wood, rich leather and cozy booths create a lush, inviting ambiance and relaxing atmo'),
    ('a92dbf59-563b-4cef-8c79-e08a6f6525d9','fb8498dc-6ba8-4b7b-891d-15c4cf25797f','leather','fb2d7dfffd88fc9a6cc61d8f2c6061ff','approve','program','publisher-capture','ng out and coming to America; of biceps and heavy, heavy leather. Tickets available here: http://www.eastendfilmfestival.com/progra'),
    ('064f1118-4b32-4f2e-85b4-b9865da9e931','bcded99b-e2a7-4ba9-a628-b26a096fe95e','leather','8bdcd507ac5aff41c9011fe7d056509f','supersede','organizer-or-credit','publisher-capture','l midnight. Prizes from Worn Out West (Castro) and Mr. S Leather for best costumes! All the proceeds from this event will benefit t'),
    ('96411e43-d58b-4f2f-8d16-7546b711d834','1bc4c9b1-6270-481c-85b3-4ee11e1b5640','leather','d6a8245aed4ee8abb6785356095dd52c','approve','program','publisher-capture','Join us for our 2nd annual Leather & Pride Piggy Bear with $15 Bud/Bud Light Pitchers, Go Go Leather'),
    ('ff631386-1a8e-4631-8998-e837ec773ea8','84dd16c1-42bd-4b0f-9120-b4ec65898c4d','leather','b7718e1df06cdafb7d4a78bfb3ab9305','supersede','organizer-or-credit','publisher-capture','are horny..The are ALWAYS dressed by Brian Murdy of Mr-S-Leather... AND THEY CAN DANCE!!! Steamworks Baths Gus Presents Events Mr.'),
    ('e3c1d688-5359-46ee-82e4-1a2d10426391','f1003a38-7bb5-4334-9590-8e22da8fe0a7','leather','8101b4c8c1f1da0c75adf02ec07412e8','supersede','unrelated-use','publisher-capture','FLOOR! And since it kicks off Folsom weekend, throw some leather in there, gurl. More events at The Stud» 5going Tweet'),
    ('6f531a8a-fdc5-4361-8fde-edfa75f67a2d','e2fc2579-b13c-4ed6-9764-f4b91c7c5ff9','leather','20d15c52f8ea9468b945a1b9dc9b573b','supersede','unrelated-use','publisher-capture','( If you nasty) is always turning like the seasons OKAY! Leather, Cheetah Print, Cleavage, Lips & Eyes, Kiss Kiss = Swipe Right All'),
    ('e9b73eee-03b8-48c0-ae43-46a10cd24903','e98ce877-65fd-4a05-9c0d-c08481151f36','leather','7bf5c479545af2ddf9dbcd917145d342','supersede','unrelated-use','publisher-capture','TUCK is clickety clackin'' her pink patent leather pumps back onto the dance floor for another night of dance, devast'),
    ('d344ba02-c0a1-4955-aea1-ccd4fbbd9440','34e1e001-d43e-4f9e-9603-d6fdc41db242','leather','67e343379c70ec11714a6380d3ae924c','approve','attire','publisher-capture','olest staff in Montrose and don''t forget your Levi''s and leather. READ MORE RIPCORD 715 Fairview St Wednesday Jul 5, 20179pm-12am W'),
    ('5585f135-26fb-43e4-aa2b-c89a6a3235f2','816551e3-e9e5-420d-a53c-1da9779b5fdd','leather','608444460ef316b82e253024ad99ad63','approve','attire','publisher-capture','e) To qualify,audience costume must be in Latex, Rubber, Leather, Neoprene, Spandex, or similar associated fabrics. If in doubt ask'),
    ('02245a06-9799-4d86-8d75-843d8df733fd','f0ea7153-1988-4897-85d5-b784494708f8','leather','5f5950cfb2985862b28b53786d59f548','approve','program','publisher-capture','y Only - Other Leather Groups $15.00 Sunday Only - Other Leather Groups $15.00 Fetish Fashion Show (Friday night) $10.00 Fetish Pro'),
    ('41612362-5304-4eda-9a9c-9ed7778b8aee','7df511b7-5aab-4b82-9ef2-c0eabaf1c5b2','leather','bdba64fd5763cbaf259e3b7fc5ab3398','supersede','advertising-or-other-event','publisher-capture','13, the sixth annual pup party held at International Mr. Leather (IMRL) in Chicago, IL, will be held on Saturday, May 25, 2013 from'),
    ('ca760c3a-f40a-435c-bd92-bba963a43d78','c64f9a35-3986-47ff-b782-d9fe498f0cbd','bdsm','7e18f35935813e8d73d29615b8844e0c','supersede','organizer-or-credit','publisher-capture','amily Feud - hosted by Chandler Bearden Whippersnappers (BDSM) vs Steve Hightower Hair Artists'' Studio Newlywed Game - hosted by'),
    ('f9cce056-f026-433e-8376-9c9a41b7ab21','ddf342c7-f018-4e82-8015-0c5a2a728b28','counseling','ee6f153d95f4892285d4cb25064a0a2e','supersede','organizer-or-credit','publisher-page-rechecked','facilitated group discussion led by SMU Counseling Interns'),
    ('648cae6c-feb6-4540-be09-3fd2aac044b8','2a329f3d-2e35-4dba-b283-c49f3cf8c8ab','counseling','3bed14cf988b8852acb5e19418b98dfd','approve','program','publisher-capture','COUNSELING Have a problem? Come talk to Jim Michael every Tuesday and Thursda'),
    ('1981d480-063d-44a4-941b-c603337e1fad','f6f8c02b-d939-4b62-8fcb-065d37e578ba','counseling','75ea09b233adecac0c235b743cf8ac7f','approve','program','publisher-capture','&hellip; Qu&auml;lgeist and/or individual counselling on the following topics : &ndash; BDSM practices &ndash; safer sex'),
    ('9f6b7d21-dcbb-4bc2-bf0f-a13e29bf3313','bbc5285f-8ae3-47e3-ab02-170a179f6af9','counseling','ca2da6ecb4b7948b4f25e3a166360d4b','supersede','organizer-or-credit','publisher-page-rechecked','weekly collaboration between the UCI LGBT Resource Center and the UCI Counseling Center'),
    ('f1541a7d-f13c-4ba4-a184-b121e60c08d2','b3c3a476-e58f-46bd-8d94-89beea4f765c','counseling','63450015ac8876078a8b2cb422fab78c','supersede','unrelated-use','publisher-page-rechecked','a supportive group for LGBTQ+ community members in early or long-term recovery'),
    ('546edf92-9f15-4756-b89b-5f0a9269aba4','a771e992-ce3e-4037-9c06-eb5e12890411','counseling','a82dce0c92590013239f8c5e1a2263a4','supersede','organizer-or-credit','publisher-capture','former member of the Clinical Advisory Board of Montrose Counseling Center, and holds membership in a number of professional organizat'),
    ('6d6d145c-d840-43ca-9108-bdf07f472701','a50f9161-f944-4cd3-bb3c-19961b3a46a5','darkroom','0f5a72bd678bc8c98bcc59303927427b','supersede','advertising-or-other-event','publisher-capture','g soon... Tickets available NOW. OFFICIAL AFTER-PARTY at DARK ROOM San Francisco Hosted by Senora Oso & Dallas Coulter Stud Bar RSVP'),
    ('c6bb48af-9697-426c-b7bd-d1a88f6fd2a7','2ccad40f-e551-4265-b73f-f88677688a5e','drag','b417a5819e2f83b0894813ded0d6d3bd','approve','program','publisher-capture','ng trails, ambient stages, fire pits, dorm-style cabins, drag shows, and of course all night dance parties. Although there is no'),
    ('acddee8b-8c47-4117-8dbd-f290ea64d524','94985ef3-6bb5-4c37-93a6-da68bae75efe','drag','cbbb2ed7c70e5ea7d7538a4b5fd1069b','approve','program','publisher-capture','loween the employees of the Green Lantern night club are dragging out their wigs and heels for NADS 2010 (Not Another Drag Show), th'),
    ('2165e084-820d-4bb4-a1b2-21fb64e1ffbf','90b1f3b5-57de-4742-87cc-9348bd015e6a','drag','5a38b57df22f3ea5106487eb6bbd5638','approve','program','publisher-capture','DRAGULA (LA) SAT JULY 26 W/ JACKIE BEAT'),
    ('b50ae075-654f-4dd8-91c5-d5e0b8cac91e','e25d5de4-72ff-4888-8c88-b9e23d9b631c','drag','b1d8506ed71f8c5a0c95d08b54f9f1c8','approve','program','publisher-capture','ed, musical appearances by San Francisco''s most deranged Drag Queens and Kings hosted by Mama Dora, deliciously decadent drink s'),
    ('83da3992-7854-462f-b2cf-1e2753ef613b','bec2521c-9f22-47f2-9145-dadf150e93ae','drag','12676eb9cb8e385cec3af4e44b54ed95','approve','program','publisher-capture','P PRIZE of $100 to the winner of the night!! If Wrestlng Drag Queens and stripped down hotties aren''t enought to get you out, li'),
    ('987b83e1-0ac9-4e18-88f8-951e8d35cf50','2e8c797f-2ac5-4b72-ad7f-449d9bb776f7','drag','5387c73bd1e8ed012d3abad9e768ad8d','approve','program','publisher-capture','P.S. The party will continue well past 11:00 pm, as the Drag Queens who regularly perform at the Stonewall, and elsewhere, have'),
    ('cb00b1f4-8d95-43aa-b686-d72e59b151b9','e32e64cc-f7e2-427c-ada2-9044ae030eb3','drag','88f405e0c75372f0318bc1ecc35337c5','approve','program','publisher-capture','mationPoint DJ David Merrill The Nancy Boys (London goth drag king band) "Nightclubbing in DC"- A boy-lesque performance art pie'),
    ('f1b76ff6-982a-4b97-b95c-325f000781da','f5660f45-7704-46d7-9aff-6d55428f32cd','drag','d50a586a60cfbbc952fc247a0d412db1','approve','program','publisher-capture','to COMIC 2011 so bring your bills! This is NOT a serious drag show -- should be FUN! 2going Tweet'),
    ('ef767609-aee6-453e-9c2c-47f72a5e1d69','4a67d3d8-fc37-4b77-82be-ed32068b13dc','film','a319c5f29579d36046deb1a615879216','supersede','advertising-or-other-event','publisher-capture','Wild Blue) immediately following the Women''s Centerpiece Film screening at the Tower Theatre. With a live performance by OUT COM'),
    ('473ebe88-6b7f-483b-9ef1-b0a5c1b2b571','5af22dab-9a8a-4f6c-b7d0-ba055e3920ba','film','1b4d38b76da79685e2ed6586fe0442f8','approve','program','publisher-capture','Transgender Law Center 7:30pm - Los Angeles Transgender Film Festival in the Renberg Theater 9:30pm After party hosted by Gende'),
    ('fe92b0ff-054f-48cd-a793-9017d4cbbdd3','94985ef3-6bb5-4c37-93a6-da68bae75efe','karaoke','cbbb2ed7c70e5ea7d7538a4b5fd1069b','supersede','organizer-or-credit','publisher-capture','ning, hosted by Kacey Kyle (Scovell) and Alexis DuCraix (karaoke host, Mama), will feature performances by Green Lantern staff, as'),
    ('fa67d275-8f24-439a-bb0a-71d71b547b56','2288bb0f-7b85-4ffe-a3be-a80884927652','latex','de7f1169ec1de42fd4198277bfa00786','approve','attire','publisher-capture','NEY BALLOON DROP! Keywords: Leather, Gear, Sports, Bear, Latex, Uniform, Business, Formal, Casual, Lumber-sexual, More events at'),
    ('9d7f7b97-13a1-43f0-bbec-8de3dd3ac931','be9db824-8e9c-48df-b89a-4d66bbe6380f','latex','37dddbd9c4c52139c9968267e9a817e3','approve','program','publisher-capture','MEC t''invite à retrouver tous les amateurs de latex pour un apéro Cinéma Cox vendredi à partir de 19h ! L''occasion de'),
    ('d7b2c63d-ac63-41cb-a92e-2cf234d2d6cd','562b7d37-4d0e-48ca-9121-ade3dd53cd10','latex','40254dc6ce7d267bf4c1b3aa95c30f05','approve','attire','publisher-capture','Sportswear, cuir, latex, mili, skin, punk, goth, néoprène, unifs…'),
    ('87c73b9f-0e29-439e-ab7b-2ee2b2cf6868','be3551f9-0295-4b51-8447-2d9732edcb72','latex','835c91e842f4968bc1ab937b94d8059b','approve','program','publisher-capture','rs pratiques autour du fétichisme : - Atelier réparation latex - Atelier papercraft de cagoule de pup - Atelier menottes Shibari'),
    ('bd252ca5-cc5f-4d1e-a57f-f156ad58186b','9a953da6-e88d-4a70-afcf-0fde33043976','latex','f42f109e6d70d35415ecc001794aac35','approve','attire','publisher-capture','Soirée cuir/latex'),
    ('26b7a598-1fda-4e29-905a-c4ecac485904','0ec6b892-ba79-4f72-a8f8-9b55004a3a63','latex','1072756d1054f094681c047928a4ed68','supersede','organizer-or-credit','publisher-capture','AIL STORE: 2807 Sunset Blvd, Los Angeles, CA 90026 SYREN LATEX COUTURE: www.syrencouture.com 3going Tweet'),
    ('2aa300c7-a465-4a11-9195-f1a6a3d35d67','c398dcaa-5e13-4573-ad67-f7f12bd4cf48','latex','d98c075a58905185eaa535e33dcb806e','supersede','unrelated-use','publisher-capture','th wrestling mats, a sling, and massage tables. Condoms, latex gloves and paper towels will be available, but BYO lube, poppers,'),
    ('da540571-70a3-43a9-834f-2e0cc10500dc','bb8c0e4a-69c1-4514-8b24-92f8645dc2e9','latex','342f3c40143199bc9c660873d98f9025','approve','attire','publisher-capture','ors n''h&eacute;sitez pas &agrave; venir look&eacute;s en latex, cuir, lycra, fursuit ou toute autre combinaison que vous kiffez ('),
    ('5eca7594-2320-4185-933b-246353ee7215','90b1f3b5-57de-4742-87cc-9348bd015e6a','latex','5a38b57df22f3ea5106487eb6bbd5638','supersede','organizer-or-credit','publisher-capture','nal three contestants courtesy of Male Stockroom & Syren Latex ------------------------------------------------------------ WITH'),
    ('21fc72b6-e042-4c7f-a0ae-0c6b65e1aabc','3a2d8081-6217-45b3-882c-8124093bfb6c','latex','9bfe1904a84c71af1882e6e9dae2087c','approve','program','publisher-capture','he porn stars (and the muscles...and the chaps...and the latex...and the six-inch heels) and stay for the cause! For more informa'),
    ('639c71e3-81da-4da6-8a61-b4d540cf1664','dcbfbf68-9ebd-4bd7-bff3-05400b1fafb7','latex','fe1ff70690862f504ebdb743f994c6f3','approve','program','publisher-capture','a dish share a dish or just come to dish ..... Leather, Latex & Bears Oh My ! and Never a Cover Charge !! 2going Tweet'),
    ('45c19e6c-fa4a-4216-b053-6ced62c1591d','06ee35fd-7499-4c71-8834-3d781d651e42','latex','b6bb32124ccab77a264395788aac8c33','supersede','organizer-or-credit','publisher-capture','ENTERTAINMENT IN ASSOCIATION WITH DJ FAST TRACK AND NEMY LATEX BRING STRAIGHT FROM NYC GLOW NATION. EACH AND EVERY THURSDAY NIGHT'),
    ('cf7fa859-50e1-4cdf-8ffc-22fb94ab9378','1a91abff-56a1-4096-9ec9-4862d2ac3e2a','latex','218c450a9f0042822570741db6265faf','approve','attire','publisher-capture','Contest Part One) To qualify,audience costume must be in Latex, Rubber, Leather, Neoprene, Spandex, or similar associated fabrics'),
    ('8b6bc866-2e03-456f-addd-e9fda49febc5','15bc016a-cbe9-47fa-89ec-46e7a5f223fb','latex','c1a7f04e3a8788995be861d48edaa0a1','approve','program','publisher-capture','RKID, DJ GRAVE AND MORE SHOWCASING ELEGANT, PROVOCATIVE, LATEX DESIGNS BY THE BARONESS http://www.baroness.com CRIS RYAN http://w'),
    ('7d6270be-2cd2-49dc-a14c-b486410aaecd','189ed1ee-17a9-4f7f-993d-f6945858002a','latex','d7b7eacc4a8d394ffa3ee6382dd7c05a','supersede','organizer-or-credit','publisher-capture','RMS + ARMORY * ASSTRICKS APPAREL * AUTOBODY * BABYLOVE’S LATEX BAD BRILLIANCE *BADACIOUS *BCALLA BELOVED LITTLE LAMB *BEN COPPERW'),
    ('f4d59c29-46a9-45ce-8ea5-fb1a99dc1b07','3c92261e-17a1-476b-9bd3-f4b6b4b89f77','latex','5487212c319137c71df6020db93256d0','supersede','advertising-or-other-event','publisher-capture','I can get my hands on some, we''ll even be auctioning off latex items as well because you can''t have leather without some rubber i'),
    ('a34d0bf6-15a5-4e25-9dca-6adb979bb1a0','c675b742-7773-4bfd-8a11-d86af6db5b22','latex','35f941319fd9e1d78b34e45cab2e75e4','approve','program','publisher-capture','arty, pour les rubbermen, gimp, drones... venez nager en latex'),
    ('bdce2780-a710-4823-bf2f-908fa64d2ad3','560ea4bf-3e68-4c15-8678-dc47993d4bbb','latex','164fe8a2dd9a9ee2ef4e1db5b7738219','approve','program','publisher-capture','Découvrez les secrets du latex lors de notre atelier exclusif. Apprenez à enfiler, entretenir et'),
    ('418a617f-478d-418a-bad6-da30494d2183','56ddbaa1-0d1b-4eb2-bddb-0c2d8b7aeae6','latex','a90fa2a82a054b6e23fff4fe842eb829','approve','program','publisher-capture','te;. Soyez curieux, laissez vous tenter par les articles latex, cuir, pvc&hellip; qui vous seront propos&eacute;s et repartez plu'),
    ('bc3f7e0f-9df9-4e97-9158-e422e290dc8a','e2e25a03-382c-426a-8cfb-dcc317913f93','latex','7e81a535100de1b920c3629857030934','supersede','unrelated-use','publisher-capture','loc, voie et vitesse. Running : Pas besoin de costume en latex pour &ecirc;tre le prochain Barry Allen sur les bords de Vilaine.'),
    ('a0d553f3-d189-40b2-9fcf-bc611ca1d339','816551e3-e9e5-420d-a53c-1da9779b5fdd','latex','608444460ef316b82e253024ad99ad63','approve','attire','publisher-capture','Contest Part One) To qualify,audience costume must be in Latex, Rubber, Leather, Neoprene, Spandex, or similar associated fabrics'),
    ('65f6f6a7-574d-4b08-a4f6-8141eac59b24','f0ea7153-1988-4897-85d5-b784494708f8','latex','5f5950cfb2985862b28b53786d59f548','approve','program','publisher-capture','ith other kinksters? Want to spend a weekend immersed in latex, leather, and rubber; corset, fishnets, and crinolines; spanking,'),
    ('2e615645-7b2a-4965-9bf1-6479b6d3877f','b87de697-22a0-4bb1-9b0b-2230ba85dfaa','legal-aid','ad8dd1ca32c79221593cc2f0bf388d8f','supersede','organizer-or-credit','publisher-capture','enter.org · (209) 466-7572 Sponsored by California Rural Legal Assistance, Stockton Unified School District, Central United Methodist Church'),
    ('81707c2b-b8c7-433c-bcd8-36013e76ce51','1ebccd37-52a8-4049-9f94-6e28a2a01edd','live-music-venue','193dc573c3401e426370296c211452d4','supersede','organizer-or-credit','publisher-capture','aying the guys are building an ever-growing portfolio of live music achievements as they continue to throw their “Pets Parties” all ov'),
    ('9bef7543-088c-4213-a49d-61bb16285dc9','c39b9b37-965e-47db-ab48-3c6e8f83887e','piss-play','92ce2691296e26d40ebcb901b191a21d','approve','program','publisher-capture','Apéro Découverte "Skin & Piss".'),
    ('55a9d2b0-1c1b-4fb2-9014-c7abb321cfb8','65363e1f-626a-434f-9cbd-2c2f1cbf50df','piss-play','5ef585303e3d7ff69eaeb7ec75d2439c','supersede','unrelated-use','publisher-capture','Vanvoores). Supposedly I spent every Friday in the 90''s piss drunk dancing my ass off to Miss Guy at the legendary SQUEEZEBOX b'),
    ('f0dda388-9ce2-46fe-ac25-d9d93628624a','c361aa4f-938e-4132-b5ea-d6d2a0e1381a','piss-play','31330bf32179f455f37434e1658f5b79','supersede','unrelated-use','publisher-capture','e activities including sunrise meditations on the beach, water sports, and a boat excursion are also being planned. The event will benef'),
    ('56b81668-35f8-49b3-92d7-8b3b39e74291','0698faf6-1dff-4214-a9e9-d8ba7ae927d7','piss-play','b8a0744ee3fd569899867c5d4ce64552','supersede','unrelated-use','publisher-capture','and as The Village Voice says, "comedy that''ll make you piss your pants!" Get your tickets now and see why Dina Martina is a fa'),
    ('a255e556-0684-4bcc-947b-b06482178adb','9b80b30f-16e2-4b58-ba17-fb8064a7e2fa','piss-play','1ea28205f9bc00d58b66570bef08061d','supersede','unrelated-use','publisher-capture','ve Animations Team Scuba diving lessons Area Activities: Water sports through Aqua World Golfing at 2 18-hole, par 72 courses: Greg Norm'),
    ('650e23ae-9561-418d-8df5-1d9afbaced23','f0a54378-14aa-4083-8dba-78f8adb20efa','piss-play','7ea6fafff99a78c90ce3c72a149e08e2','approve','program','publisher-capture','turn into a restless darkroom. No matter what you like, watersports, fist, fuck and or SM or other, you will find it at Dirty Dicks. W'),
    ('6391f957-2170-40a7-a7d6-5866540363f1','15828498-0613-4c0f-8f91-9c1c89752c0b','piss-play','f308115b79839ba40918acbde62945ba','approve','program','publisher-title','Rubb+piss, the pervy party'),
    ('e0ae84ef-cbce-4f9c-a8e5-193103648fe9','960548a2-eb21-4ac2-8a95-f011027ba58b','piss-play','2981e8ae7417980ab67030487d968eaa','supersede','unrelated-use','publisher-capture','ch, plus the app is free, so start downloading, take the piss and we may even have fun this Valentine’s Day on Tinder. Complimen'),
    ('abaa19be-786d-4bb4-9a66-542cba032e29','6493c26d-e8f5-4e03-977a-8142b93e0a01','piss-play','89c026f699b4e218af8739040a4650c2','supersede','unrelated-use','publisher-capture','ke cameras in your shower...they''re cameras...smile, and water sports fetishists can just turn on their sinks. Yes, we will look the oth'),
    ('6e673def-cb9b-465e-9cdf-bc589a63b5b5','93ecd676-e338-46e6-b9f5-41209b451322','piss-play','6e66b4fc1779bdc1b69c3f0116a9f771','approve','program','publisher-title','Yellow facts/piss without dresscode'),
    ('fe7d3712-28cb-424f-8f8b-112d2a779fe8','945b9f29-4def-4f11-99a8-989758f3f088','rubber','31be21c601c26cbfd4dc28436d3ec936','supersede','organizer-or-credit','publisher-capture','ll night long! Special guest appearances by Mr. American Rubber NYC 2014, Spec Onyx, the Men of ONYX Northeast, and many more! 3 M'),
    ('a80c3364-115e-46a2-9e9f-3f939bfe36ff','8a154b3a-1ce7-47bc-a0cf-439b48268fae','rubber','f57f00a582c8e75776e6356b3000b982','approve','attire','publisher-capture','2 - 41015 Sevilla) Sports - Urban - Clubbers - Leather - Rubber - Army - Jockstraps - Underwear - Naked www.intothetank.org www.fa'),
    ('6252193d-45fc-47e0-bd3f-37fa8c360b23','620678a9-0ef5-4203-8cd5-0e2369ff2b0d','rubber','df077821b90f23f27e55cfca0d47a2a5','supersede','unrelated-use','publisher-capture','are a pair of HEELS, a team of four and a desire to burn rubber for charity! Each team may pick the charity they are racing for wi'),
    ('7de527b9-a64e-4c6e-954d-b4c42953d093','73ec1ec7-4ed7-40c7-8bc6-26f8c9875c14','rubber','716d36f631bbbe95e03c996a20c73d8d','approve','attire','publisher-capture','-860-1599 http://albanybound.com/hotel.htm CODE: Leather/Rubber/uniform/jeans/boots/harness/jock/chain Need some gear to get you i'),
    ('d823c409-4705-46bd-92f0-212ab4014753','9c4e4fb9-74a2-4b98-8b01-556577225fc9','rubber','988de598236b099d1fa20b2fa2330f0b','approve','attire','publisher-capture','y to see in ANZAC Day. Dress: Casual, Military, Leather, Rubber, Gear Free entry | Men only VCAT H18/2018 2going Tweet'),
    ('e74f01ab-0d4b-4e76-847f-9b45deed75bd','076327c6-4b1c-42e1-9555-26690fefe24b','rubber','1a72d6faed0e0ad435fb0c1c1b1d84f5','approve','attire','publisher-capture','lloween weekend. Wear your leather, your gas masks, your rubber, your Halloween costume or wear just your smile. Cum dressed up or'),
    ('c90aa640-3fdc-4357-95df-8cbac3af1da6','91e301ee-6a96-43c4-b6f0-6dd94420b915','rubber','91d7515bfe1386ed45fa3a2d13b6bb8b','approve','attire','publisher-capture','owd in Hawaii! Come dressed in your best black, leather, rubber, spandex or gear! We''ve moved to Waikiki! Look to the Black Friday'),
    ('1fa47045-3d6a-48c3-a4f1-38f9e746b9be','99dbd12a-28f0-4b6d-918e-313fdc2333f5','rubber','26cc75c15f6dbade2061d2bdf88a579e','approve','attire','publisher-capture','ey Cee - DJ Dirty Nelly DRESS CODE ENCOURAGED ! Leather, Rubber, Uniform, Sports MEMBERS - $20.00 (SOLD OUT PRE-SALE - $25.00 (SOL'),
    ('f5e73df3-e58d-4f47-a424-a94ea9895602','9559ae7f-497c-4e31-9c6f-df8c5c100307','rubber','106d1159b81c9d3fdb42714c655c01c3','approve','attire','publisher-capture','COLORADO LEATHER PRIDE 2013 LUGG hosted by Mr. Colorado Rubber 2013 Leather. Underwear. Gear. Guys. Grab your LEATHER, SEXY UNDER'),
    ('349449af-7235-4b82-992b-4cdcf379fb35','22c7e9d0-51b3-4180-a8d5-a75ecca258dd','rubber','37885a24084dc3d2d9c201e69556c1ed','approve','program','publisher-capture','Come join RMSF at Edging and watch a live rubber demo featuring "The Bubbler" provided by and seen at Seriousmalebo'),
    ('ef2be7d8-42dd-40c5-8cc8-30380252657a','f95d2210-f4fc-4e5e-be37-cad42bda62fc','rubber','a8870a6cc871769f3f0643bb32f76eba','supersede','advertising-or-other-event','publisher-capture','... The DC Eagle 10pm-4am 110 going Jan 12 MIR at MAL: A Rubber Meet And... Hyatt Regency Washington DC 7pm-9pm 40 going Jan 12 Mi'),
    ('dfb19875-e635-48c5-9ab2-699ecd2421c5','1a6d5ed6-938c-4c24-a4f4-783f35671354','rubber','dbf2a6577c409f710553753f99a7eda1','supersede','unrelated-use','publisher-capture','Drag des villes & drag des champs'),
    ('23e41cf4-7173-4ee6-92cf-35910c459dca','6ad355ba-3ea8-43e4-a964-9fdb062882d5','rubber','49b21f346da1d62f697e20097265b6e8','approve','program','publisher-capture','Dutch rubbermen weekend'),
    ('37203495-5645-4922-af34-d82b6f506fa5','2d3b268b-fb70-49da-8890-e6c5277ae968','rubber','fe0f45435284f4ee4a4ac16d6d46bc8d','supersede','unrelated-use','publisher-capture','UR AND FANCIFUL LABELS. IM SURE ILL BE WEARING SOMETHING RUBBER AND OF A PRIMARY COLOR. SWEETLY AND GENTLEMANLY, FRANKIE 2going Tw'),
    ('f3e9b7c1-208c-4672-affa-d03553be1f72','482ba74f-e151-4f5f-abb4-e22cb661e7cd','rubber','e0971995e3ea82a648f7894a11a0f982','approve','program','publisher-page-rechecked','monthly night dedicated to leather, rubber, harnesses, hoods'),
    ('5068238b-6c0e-4751-accc-2ac927bfee37','e12521b9-a3b5-43bf-b641-0e8202c48547','rubber','db339c58317e50d770e9e74046b58ac2','approve','attire','publisher-capture','ials for everyone in gear....L.U.R.E. Leather, Uniforms, Rubber, Etc. What would the Village People wear? Also Pup''s, Furries, and'),
    ('1b70a7ee-068e-4078-bb95-6e12629a5ce6','6f8522c8-e3f7-4430-9e2c-d291e4770542','rubber','d902d9068384932deaaa483ee02e6d4f','approve','attire','publisher-capture','is required, you can change at the lockers. - Leather - Rubber - Skin - Uniform - Jeans - Sportswear - Underwear - Naked 1going T'),
    ('30c76444-452c-4c94-b7b1-0f1f1efef444','86eb8759-520a-4c9e-a24f-6b5a93d34418','rubber','af0c062186e464c78f73bd2cb2b49143','approve','attire','publisher-capture','re or join in the fun in Sports Gear, Uniform, Neoprene, Rubber, or Work Gear. Spend a night out with the boys, at NJ’s newest Men'),
    ('cbbee8a5-d661-476e-824f-87f574e8be65','584d456f-25c5-4efb-a5e3-976c3ae68fb6','rubber','3e0804e3997ce406d4ee7391b1746f4f','approve','attire','publisher-capture','ether you''re into domination, submission, flogging, CBT, rubber, leather, or bondage, we''d love to have you. GearUp encourages all'),
    ('29556ff0-3f87-48a3-a77a-81ccbd50b998','a5ce75c7-f523-45b7-8281-8d531e20eada','rubber','5c9b3c243c1ee4db47453f03152030cd','approve','attire','publisher-capture','tever your fetish... rugby, baseball, football, leather, rubber, soccer, uniform... you’ll find it here. Gear Up, Team Up is the f'),
    ('23e27cc6-ba79-4a3b-af91-966d21296245','26d5d8f9-e259-4506-a2ea-933fe61055ba','rubber','b739b182cd640973cbbc85e0183730f0','approve','attire','publisher-title','Gummi/rubber outifit only'),
    ('f0e102d9-f002-49ca-b14f-625ea50e3419','f0ba5df9-a064-42e6-91a4-f4b8e34f4491','rubber','7c3a8bcbc06b935477a008bd79a6c5d1','supersede','unrelated-use','publisher-capture','ing bag with these approved props: Newspaper Flashlights Rubber Gloves Noisemakers Toilet Paper Toast (unbuttered!) Party Hats Bel'),
    ('39b99b74-be42-4961-abf9-d5e56862b9af','ee8b6240-945b-4fde-9734-0cc16d557ac3','rubber','81cd48e06a505f9218b5ddf01719aeb8','approve','attire','publisher-capture','ll be... So, Are YOU fetish ? Fancy leather, sportswear, rubber, neoprene, army, police, uniforms or simply skin ? Then this is th'),
    ('beabeea8-2071-4410-8933-510eb444fd23','55d29e6d-1a40-4345-8863-0a9f49603e8a','rubber','2d0aba4c9d611b88c65fea09392cf502','approve','attire','publisher-page-rechecked','Leather, rubber, harness or jock: wear it.'),
    ('b3e43303-ecc6-4d34-b1bf-ee71471a9373','a9ab6c9f-e069-40d0-87c1-e4e265a937fa','rubber','c628de871536ee2f4ce0298e240c1e87','approve','attire','publisher-capture','LEATHER | RUBBER | SPORTSWEAR | WORKWEAR | PUPPY | LYCRA | NEOPRENE | BIKE | MILITA'),
    ('747646f6-9701-44f0-85a5-647820dd31e6','ea7c8460-1f66-46bb-a7ca-1aab29d7ae5f','rubber','a8b997c170def6059102dce5db6e0506','supersede','organizer-or-credit','publisher-capture','eather Expo 6 guests L.U.R.E. Lounge - Leather, Uniform, Rubber, etc. ( voted Detroit''s best Leather Bar 2014) No Cover! Free Secu'),
    ('e0f77fa0-2b6f-4bd1-8536-0194ddd42e23','b08ea61d-1ee8-4be9-9cc1-40a793200dd1','rubber','4eb6e5305128e3280e6314d42b546349','approve','attire','publisher-capture','r your fetish we want you to come hang with us! Leather, rubber, sports and other gear is encouraged! 2going Tweet'),
    ('8045467b-66eb-4566-8887-9d5c1d268d40','f4126692-469d-4c5b-910b-605c65ccade3','rubber','ea1440a9698d771988522413c735bb04','approve','attire','publisher-capture','e with their Leather and Lace Ball. ATTIRE: Leather/Lace/Rubber/Casual Sexy Chic Light Hors D''ouvers all night with music all nigh'),
    ('8d7b4b9c-4625-4956-95c3-45989e9ee50a','c1e1486c-c06c-4ffe-84cc-17e99ac7f761','rubber','1217254beb3274b6c481f01094513895','supersede','unrelated-use','publisher-page-rechecked','rubber stamp carving'),
    ('459c4f2e-cb20-417f-8850-fab5a8f7fb40','c1b4983c-4865-4b58-bdff-ab72b9e5c28b','rubber','6a13d0a9dfabf48adcae6161a9a9ba48','approve','attire','publisher-capture','Because it Felt So Good the First Time! A black leather, rubber, neoprene or gear dance party. This event was a wild hit the last'),
    ('d783bb04-8a9d-4b57-a1b0-083eda28900f','eddc2dac-320d-4bd7-861d-a708e0ddcb1c','rubber','d29affed5281ed01b2691c89014a8160','approve','program','publisher-title','Rubber Slut'),
    ('66749896-7299-4445-a486-b4a4cc0ed38b','be4ae8c5-abb5-4345-83e2-eada94372a0e','rubber','9c81571f0ffb9a4b6f826285fbdaa2d9','supersede','unrelated-use','publisher-capture','ouse collaboration between RyJo and Cody Lee. Along with rubber burning Live PAs throughout the evening by everybody''s favorite Ma'),
    ('f17c8fef-6cbb-4ddb-93e6-92a8f1933139','7fb1d73d-6e27-4431-acbe-21d08a9ba8ca','rubber','01365e834d4ca57caba5f8a8bb7fc9dc','approve','program','publisher-capture','La nuit RUB''ZONE#4 est la seule nuit strict rubber en France. Elle se d&eacute;roule dans les sous-sols parisiens dan'),
    ('1f9c9267-2cf0-4008-9011-ef68df4b2a8c','94ce8117-663e-48a3-ac7b-d5784b3a4641','rubber','e78453916edae0b2b7bfa306bb7a3cc4','approve','attire','publisher-capture','s but is certainly not limited to - vinyl, pvc, leather, rubber, bondage, straps, chaps, full-on goth, punk, cyber, tuxedo, tailco'),
    ('b77dfd85-5b74-460a-9be1-1c61b2ae4264','b8f58782-d961-489a-8cd8-33be0cb4703a','rubber','62b9c0618c6a64cf4af584dae53914ad','approve','program','publisher-capture','e the Leather lounge for all those guys into Leather and Rubber--along with their admirers! The Gay Rugby World cup is also in Man'),
    ('1cbd7e6b-a992-4646-8118-b7dc9f3a477f','326168e5-eb9f-4cc6-a1a0-e493343ea8be','rubber','f092227288c22382da1a0076c2e801dc','supersede','unrelated-use','publisher-capture','welcome to wear any other Gear that you enjoy (leather, rubber, uniform, etc). See Mr. DC''s Allan in Gear and receive special dri'),
    ('344b80f1-33f0-4550-a356-c5af428739a1','268ccf54-643b-496d-9ea9-fad9d75ea1dd','rubber','9a4ad324ff0542153179a8a2ad0e2ffb','approve','program','publisher-capture','mance de Blvck Orgvnik (mommification, gunge, bodyslide, rubber show).'),
    ('20c50c41-003d-4947-860e-ee116456cf3b','f0ea7153-1988-4897-85d5-b784494708f8','rubber','5f5950cfb2985862b28b53786d59f548','approve','program','publisher-capture','Want to spend a weekend immersed in latex, leather, and rubber; corset, fishnets, and crinolines; spanking, bondage, and submissi'),
    ('7ce94162-b6f0-4f33-b08f-a96216a4bed7','4b9b4cf4-e449-4b62-9599-cfe18e1e4280','sex-swing','3b6f73f584b3539a4bb120b1e856ff11','supersede','unrelated-use','publisher-capture','ty''s Blonde Bombshell Femme Mimic as she sings songs and slings jokes! No cover for the show but get there early as this show fill'),
    ('37bf6ce2-711c-4558-969e-b8538559f639','e36d00b6-9f68-41b5-a3fa-23ef26fd7d8f','sex-swing','9bff74f3e0a9ba680c3a738613e85377','supersede','advertising-or-other-event','publisher-capture','bar le Bayard - Sportsgear party-Kiff & Gear, 20h-1h au Sling Club Samedi 11 Décembre : - déjeuner au restaurant l''omnia Lille,'),
    ('d5bc88f0-b76b-4e41-9aad-a28cbc312fca','34a51e1e-7f92-46a0-8018-5d3d9cd19c1d','sex-swing','de194153e2295515f02c479ac981c948','supersede','unrelated-use','publisher-capture','ce? What zingers will Mistress of Ceremonies Lucy Stoole sling this year? Don''t miss it! Come join us in support of the league fo'),
    ('6832179c-b86b-4522-b89b-6f0405a37eca','0d1cf800-ebe9-4054-b620-f7706305301a','sex-swing','5f0d49c06644fd7fb8cf8cf3e2151198','supersede','unrelated-use','publisher-capture','pins Britney all night! Barista bar babe JEFF CHATTERTON slings your drinks till the world ends! AND this time, we can sweat becau'),
    ('c910f019-9fbe-4028-9042-0c72090134f9','206beef5-c330-4939-80a0-35d9a735c2c8','sex-swing','be2a24f81cf501f8e3dfdafe630fae42','supersede','advertising-or-other-event','publisher-capture','Rencontre avec Laurent Herrou, pour son livre Sling'),
    ('5d88995e-6b43-4d4a-b485-3f48e9480d89','e7967f68-ee26-4f85-8969-f0aac51d216d','sex-swing','1f920fe98129540bb68fff4ba26d4577','supersede','advertising-or-other-event','publisher-capture','Soirée fetish Infinity'),
    ('3fdef145-6158-49ca-a372-bd77a857161f','e01ce4ff-8beb-4627-93d6-a86caa06182b','sneakers','8b54135b3cecc9bacc58542b24b0b18e','supersede','unrelated-use','publisher-capture','e are family. And yes, on April 26th when we lace up our sneakers and hit the streets to demonstrate that we remember those we have'),
    ('4ecc9b4d-2dce-4c09-82c3-5934444dbfe7','96a19b67-dcb7-4506-8a0a-8ae8b2003e77','sneakers','1f0dfcfef91e3c4035bea993d58dd419','supersede','organizer-or-credit','publisher-capture','mp DJ''s, Reid Speed, HULK, Curtis B, Animal Crackers and Sneaker and the Dryer. If it''s dirty Electro bass lines and hard hitting b'),
    ('31c4767d-6076-40a4-9f95-1c612658d490','680fd128-aa23-4985-a5af-8cb991a29279','sneakers','8ba34708ecb754fbf8251f3aa25ce954','approve','program','publisher-capture','Blackout sneakers'),
    ('f4d0daec-039b-4af1-883c-32ade8248f09','1294e178-75ff-4778-94d7-e61eef5d0281','sneakers','bbedb2ac67405f2c5ac79472fe006db8','supersede','unrelated-use','publisher-capture','ONLY. DRESS CODE: Dress to Impress. No t-shirts, jeans, sneakers, athletic wear, hats or shorts. 1going Tweet'),
    ('94c14d70-5c6a-4b68-a3ac-7e0a5da55ee6','09656571-c3ae-4029-b04f-a16908019cb9','sneakers','2706d74c21b4d14c0299b3d9c9416b56','approve','program','publisher-capture','n ALL red. (shoes do NOT have to be red) ADDED CATEGORY: SNEAKER vs. SNEAKER...just a HOT sneaker. Additional Info: For questions c'),
    ('df49f672-bd11-46b9-9714-ff8d5c8a7ae5','43cb0b1c-f1fb-4509-adae-50e891175f71','sneakers','ee327720f5bfade07ef71ab60129227e','approve','program','publisher-capture','nouveau rendez-vous d&eacute;di&eacute; aux amateurs de sneakers, de sportswear et d&rsquo;esth&eacute;tique street. Ici, on vient'),
    ('ffbaec7c-ca30-471c-a684-9e79a8a93037','e7b98edd-ddb6-4ecb-9aba-b71e8205c315','sneakers','8bb28dec6e2933b965cd37ebe4b58edb','supersede','unrelated-use','publisher-capture','s being so similar... the flannel, the cargo shorts, the sneakers, the U-hauls, and let''s not forget the power tools. But how true a'),
    ('b2e07f4c-3826-45c1-ab0d-7a20eb341e7f','2f2cd35e-dfc6-4621-af8a-6f7120c2ddc4','sneakers','05b1c5d74b0fd50dae4d8e5222821214','approve','program','publisher-capture','ican 5. FF Runway (1 point each ) women vs bqid vs fq 6. Sneaker vs Sneaker ( 1 point ) 7. OTA Best Dressed (1 point each ) MF vs F'),
    ('ccdcac60-5336-4e9b-944e-137c195a6ee8','12b04b59-709b-47e0-9a9d-3b5c8bbfcdf4','sneakers','477e28f023e0ead5bee7e4bef4e7a154','supersede','unrelated-use','publisher-capture','l / R100 VIP R.O.A.R | No U18s Allowed | Dress: Casual - Sneakers allowed (No takkies/ tracksuit pants etc - No Effort NO ENTRY!) BB'),
    ('aaaeef08-9d4f-4ab2-8cf5-ba85f1a860cc','3a7442ef-378b-4d29-9844-392d29025981','sneakers','4d79b707e7950aafed0f4c3ef2118aac','supersede','unrelated-use','publisher-capture','c on all levels Dress code: Gents – Button up; jeans and sneakers okay Ladies – Dress to impress ——————— ON THE DECKS ——————— —DJ Ka'),
    ('cececf9f-1081-4998-8fab-837e7a722aac','1a5502f2-ecfa-437d-8b46-578e2e4eae49','sneakers','56c072a556101f394c4a5027f05a6dd5','supersede','unrelated-use','publisher-capture','tire: Anything goes (including work clothes, neatly worn sneakers and hats) Let us ease the stress of your hectic work week by surro'),
    ('b56ad7f5-2b03-4ac7-bb87-4fb176c37844','c1d91df4-667b-4199-8072-07d0441e1f0d','sneakers','e070b1c398361f80b3fa8c5d468f3fb0','approve','program','publisher-capture','Commentator vs Commentator OTA CATEGORIES: BEST DRESSED SNEAKER VS SNEAKER OVA MOTHA 2going Tweet'),
    ('28bc9dac-5786-4258-9771-9042f94f3636','2bc166cc-d35f-4a00-a9cc-ce4dc12e5dba','sneakers','707be168645e3f87782a381fa9426d15','approve','program','publisher-capture','ly gay dance party for lads, scallies, skaters, gabbers, sneaker- and sportswearboys of the netherlands! Line up will follow soon!'),
    ('93c1ecfe-72f0-41c8-97c0-ccaa6fe4c239','2eb5c893-274b-4050-a0cf-2be8ccbeddfe','sneakers','e9b20eb05b01e9f18c9b63384ad82d31','supersede','unrelated-use','publisher-page-rechecked','Comfy clothes, sneakers, and water for everyone'),
    ('e3ccb64c-52dd-4bb8-9cc0-fafca2c22783','f3ec3543-0db9-4d36-9b65-56b040ba5712','sneakers','c6f444e89524128656aa56b319d18f80','supersede','unrelated-use','publisher-capture','Masterclass : Dirty Dancing - Tous niveaux'),
    ('02be770f-7feb-4767-95ea-25f371cab537','b861d994-2882-4f42-8a65-15f5bd1d9bd4','sneakers','ff337cdabd1213ced8e9de3bed281d8e','approve','program','publisher-capture','alace. Cocktail attire is required and silver is a must! Sneaker vs. Sneaker: Precious Metal In the new galaxy precious jewels and'),
    ('61dd5f11-f815-475f-833c-9ee681a3d5c8','b707ed99-6a3c-45db-81bd-ecca530cc855','sneakers','d44674fad955744f6e8ca5a79077659d','supersede','organizer-or-credit','publisher-title','Silver Sneakers Yoga'),
    ('4fd55ec1-79b9-46e9-8073-1fb6e46ef289','74982535-b96a-469f-b949-295a1d0c0191','sneakers','8943f52d6a030d5d1bf90c5bb09bb6f3','supersede','organizer-or-credit','publisher-capture','special benefit performance of Ricky Ian Gordon''s "Green Sneakers," held at New York’s LGBT Community Center with stage direction by'),
    ('2ecd6653-31cb-44ac-9693-0ac2269b619f','c7c4728f-efd9-4821-8af9-4e967cd093e6','sneakers','551f2b21ec132a536b877186a8460a9e','approve','program','publisher-capture','Sport/sneakers/skets'),
    ('9401ca00-caaf-46de-becb-6fd89607e6a1','419c2874-312b-4ce4-a7cb-66256a90eb47','sneakers','c5ad3cb1255c6baf021a178eed8c9167','approve','program','publisher-title','Sportswear sneaker skater'),
    ('fb7e4ab3-3f45-4783-9b60-c57b0a7d84de','3eac1440-49e4-4829-8ec2-2e1bbfb01a00','sneakers','c5fc23d762c1124b5bb60a255fb07761','supersede','unrelated-use','publisher-capture','jackets, coats, pants, dresses, sweaters, -shoes, boots, sneakers, high heels, accessories, etc. One amazing opportunity to complete'),
    ('df706f1c-a9b9-4ac2-8e08-d0384c60fa51','5967ccd0-68fe-42ec-affc-edcfafe0a89e','sneakers','5a6f451ee9289eae839956d52efba225','supersede','unrelated-use','publisher-capture','ys) Flip Flops Glow Sticks backpacks T-shirts, jeans and sneakers are OK. Dress code will be strictly enforced! There is a coat chec'),
    ('595b6401-91e5-47eb-8278-60e21d40226c','320bddf4-03e8-4cee-a4fa-a8a263b149e3','sneakers','df08c1e32f1e4d8e191974d56c979047','supersede','unrelated-use','publisher-capture','the hottest mix of naked torsos, sports shorts or pants, sneakers, or jeans, any kind of shorts and boots. A deep, dark and sexy cru'),
    ('06c9c1d2-11ad-4b3b-bb36-6d031b7339e6','52a583f1-5da9-4d97-b529-246a675df495','sneakers','3b6b1a423a70fa49d412fef0f620c7dd','supersede','unrelated-use','publisher-capture','Doors open at 11PM Attire: Upscale Casual (nice hats and sneakers accepted) Hot Ass Music By: Dj Gucci Roxx Cover: FREE before 12AM'),
    ('b98154ed-5be9-4290-a551-861ad990f4a1','01fdf801-3ad9-4393-b0a0-d9fcb05d8fc3','sneakers','71a187a1c50b09b62bdb539a3ce42a03','supersede','unrelated-use','publisher-capture','M we party til 4AM Attire: Upscale Casual (nice hats and sneakers accepted) Hot Ass Music By: Dj Gucci Roxx Cover: FREE before 12AM'),
    ('5949fc39-4dfc-4cdf-98aa-fcba99c1bb6d','08344900-d3a9-4d3a-bddc-1c43553dc210','sneakers','0a087e1cc7c2e0826f8ac359a86096d3','supersede','unrelated-use','publisher-capture','Doors open at 11PM Attire: Upscale Casual (nice hats and sneakers accepted) Hot Ass Music By: Dj Gucci Roxx and Dj Marco Cover: FREE')
  ) v(proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt)
$fn$;
revoke all on function api_private.completed_publisher_tag_decisions() from public,anon,authenticated,service_role;

-- Resolve the exact captured source again at apply time. A changed title, copy,
-- source URL, or event link invalidates the reviewed decision.
create function api_private.completed_publisher_tag_proof(p_proposal uuid,p_lock boolean)
returns jsonb language plpgsql set search_path='' as $fn$
declare
  reviewed record;
  proof jsonb;
begin
  select * into reviewed from api_private.completed_publisher_tag_decisions() d where d.proposal_id=p_proposal;
  if not found then return null; end if;
  if p_lock then
    perform 1 from public.event_sources where id=reviewed.source_id for share skip locked;
    if not found then return null; end if;
  end if;
  select jsonb_build_object('verdict',reviewed.verdict,'basis',reviewed.basis,'source_id',source.id,
    'source_url',source.source_url,'source_slug',source.source_slug,'copy_hash',reviewed.copy_hash,
    'evidence_kind',reviewed.evidence_kind,'excerpt',reviewed.excerpt)
  into proof
  from public.tag_suggestions s
  join public.unified_tags t on t.id=s.tag_id and t.slug=reviewed.slug
  join public.events e on s.entity_type='event' and e.id=s.entity_id
  join public.event_sources source on source.event_id=e.id and source.id=reviewed.source_id
  cross join lateral (
    select coalesce(source.payload#>>'{raw,jsonLd,name}',source.payload#>>'{raw,title}',
      source.payload#>>'{raw,name}',source.payload#>>'{normalized,title}') source_title,
      coalesce(nullif(source.payload#>>'{normalized,description}',''),
      nullif(source.payload#>>'{raw,description}',''),source.payload#>>'{raw,jsonLd,description}') source_text
  ) copy
  where s.id=p_proposal and s.status='pending' and s.source='entity-tag-rules-v1'
    and e.status='completed' and e.is_public and not e.safety_gated and e.duplicate_of_id is null
    and source.source_url like 'https://%'
    and md5(jsonb_build_array(e.title,e.description,source.source_url,copy.source_title,copy.source_text)::text)=reviewed.copy_hash;
  return proof;
end $fn$;
revoke all on function api_private.completed_publisher_tag_proof(uuid,boolean) from public,anon,authenticated,service_role;

-- Keep the reviewed writer's record, assignment, change and audit checks.
-- Captured decisions are visible only to the existing private literal path.
do $patch$
declare
  context_sql text := pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean,boolean)'::regprocedure);
  writer_sql text := pg_get_functiondef('api_private.apply_source_reviewed_tag(uuid,uuid,text,boolean)'::regprocedure);
  replacements text[][];
  entry text[];
begin
  replacements := array[
    array['excerpt text;', 'excerpt text; publisher_review jsonb;'],
    array[$a$ if p_literal and s.metadata->>'origin' in ('imported-tag','catalogue-source-copy')$a$,
      $a$ if p_literal and tbl='events' and e->>'status'='completed'
     and s.metadata->>'origin' in ('catalogue-source-copy','contradictory-source')
   then publisher_review:=api_private.completed_publisher_tag_proof(p_id,p_lock); end if;
   if p_literal and (publisher_review is not null or s.metadata->>'origin' in ('imported-tag','catalogue-source-copy'))$a$],
    array[$a$then excerpt:=api_private.literal_tag_excerpt(s.entity_type,t.slug,coalesce(e->>'title',e->>'name'),e->>'description');end if;$a$,
      $a$then
     excerpt:=case
       when publisher_review->>'verdict'='approve' then publisher_review->>'excerpt'
       when publisher_review->>'verdict'='supersede' then null
       else api_private.literal_tag_excerpt(s.entity_type,t.slug,coalesce(e->>'title',e->>'name'),e->>'description')
     end;
   else publisher_review:=null;
   end if;$a$],
    array[$a$'eligible',eligible,'literal_excerpt',excerpt,$a$,
      $a$'eligible',eligible,'literal_excerpt',excerpt,'publisher_review',publisher_review,$a$]
  ];
  foreach entry slice 1 in array replacements loop
    if strpos(context_sql,entry[1])=0 then raise exception 'Publisher context anchor missing: %',entry[1]; end if;
    context_sql:=replace(context_sql,entry[1],entry[2]);
  end loop;
  execute context_sql;

  replacements := array[
    array[$a$case when p_literal then 'literal_tag_review:v1' else 'source_reviewed_tag:v1' end$a$,
      $a$case when ctx#>>'{publisher_review,verdict}'='approve' then 'completed_publisher_tag:v1'
         when p_literal then 'literal_tag_review:v1' else 'source_reviewed_tag:v1' end$a$],
    array[$a$'source_url',s.metadata->>'source_url','proposal_id'$a$,
      $a$'source_url',coalesce(ctx#>>'{publisher_review,source_url}',s.metadata->>'source_url'),'proposal_id'$a$],
    array[$a$case when p_literal then jsonb_build_object('excerpt',ctx->>'literal_excerpt') else jsonb_build_object() end$a$,
      $a$case when ctx#>>'{publisher_review,verdict}'='approve' then ctx->'publisher_review'
         when p_literal then jsonb_build_object('excerpt',ctx->>'literal_excerpt') else jsonb_build_object() end$a$]
  ];
  foreach entry slice 1 in array replacements loop
    if strpos(writer_sql,entry[1])=0 then raise exception 'Publisher writer anchor missing: %',entry[1]; end if;
    writer_sql:=replace(writer_sql,entry[1],entry[2]);
  end loop;
  execute writer_sql;
end $patch$;

create function api_private.resolve_completed_publisher_tag_reviews(
  p_batch integer default 20, p_dry_run boolean default true, p_skip uuid[] default '{}')
returns jsonb language plpgsql set search_path='' as $fn$
declare
  decision record;
  proposal public.tag_suggestions;
  case_row public.admin_review_cases;
  context jsonb;
  evidence jsonb;
  previous jsonb;
  saved jsonb;
  resolution_note text;
  approved integer:=0;
  superseded integer:=0;
  eligible integer:=0;
  examined integer:=0;
  failures jsonb:='[]';
  flags constant text[] := array['manual_hold','manual_review_required','requires_confirm','force_review',
    'human_reviewed','governance_resolution','hard_blocker'];
begin
  perform api_private.assert_jev_internal();
  if auth.uid() is not null then raise exception 'Internal actor required'; end if;
  if p_batch is null or p_batch not between 1 and 100 or p_dry_run is null then
    raise exception 'Invalid publisher review batch';
  end if;
  if not exists (select 1 from public.admin_automations where slug='review_literal_tags' and enabled)
    or exists (select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled) then
    return jsonb_build_object('skipped','paused');
  end if;
  if not pg_try_advisory_xact_lock(hashtext('review_literal_tags')) then return jsonb_build_object('skipped','already_running'); end if;

  for decision in
    select d.* from api_private.completed_publisher_tag_decisions() d
    join public.tag_suggestions s on s.id=d.proposal_id and s.status='pending'
    join public.admin_review_cases c on c.case_key='tags:'||s.id and c.active
    where d.proposal_id <> all(coalesce(p_skip,'{}'))
    order by (d.slug='leather') desc,d.verdict,d.slug,d.proposal_id
    limit p_batch
  loop
    examined:=examined+1;
    begin
      if not pg_try_advisory_xact_lock(hashtextextended('tags:'||decision.proposal_id,0)) then
        raise exception 'Review case locked';
      end if;

      select * into case_row from public.admin_review_cases c
      where c.active and c.case_key='tags:'||decision.proposal_id and c.family='record'
        and c.item->>'id'=decision.proposal_id::text and c.item->>'queue_type'='tags'
        and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
        and c.members#>>'{0,id}'=decision.proposal_id::text and c.members#>>'{0,queue_type}'='tags'
      for update skip locked;
      if not found or coalesce(case_row.item->'meta','{}') ?| flags
         or coalesce(case_row.item->'risk_flags','{}') ?| flags or case_row.item ?| flags
         or coalesce(case_row.members->0->'meta','{}') ?| flags
         or coalesce(case_row.members->0->'risk_flags','{}') ?| flags or (case_row.members->0) ?| flags
         or exists(select 1 from public.admin_review_automation_jobs j where j.case_id=case_row.id
           and j.status='running' and j.lease_expires_at>now())
      then raise exception 'Review case held, grouped, or unavailable'; end if;

      context:=api_private.tag_review_automation_context(decision.proposal_id,true,true);
      evidence:=context->'publisher_review';
      if context->>'blocker' is not null or evidence->>'verdict' is distinct from decision.verdict
        or evidence->>'copy_hash' is distinct from decision.copy_hash then
        raise exception 'Publisher snapshot changed or proposal is protected';
      end if;
      select * into strict proposal from public.tag_suggestions where id=decision.proposal_id;
      if decision.verdict='approve' then
        if context->>'eligible' is distinct from 'true' then raise exception 'Native approval unavailable'; end if;
      elsif exists(select 1 from public.events e cross join lateral unnest(e.tags) label
                    where e.id=proposal.entity_id and public.resolve_entity_tag(label)=proposal.tag_id)
        or exists(select 1 from public.unified_tag_assignments a where a.entity_id=proposal.entity_id
          and a.entity_type in ('event','events') and a.tag_id=proposal.tag_id)
      then raise exception 'Existing assignment needs separate review'; end if;

      eligible:=eligible+1;
      if p_dry_run then continue; end if;

      if decision.verdict='approve' then
        perform api_private.apply_source_reviewed_tag(proposal.id,proposal.tag_id,
          'Reviewed publisher copy identifies this tag in the event programme or dress guidance.',true);
      else
        resolution_note:=case decision.basis
          when 'organizer-or-credit' then 'Publisher copy credits a person or organization. The tag does not describe the event.'
          when 'advertising-or-other-event' then 'Publisher copy refers to an advertisement, venue, prize, or separate event.'
          else 'Publisher copy uses the term in another sense or as an incidental detail.'
        end;
        previous:=to_jsonb(proposal);
        update public.tag_suggestions s set status='superseded',reviewed_at=now(),
          metadata=coalesce(s.metadata,'{}')||jsonb_build_object('review_resolution',
            evidence||jsonb_build_object('policy','completed_publisher_tag:v1','at',now(),'human_reviewed',false,'note',resolution_note))
        where s.id=proposal.id returning to_jsonb(s) into saved;
        if saved - array['status','reviewed_at','metadata'] is distinct from previous - array['status','reviewed_at','metadata']
          or (saved->'metadata')-'review_resolution' is distinct from previous->'metadata'
        then raise exception 'Incidental resolution changed other proposal facts'; end if;
        insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
        values('tag_suggestion',proposal.id,'completed_publisher_tag_incidental:v1',previous,saved);
      end if;

      update public.admin_review_cases set active=false,updated_at=now() where id=case_row.id;
      if decision.verdict='approve' then approved:=approved+1;
      else superseded:=superseded+1; end if;
    exception when raise_exception or lock_not_available or deadlock_detected then
      failures:=failures||jsonb_build_array(jsonb_build_object('id',decision.proposal_id,'slug',decision.slug,
        'verdict',decision.verdict,'reason',sqlerrm));
    end;
  end loop;
  return jsonb_build_object('dry_run',p_dry_run,'examined',examined,'eligible',eligible,
    'approved',approved,'superseded',superseded,'failures',failures);
end $fn$;
revoke all on function api_private.resolve_completed_publisher_tag_reviews(integer,boolean,uuid[]) from public,anon,authenticated,service_role;

do $verify$
begin
  if exists(
    select 1 from api_private.completed_publisher_tag_decisions() d
    where d.verdict not in ('approve','supersede') or d.excerpt='' or d.copy_hash !~ '^[0-9a-f]{32}$'
  ) or exists (
    select 1 from api_private.completed_publisher_tag_decisions() d group by d.proposal_id having count(*)<>1
  ) or has_function_privilege('authenticated',
    'api_private.resolve_completed_publisher_tag_reviews(integer,boolean,uuid[])','execute') then
    raise exception 'Invalid or exposed completed publisher tag review';
  end if;
end $verify$;
