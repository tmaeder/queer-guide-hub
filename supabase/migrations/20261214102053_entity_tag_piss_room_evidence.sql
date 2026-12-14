-- A dedicated piss room is explicit play-facility evidence.
UPDATE public.entity_tag_rules SET context_pattern=replace(context_pattern,'party|night|area|show','party|night|area|show|rooms?')
 WHERE tag_id=(SELECT id FROM public.unified_tags WHERE slug='piss-play' AND status='active' AND merged_into_id IS NULL);

