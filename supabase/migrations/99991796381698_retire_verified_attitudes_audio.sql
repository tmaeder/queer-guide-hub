-- Publisher archive, verified 2026-12-04: the title-identical episode is now
-- members-only. Its former share page and MP3 both return HTTP 404.
-- Preserve the episode and its canonical /news/ URL; credit the official archive
-- without advertising a playable audio object. Exact old values below retain
-- the prior attribution/enclosure and make this a guarded, reviewable repair.
set local lock_timeout = '1s';
set local statement_timeout = '5s';

update public.news_articles
set url = 'https://attitudespodcast.com/episode/ep-777-south-carolina-arts-commission-feeding-your-mitochondria-and-fun-nominal-brunch/',
    audio_url = null,
    updated_at = now()
where id = '15ba339a-b2d5-40e7-9b0f-a36f05ddd2b3'::uuid
  and slug = 'south-carolina-arts-commission-feeding-your-mitochondria-and-fun-nominal-brunch-6a7fc3b6'
  and source_id = '1cf54439-f960-45ae-9c1e-0adced96f507'::uuid
  and media_type = 'podcast'
  and url = 'https://share.transistor.fm/s/02b36145'
  and audio_url = 'https://media.transistor.fm/02b36145/3d7c68ce.mp3'
  and duplicate_of_id is null
  and archived_at is null;
