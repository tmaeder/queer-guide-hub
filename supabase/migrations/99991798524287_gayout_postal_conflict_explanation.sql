-- Editor-facing explanation for the GayOut public US business postal hold.
-- This inserts documentation only; no schema or source data changes. Keep any
-- existing human-authored text for the same key.
insert into public.pipeline_explanations(key,title,body,what_now,severity) values
('pipeline-validate:E_GAYOUT_POSTAL_LOCATION_CONFLICT','Source postal location needs verification',
 'The explicit US postal address disagrees with the listing locality or another structured address fact, or an explicit structured field could not be interpreted. The original evidence is retained and the source is held for review rather than guessing a city or postcode.',
 'Compare the exact public business address with the official operator or public authority. Correct only independently verified location facts, preserve the original receipt, and revalidate the listing.','blocking')
on conflict(key) do nothing;
