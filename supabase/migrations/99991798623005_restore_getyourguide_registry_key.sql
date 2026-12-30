-- Restore the existing enabled partner using the same mapping as the worker fallback.
UPDATE public.affiliate_partners
SET go_key = 'getyourguide', sub_field = 'gyg_placement', vertical = 'activity'
WHERE lower(partner_name) = 'getyourguide' AND enabled AND go_key IS NULL
  AND 'getyourguide.com' = ANY(domains)
  AND NOT EXISTS (SELECT 1 FROM public.affiliate_partners WHERE go_key = 'getyourguide');
