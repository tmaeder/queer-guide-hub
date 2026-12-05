begin;
do $verify$
begin
  if exists(select 1 from public.events where id in(
    '5d55a311-489a-4757-9957-5ecf94323fae',
    'b336d258-ec8f-4c8e-a66b-02e4e81fa3fb',
    '0da41bf9-6e08-487c-abef-e81ef0565cbd',
    'ffef2c8e-8411-4ac9-890b-effad09e4a85',
    '7bfecfe6-df94-439c-aea2-9ff1f6a62fe2',
    '63612d75-e08a-44ac-be95-c55059dc356a',
    '9c95c08d-b2dc-4e25-8843-606051a1ae7b',
    '7d5952d2-4530-4731-b98c-b6e24937eb61',
    '70164470-14c4-44d0-8de4-ac7e4b82c39e',
    '5e62f179-ed3f-465f-aa9b-2990d7f4fdc3',
    '57be6ec5-fd0a-4f91-aa93-d280e65bf846',
    '205d19c1-0ef6-404a-ba24-b993da1c648e',
    '9c02b4bd-ed27-4f52-87d5-be91d9a3bb88',
    'd8f39e0d-5b5b-43c5-8902-ca8089cf95a2',
    '649998d7-09b9-4ec4-8f30-92f396537962',
    '2c9d3fcb-586e-45de-92de-bd29a39726ac',
    '98c2e480-474f-5ce5-8be1-f2b91fd363ce',
    '1dee4e17-6944-5c91-87eb-21f17457dad1',
    '376513aa-0de7-493d-a999-86c08486bac6'
  ) and duplicate_of_id is not null) then
    raise exception 'Independent programme events, seasons or yearly editions were merged';
  end if;
  if exists(select 1 from public.festivals where slug in(
    'vancouver-pride-parade',
    'brighton-pride-campsite',
    'newcastle-pride-arena',
    'orgullo-panamericano-guadalajara',
    'budapest-gay-pride',
    'berlin-outdoor-fetish-festival',
    'folsom-europe',
    'chicago-pride-fest',
    'northalsted-market-days',
    'pride-filmtage-bremen',
    'queerfilm-festival-bremen'
  ) and (not listed or merged_into_id is not null)) then
    raise exception 'A distinct festival or programme brand was merged';
  end if;
  if exists(
    with expected(duplicate_slug,keeper_slug) as(values
      ('pridefest-perth','pride-wa-pridefest'),
      ('antwerp-gay-pride','antwerp-pride'),
      ('rio-pride','rio-de-janeiro-pride'),
      ('s-o-paulo-gay-pride','s-o-paulo-pride'),
      ('geneva-pride-marche-des-fiertes','geneva-pride'),
      ('berlin-easter-leather-and-fetish-week','easter-berlin-leather-pride'),
      ('berlin-leather-and-fetish-week','easter-berlin-leather-pride'),
      ('berlin-gay-pride','berlin-pride-csd'),
      ('cologne-gay-pride-csd','cologne-pride-csd'),
      ('frankfurt-gay-pride','frankfurt-csd'),
      ('csd-hamburg','hamburg-pride-csd'),
      ('hamburg-gay-pride','hamburg-pride-csd'),
      ('munich-csd','csd-muenchen'),
      ('munich-gay-pride','csd-muenchen'),
      ('christopher-street-day-stuttgart','stuttgart-gay-pride'),
      ('madrid-orgullo','mado-madrid-pride'),
      ('bear-carnival-gran-canaria','bear-carnival'),
      ('maspalomas-gay-pride-gran-canaria','maspalomas-gay-pride'),
      ('seville-pride-orgullo-de-andaluc-a','seville-pride'),
      ('pirkanmaan-pride','manse-pride'),
      ('marseille-pride','pride-marseille-marche-des-fiertes'),
      ('birmingham-gay-pride','birmingham-pride'),
      ('brighton-pride','brighton-and-hove-pride'),
      ('thessaloniki-gay-pride','thessaloniki-pride'),
      ('kansai-rainbow-festa','rainbow-festa'),
      ('tokyo-rainbow-pride','tokyo-pride'),
      ('marcha-del-orgullo-cdmx','mexico-city-gay-pride'),
      ('vallarta-pride','puerto-vallarta-pride-weekend'),
      ('bergen-pride','regnbuedagene'),
      ('ljubljana-gay-and-lesbian-film-festival','lgbt-film-festival'),
      ('denver-pride-weekend','denver-pridefest'),
      ('detroit-gay-pride','motor-city-pride'),
      ('long-beach-pride-fearless-and-free','long-beach-pride-weekend'),
      ('los-angeles-gay-pride','la-pride'),
      ('weho-pride-west-hollywood','weho-pride-weekend'),
      ('memphis-gay-pride-fest-and-parade','midsouth-pride-memphis'),
      ('miami-beach-pride','miami-beach-pride-weekend'),
      ('winter-party-miami','winter-party-festival'),
      ('milwaukee-pride-weekend','pridefest-milwaukee'),
      ('new-york-city-pride','nyc-pride-weekend'),
      ('philly-pride','philadelphia-pride-weekend'),
      ('st-pete-pride','st-pete-pride-weekend'),
      ('csd-hofheim-am-taunus-qg-de-4a72a8413c','taunuspride-meets-hofheim-qg-de-dd0c7225c6')
    )
    select 1 from expected p join public.festivals d on d.slug=p.duplicate_slug
      join public.festivals k on k.slug=p.keeper_slug
    where d.listed or d.merged_into_id is distinct from k.id or not k.listed or k.merged_into_id is not null
      or not exists(select 1 from public.festival_slug_redirects r where r.old_slug=d.slug and r.festival_id=k.id)
  ) then
    raise exception 'Reviewed aliases must have one-hop redirects to a listed canonical brand';
  end if;
end;
$verify$;
rollback;
