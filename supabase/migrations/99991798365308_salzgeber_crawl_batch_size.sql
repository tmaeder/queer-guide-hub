-- 99991798362783 set 40 pages per run for the two large Salzgeber catalogues.
-- Its pages are 430 KB each, and parsing 40 of them exceeds the CPU allowance of
-- the edge function: HTTP 546, nothing stored and the cursor not moved, so every
-- later run would have failed on the same pages. Runs of 10 to 15 pages pass.
update public.marketplace_merchants set config = config || '{"lookahead": 12}'::jsonb
where provider = 'crawl' and slug in ('salzgeber-buch', 'salzgeber-film') and (config->>'lookahead')::int > 12;
