-- Recognize explicit activities, facilities and event dress codes found in review.
create or replace function api_private.literal_tag_excerpt(p_type text, p_slug text, p_title text, p_description text)
returns text language sql immutable set search_path = '' as $fn$
  with rule(pattern, mention, programme) as (
    select case p_slug
      when 'drag' then 'drag (shows?|showcases?|pageants?|covens?|performances?|bingo|brunch(es)?|cabaret|revues?|dinners?)'
      when 'karaoke' then 'karaoke'
      when 'film' then '(film|cinema) screenings?|film festivals?|the film screens|the film will be screened'
      when 'film-festival' then 'film festivals?'
      when 'live-music-venue' then 'live music'
      when 'darkroom' then 'dark[ -]?rooms?'
      when 'leather' then '(mr[.]?|mister|miss|ms[.]?) leather|leather (bar|club|community|scene|pride|social|week(end)?|night|contest|party|fetish|dress[ -]?code|gear|balls?|cruise|fest(ival)?|life[ -]?style|and levi night|and bear[- ]themed night)|celebrat(e|es|ing) leather|wear your leather'
      when 'rubber' then 'rubber (club|community|scene|pride|social|week(end)?|night|contest|party|fetish|dress[ -]?code|wear|balls?|fest(ival)?|pool party|enthusiasts)|celebrat(e|es|ing) rubber'
      when 'latex' then 'latex (club|community|scene|party|night|fetish|dress[ -]?code|gear|wear|balls?|fest(ival)?)|wear your latex|experience liquid latex'
      when 'sneakers' then 'sneakers? (party|night|social|fetish|days|enthusiasts)|sneakers?[[:space:]]*(&|and)[[:space:]]*sportswear lovers'
      when 'bdsm' then 'bdsm (workshops?|classes|class|dungeons?|play|party|night|social|events?|demonstrations?)'
      when 'bondage' then 'bondage (workshops?|classes|class|demonstrations?|play|party|night)'
      when 'piss-play' then 'piss[- ]?play|golden showers?|piss(ing)?[ -](party|night|area|show|rooms?)'
      when 'sex-swing' then 'sex swings?|slings?[^.!?]{0,90}\m(cages?|glory holes?|dark[ -]?rooms?|croix de (saint|st) andr[ée])|(?:cages?|glory holes?|dark[ -]?rooms?|croix de (saint|st) andr[ée])[^.!?]{0,90}\mslings?'
      when 'retreat' then 'retreat'
      when 'sapphic' then 'sapphic (night|saturdays?|social|party|meetup|group|event|dance|community)'
      when 'trans' then 'trans (night|social|party|meetup|group|event|day of (visibility|remembrance))'
      when 'counseling' then '(offer(s|ing)?|provide(s|d)?|free|confidential|professional|individual) counsell?ing'
      when 'legal-aid' then '(offer(s|ing)?|provide(s|d)?|free|confidential) legal (aid|advice|assistance)'
      when 'beach' then '(is|it is) ([^.!?]{1,60}[[:space:]])?((nude|naturist|sandy|public|clothing.optional) )beach'
      when 'rapid-test' then 'rapid hiv testing'
      when 'self-test' then 'hiv self[- ]test(s|ing)?'
      end,
      case p_slug when 'film' then 'film|cinema' when 'drag' then 'drag'
        when 'sex-swing' then 'sex swings?|slings?' when 'darkroom' then 'dark[ -]?rooms?'
        when 'film-festival' then 'film festivals?' when 'counseling' then 'counsel(l?ing)'
        when 'piss-play' then 'piss[- ]?play|golden showers?' when 'live-music-venue' then 'live music'
        when 'rapid-test' then 'rapid hiv testing' when 'self-test' then 'hiv self[- ]test(s|ing)?'
        when 'legal-aid' then 'legal (aid|advice|assistance)' else p_slug || 's?' end,
      case p_slug
        when 'leather' then '^[^[:alnum:]]*leather[[:space:]]*([@]|$)|\m(mr[.]*|mister|miss|ms[.]*)([[:space:]]+[[:alnum:]-]+){0,3}[[:space:]]+leather\M|\mleather[[:space:]]*(&|and)[[:space:]]*(lace|levi(s)?)\M|\m(leather (weather|edition|dinner|breakfast|invasion|queen|zone|live|history project|men monthly)|(boys|men) of leather|black leather|leather[- /]+(gear|rubber|latex)|leather, latex and lace|leather bears? (and|night)|leather sir)\M'
        when 'rubber' then '^[^[:alnum:]]*(full[[:space:]]+)?rubber[[:space:]]*$|\m(mr[.]*|mister|miss|ms[.]*) rubber\M|\m(rubber[- ](lust|neopren(e)?)[[:space:]]+party|black rubber|rubber[[:space:]]*&[[:space:]]*gear club|leather-rubber-uniforms party|workshop rubber|ultimate rubber|(gummi/)?rubber out(fi|if)t only)\M'
        when 'latex' then '^[^[:alnum:]]*(full[[:space:]]+)?latex[[:space:]]*$|\m(cuir|leather)[[:space:]]*(&|and)[[:space:]]*latex\M|\mleather, latex and lace\M'
        when 'sneakers' then '^[^[:alnum:]]*(naked[[:space:]]+)?sneakers[[:space:]]*$|\msneakers[[:space:]]*&[[:space:]]*feet[[:space:]]+party\M'
        when 'drag' then '\m(drag (mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|energy)|dragalicious brunch|drag[[:space:]]*&[[:space:]]*str[!i]pper bingeaux|that[’'']s drag)\M'
        when 'social' then '\m(cigar|coffee|community|queer|sapphic|trans|leather|rubber|pride|youth) social\M'
        when 'piss-play' then '\m(kings of piss|wet[[:space:]]*&[[:space:]]*piss)\M'
        when 'lesbian' then '\mlesbian (counselling|counseling|community (center|centre))\M'
      end
  ), fields as (
    select 0 as field_order, coalesce(p_title,'') as content
    union all
    select 1, regexp_replace(regexp_replace(coalesce(p_description,''), '<[^>]+>', ' ', 'g'),
      '(https?://|www[.])[^[:space:]<>]+|[^[:space:]<>]+@[^[:space:]<>]+', ' ', 'gi')
  ), sentences as (
    select 0 as field_order, btrim(content) as sentence from fields where field_order=0
    union all
    select field_order, btrim(sentence)
    from fields cross join lateral regexp_split_to_table(content, '[!?\n]+|[.][[:space:]]+') sentence
    where field_order=1
  )
  select left(sentence, 1000)
  from sentences cross join rule
  where (
    left(sentence, 1000) ~* ('\m(' || pattern || ')\M')
    or ((p_type='event' or (p_type='venue' and p_slug='lesbian')) and field_order=0 and left(sentence,1000) ~* programme)
    or (p_type='event' and field_order=1 and p_slug in ('leather','rubber','latex','sneakers','bondage')
      and (
        left(sentence,1000) ~* ('\m(dress[ -]?codes?|dresscode|suggested dress)\M[^.!?]{0,120}\m(' || mention || ')\M')
        or left(sentence,1000) ~* ('\m(' || mention || ')\M[^.!?]{0,100}\mdress[ -]?code\M')
      )
      and (p_slug <> 'sneakers' or coalesce(p_title,'') ~* '\m(fetish|gear|kink)\M')
      and sentence !~* '\m(allowed|optional|okay|fine)\M')
    or (p_type='event' and p_slug='drag'
      and left(sentence,1000) ~* '\m(hosted by|featuring|performances? by)[^.!?]{0,60}\mdrag (queens?|kings?)\M')
  )
    and (field_order = 0 or (p_type = 'event' and p_slug <> 'retreat') or p_slug='beach'
      or sentence ~* '\m(we (offer|provide|host|have|run)|regular\w*|weekly|every|facilities|equipped|dedicated)\M')
    and sentence !~* '\m(held at|next to|next door|nearby|opposite|formerly|used to|once hosted|follow(s|ing)?|sponsored by|raffle|fundrais\w*)\M'
    and (sentence !~* '\mafter[ -]?party\M' or (p_slug='drag' and coalesce(p_title,'') ~* '\mafter[ -]?party\M'))
    and (sentence !~* '\mtakes place at\M'
      or sentence ~* ('\m(with|featuring|including)\M[^.!?]{0,55}\m(' || pattern || ')\M'))
    and (sentence !~* '\mbenefit\M' or p_slug not in ('counseling','legal-aid','rapid-test','self-test'))
    and not exists (
      select 1 from sentences contradicted
      where regexp_replace(contradicted.sentence, '\mwithout damaging\M', '', 'gi')
        ~* ('\m(no|not|without|never|kein\w*|nicht|sans|sin|pas de|aucun\w*)\M[^,;:]{0,45}\m(' || mention || ')\M')
        or contradicted.sentence ~* ('\m(' || mention || ')\M[^,;:]{0,25}\m(prohibited|banned|forbidden|not allowed|unavailable|verboten|cancelled|canceled)\M')
    )
  order by field_order, length(sentence), sentence
  limit 1
$fn$;
