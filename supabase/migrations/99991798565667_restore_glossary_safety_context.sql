select set_config('app.actor', 'migration:99991798565667_restore_glossary_safety_context', true);

-- Restore omitted context without replacing later editorial changes.
-- https://rainn.org/share-the-facts/consent-101-respect-boundaries-and-building-trust
update public.unified_tags
set long_description = long_description || E'\n\nSomeone who is unconscious cannot consent to anything. Stop sexual contact if the person cannot communicate a clear choice.'
where slug = 'k-hole' and status = 'active'
  and md5(long_description) = '8a3086e74bec2eddf043c94771933aa4';

-- https://adf.org.au/drug-facts/ghb/
update public.unified_tags
set description = 'Chemsex describes drug use in a sexual context. Methamphetamine is a stimulant and GHB is a depressant. The term is often used in networks of gay, bisexual and other men who have sex with men.',
    short_description = 'Chemsex describes drug use in a sexual context. Methamphetamine is a stimulant and GHB is a depressant. The term is often used in networks of gay, bisexual and other men who have sex with men.'
where slug = 'chemsex' and status = 'active'
  and description = short_description and md5(description) = 'ca008c79f44c57b4160e76772f958e45';

-- https://transcare.ucsf.edu/guidelines/terminology
update public.unified_tags
set long_description = replace(long_description, '<h2>Structure and variation</h2>',
  '<p>Some trans women, non-binary people and intersex people have a penis. Anatomy alone does not tell you someone’s gender.</p><h2>Structure and variation</h2>')
where slug = 'penis' and status = 'active'
  and md5(long_description) = '04a9c0bfed3f83f8bf1ce66831154f8a';
