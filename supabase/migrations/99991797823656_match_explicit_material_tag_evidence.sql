-- Recognize explicit gear programmes, shop inventory and venue facilities.
do $literal$
declare
  definition text:=pg_get_functiondef('api_private.literal_tag_excerpt(text,text,text,text)'::regprocedure);
  entry text[];
begin
  foreach entry slice 1 in array array[
    array[$old$|leather sir|noches?$old$,$new$|leather sir|leather family socials?|noches?$new$],
    array[$old$|workshop rubber|ultimate rubber|$old$,$new$|workshop rubber|ultimate rubber|rubber strict dress[ -]?code|$new$],
    array[$old$|\mleather, latex and lace\M'$old$,$new$|\m(leather, latex and lace|braderies?( de)? latex)\M'$new$],
    array[$old$  )
  select left(sentence, 1000)
  from sentences cross join rule$old$,$new$  ), evidence as (
    select sentences.*, rule.*,
      p_type='venue' and field_order=1 and p_slug in ('leather','latex') and (
        sentence ~* ('^(?:(?:leather|rubber|latex|swimwear|fetishwear|gear|apparel|clothing)'
          || '(?:[[:blank:]]*,?[[:blank:]]+(?:and[[:blank:]]+)?)){0,5}' || p_slug
          || '\M(?:[[:blank:]]*,?[[:blank:]]+(?:and[[:blank:]]+)?'
          || '(?:leather|rubber|latex|swimwear|fetishwear|gear|apparel|clothing)){0,5}'
          || '[[:blank:]]+(?:stores?|shops?|boutiques?)\M')
        or (p_slug='leather' and sentence ~* '\m(with|has|features|equipped with)\M[^.!?]{0,100}[[:blank:],](a[[:blank:]]+)?leather rooms?\M')
      ) as material_venue
    from sentences cross join rule
  )
  select left(sentence, 1000)
  from evidence$new$],
    array[$old$    or (p_type='event' and p_slug='drag'
$old$,$new$    or material_venue
    or (p_type='event' and field_order=1 and p_slug in ('leather','rubber','latex')
      and sentence ~* ('\m(party|night|dance|social|meetup)\M[^.!?]{0,110}\mfor the[[:blank:]]+'
        || '(?=[^.!?]{0,65}\m' || p_slug || '\M[^.!?]{0,60}\mcommunity\M)'
        || '(?:(?:leather|leathermen|rubber|latex|pup|pet|gear|kink)(?:[[:blank:]]*,?[[:blank:]]+(?:and[[:blank:]]+)?)){1,6}community\M'))
    or (p_type='event' and p_slug='drag'
$new$],
    array[$old$or p_slug='beach'
$old$,$new$or p_slug='beach' or material_venue
$new$],
    array[$old$where regexp_replace(contradicted.sentence, '\mwithout damaging\M', '', 'gi')$old$,
      $new$where regexp_replace(contradicted.sentence,
        case when p_type='event' and p_slug in ('leather','rubber','latex')
          then '\m(without damaging|not restricted to|not acceptable unless worn (over|underneath|with))\M|\m(not|without) (a|at least one) (major|substantial) (item|piece) of(?=[[:blank:]]+' || p_slug || '\M)'
          else '\mwithout damaging\M' end, '', 'gi')$new$]
  ] loop
    if strpos(definition,entry[1])=0 then raise exception 'Material evidence rule changed'; end if;
    definition:=replace(definition,entry[1],entry[2]);
  end loop;
  execute definition;
end $literal$;

do $regressions$
declare
  failures text;
begin
  select string_agg(test,', ' order by test) into failures
  from (values
    ('apparel condition','event','leather','Code Black','Strict dress code: leather only. Garments include but are not restricted to a leather harness. Boots are not a major item of leather. Jeans without a major item of leather will be refused. Blue denim is not acceptable unless worn underneath leather chaps.',true),
    ('community gear list','event','rubber','Gear Night','Dance party with DJ Scotty J for the leather, pup, rubber and gear community and anyone curious.',true),
    ('named leather social','event','leather','Leather Family Social',null,true),
    ('French rubber dress code','event','rubber','WE Rubber - Soirée Rubber Strict dress code',null,true),
    ('French latex sale','event','latex','WE Rubber - Braderie latex',null,true),
    ('leather shop inventory','venue','leather','Full Kit Gear','Leather, latex and swimwear store in Andersonville.',true),
    ('latex shop inventory','venue','latex','Full Kit Gear','Leather, latex and swimwear store in Andersonville.',true),
    ('venue room facilities','venue','leather','Gayworld','Shop and club with video cabins, a cinema, a leather room, and a bar.',true),
    ('material prohibited','event','leather','Leather Family Social','No leather is allowed tonight.',false),
    ('different event','event','leather','Disco Revival Beer Bust','Dance to disco. More events in Phoenix: Mr. Phoenix Leather 2018.',false),
    ('publisher credit','event','leather','Gear Happy Hour with The Leather Archives','A gear happy hour hosted with the Leather Archives & Museum.',false),
    ('sponsor prize','event','leather','Gear Night','Sponsored by a shop offering a leather wallet raffle prize.',false),
    ('past facilities','venue','leather','Another Club','Previously a cafe. The building formerly had a leather room.',false),
    ('nearby shop','venue','latex','Neighbouring venue','Next to a leather, latex and swimwear store.',false),
    ('generic footwear','event','sneakers','Fetish Party','Dress code: leather or rubber. Sneakers or boots must be worn.',false)
  ) cases(test,kind,tag,title,body,expected)
  where (api_private.literal_tag_excerpt(kind,tag,title,body) is not null) is distinct from expected;
  if failures is not null then raise exception 'Material evidence regression: %',failures; end if;
end $regressions$;
