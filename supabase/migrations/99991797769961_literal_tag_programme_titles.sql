-- Recognize explicit programme names and listed dress codes in catalogue copy.
create or replace function api_private.literal_tag_excerpt(p_type text, p_slug text, p_title text, p_description text)
returns text language sql immutable set search_path = '' as $fn$
  with rule(pattern, mention, programme) as (
    select case p_slug
      when 'drag' then 'drag (shows?|performances?|bingo|brunch(es)?|cabaret|revues?|dinners?|pageants?)'
      when 'karaoke' then 'karaoke'
      when 'film' then '(film|cinema) screenings?|film festivals?'
      when 'film-festival' then 'film festivals?'
      when 'live-music-venue' then 'live music'
      when 'darkroom' then 'dark[ -]?rooms?'
      when 'leather' then '(mr[.]?|mister|miss|ms[.]?) leather|leather (bar|club|community|scene|pride|social|week(end)?|night|contest|party|fetish|dress[ -]?code|gear|balls?|cruise|fest(ival)?|lifestyle|and levi night|and bear[- ]themed night)'
      when 'rubber' then 'rubber (club|community|scene|pride|social|week(end)?|night|contest|party|fetish|dress[ -]?code|gear|wear|balls?|fest(ival)?|pool party)'
      when 'latex' then 'latex (club|community|scene|party|night|fetish|dress[ -]?code|gear|wear|balls?|fest(ival)?)'
      when 'sneakers' then 'sneakers? (party|night|social|fetish|days)'
      when 'bdsm' then 'bdsm (workshops?|classes|class|dungeons?|play|party|night|events?|demonstrations?)'
      when 'bondage' then 'bondage (workshops?|classes|class|demonstrations?|play|party|night)'
      when 'piss-play' then 'piss[- ]?play|golden showers?|piss(ing)? (party|night|area|show|rooms?)'
      when 'sex-swing' then 'sex swings?'
      when 'retreat' then 'retreat'
      when 'sapphic' then 'sapphic (night|saturdays?|social|party|meetup|group|event|dance|community)'
      when 'trans' then 'trans (night|social|party|meetup|group|event|day of (visibility|remembrance))'
      when 'counseling' then '(offer(s|ing)?|provide(s|d)?|free|confidential|professional) (counselling|counseling)'
      when 'legal-aid' then '(offer(s|ing)?|provide(s|d)?|free|confidential) legal (aid|advice|assistance)'
      when 'rapid-test' then 'rapid hiv testing'
      when 'self-test' then 'hiv self[- ]test(s|ing)?'
      end,
      case p_slug when 'film' then 'film|cinema' when 'drag' then 'drag'
        when 'sex-swing' then 'sex swings?' when 'darkroom' then 'dark[ -]?rooms?'
        when 'film-festival' then 'film festivals?' when 'counseling' then 'counsel(l?ing)'
        when 'piss-play' then 'piss[- ]?play|golden showers?' when 'live-music-venue' then 'live music'
        when 'rapid-test' then 'rapid hiv testing' when 'self-test' then 'hiv self[- ]test(s|ing)?'
        when 'legal-aid' then 'legal (aid|advice|assistance)' else p_slug || 's?' end,
      case p_slug
        when 'leather' then '^[^[:alnum:]]*leather[[:space:]]*([@]|$)|\m(mr[.]*|mister|miss|ms[.]*)([[:space:]]+[[:alnum:]-]+){0,3}[[:space:]]+leather\M|\mleather[[:space:]]*(&|and)[[:space:]]*(lace|levi(s)?)\M|\mleather (weather|edition|dinner|breakfast|invasion)\M'
        when 'rubber' then '^[^[:alnum:]]*(full[[:space:]]+)?rubber[[:space:]]*$|\m(mr[.]*|mister|miss|ms[.]*) rubber\M|\mrubber[- ](lust|neopren(e)?)[[:space:]]+party\M'
        when 'latex' then '^[^[:alnum:]]*(full[[:space:]]+)?latex[[:space:]]*$|\m(cuir|leather)[[:space:]]*(&|and)[[:space:]]*latex\M'
        when 'sneakers' then '^[^[:alnum:]]*(naked[[:space:]]+)?sneakers[[:space:]]*$|\msneakers[[:space:]]*&[[:space:]]*feet[[:space:]]+party\M'
        when 'drag' then '\m(drag (mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|energy)|that[’'']s drag)\M'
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
    or (p_type='event' and field_order=0 and left(sentence,1000) ~* programme)
    or (p_type='event' and field_order=1 and p_slug in ('leather','rubber','latex','sneakers')
      and left(sentence,1000) ~* ('\m(dress[ -]?code|suggested dress)[[:space:]]*:[^.;!?]{0,120}\m(' || mention || ')\M')
      and sentence !~* '\m(allowed|optional)\M')
  )
    and (field_order = 0 or (p_type = 'event' and p_slug <> 'retreat')
      or sentence ~* '\m(we (offer|provide|host|have|run)|regular\w*|weekly|every|facilities|equipped|dedicated)\M')
    and sentence !~* '\m(held at|takes place at|next to|next door|nearby|opposite|formerly|used to|once hosted|follow(s|ing)?|after[ -]?party|sponsored by|raffle|benefit|fundrais\w*)\M'
    and not exists (
      select 1 from sentences contradicted
      where contradicted.sentence ~* ('\m(no|not|without|never|kein\w*|nicht|sans|sin|pas de|aucun\w*)\M[^,;:]{0,45}\m(' || mention || ')\M')
        or contradicted.sentence ~* ('\m(' || mention || ')\M[^,;:]{0,25}\m(prohibited|banned|forbidden|not allowed|unavailable|verboten|cancelled|canceled)\M')
    )
  order by field_order, length(sentence), sentence
  limit 1
$fn$;
