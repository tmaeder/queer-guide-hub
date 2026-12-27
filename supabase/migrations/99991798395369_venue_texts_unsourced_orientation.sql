-- Six public venue texts state the sexual orientation of staff or owners, one
-- with a full name, and no public source from the business itself was found
-- (searched 2026-12-27). The statement is removed, the rest of the text stays.
-- Texts with a self-description or press source are unchanged.
-- Matched on the exact old wording, so an edited text is left alone.
do $$
declare
  part record;
begin
  perform set_config('app.actor', 'migration:venue_texts_unsourced_orientation', true);
  for part in select * from (values
    ('Casual fine-dining restaurant from gay owner % and head chef %, cooking with local produce.', null,
     'Casual fine-dining restaurant cooking with local produce.'),
    ('East End warehouse bistro with LGBTQIA+ owners, serving%', 'with LGBTQIA+ owners, serving', 'serving'),
    ('Very nice music and friendly gay owner.', null,
     'Bar in the Paradise Complex at Patong Beach with very nice music.'),
    ('Mostly straight but many gay waiters.', null, 'Mostly straight crowd.'),
    ('Venezuelan & mediterranean food. Lesbian owners. %', ' Lesbian owners.', ''),
    ('%This is an lgbtq+ friendly company with several lgbtq+ staff at this specific location.%',
     ' with several lgbtq+ staff at this specific location.', '.')
  ) p(pattern, old_text, new_text) loop
    update public.venues
    set description = case when part.old_text is null then part.new_text
      else replace(description, part.old_text, part.new_text) end
    where description like part.pattern;
  end loop;
  if exists (select 1 from public.venues where duplicate_of_id is null
    and slug in ('lola-6', 'bistrotheque-1', 'kai-boy-bar', 'caffe-al-teatro-2', 'my-way', 'carter-s-1')
    and description ~* '(gay|lesbian|lgbt\S*) (owner|staff|waiter)') then
    raise exception 'An unsourced statement about staff or owners is still published';
  end if;
end
$$;
