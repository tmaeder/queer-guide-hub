-- Eleven country descriptions named the wrong year for a law, and Iceland's the
-- wrong year for decriminalisation. The years came from a language model; the
-- reference is the ILGA data on the same row. Only the clause with the year
-- changes. For the Central African Republic and Equatorial Guinea the data has no year
-- (0 = unknown) and documents arrests and torture, while the text spoke of "some
-- level of legal protection": title and text are replaced (approved by the editor).
-- The same text is in editorial_long (crawlers) and, for four countries, in the
-- translations.

select set_config('app.actor', 'migration:country_description_legal_years', true);

create temporary table _legal_year_fix (code text, old_text text, new_text text) on commit drop;
insert into _legal_year_fix values
  ('AD', 'including the legalization of same-sex marriage in 2020', 'including same-sex marriage since 2023'),
  ('BO', 'civil unions available to same-sex couples since 2020', 'civil unions available to same-sex couples since 2023'),
  ('IS', 'legal in the country since 1992', 'legal in the country since 1940'),
  ('LC', 'same-sex activity has been legal since 2015', 'same-sex activity has been legal since 2025'),
  ('LI', 'same-sex marriage has been recognized since 2011', 'same-sex marriage has been recognized since 2025'),
  ('MX', 'legal nationwide since 2020', 'legal nationwide since 2022'),
  ('NA', 'Same-sex activity has been legal since 1990', 'Same-sex activity has been legal since 2024'),
  ('SI', 'same-sex marriage legalized in 2020', 'same-sex marriage legal since 2023'),
  ('SK', 'legal in Slovakia since 1961', 'legal in Slovakia since 1962'),
  ('SM', 'through civil unions since 2019', 'through civil unions since 2018');

update public.countries c
set description = replace(c.description, f.old_text, f.new_text),
    editorial_long = replace(c.editorial_long, f.old_text, f.new_text)
from _legal_year_fix f
where c.code = f.code and c.duplicate_of_id is null
  and (position(f.old_text in c.description) > 0 or position(f.old_text in c.editorial_long) > 0);

create temporary table _new_text (code text, old_text text, hook text, body text) on commit drop;
insert into _new_text values
  ('CF', 'has been legal in the country since 1962',
    'No law against same-sex activity in private, but documented arrests',
    'Same-sex activity between adults in private is not a crime in the Central African Republic. The penal code punishes "acts against nature committed in public" more harshly than other public morality offences. ILGA World documents two cases: in 2014, military personnel held three people for three days without a warrant and beat them, and in 2017 police held a gay man for three days before releasing him for lack of evidence. The law does not protect LGBTQ+ people from discrimination at work, in housing or in health care. Same-sex couples have no legal recognition and cannot adopt.'),
  ('GQ', 'has been legal since 1992',
    'No general law against same-sex activity, but documented detention and torture',
    'Equatorial Guinea has no general law against same-sex activity, but a military court convicted a soldier for it in 2019. ILGA World documents arbitrary detention, extortion, beatings and torture of LGBTQ+ people by police and military officers, including in Malabo and Bata. Lesbian and bisexual women and trans people are particularly at risk. A bill to criminalise same-sex activity was reported to be in preparation in 2019 and 2020. Since 2022 the law bans discrimination at work because of sexual orientation, but not because of gender identity. Same-sex couples have no legal recognition and cannot adopt.');

-- Only the known old text is replaced. The daily run may have emptied the title.
update public.countries c
set editorial_hook = case when c.editorial_hook is null or c.editorial_hook like 'Same-sex activity legal since %'
      then n.hook else c.editorial_hook end,
    description = case when position(n.old_text in c.description) > 0 then n.body else c.description end,
    editorial_long = case when position(n.old_text in c.editorial_long) > 0 then n.body else c.editorial_long end,
    description_i18n = case when position(n.old_text in c.description) > 0 then '{}' else c.description_i18n end
from _new_text n
where c.code = n.code and c.duplicate_of_id is null
  and (position(n.old_text in c.description) > 0 or position(n.old_text in c.editorial_long) > 0);

-- Translations carry the year as digits, once per text.
update public.countries c
set description_i18n = (
  select jsonb_object_agg(t.key, case
    when jsonb_typeof(t.value) = 'string'
      and (length(t.value #>> '{}') - length(replace(t.value #>> '{}', y.old_year, ''))) = 4
    then to_jsonb(replace(t.value #>> '{}', y.old_year, y.new_year)) else t.value end)
  from jsonb_each(c.description_i18n) t)
from (values ('BO', '2020', '2023'), ('IS', '1992', '1940'), ('NA', '1990', '2024'), ('SK', '1961', '1962'))
  y(code, old_year, new_year)
where c.code = y.code and c.duplicate_of_id is null
  and jsonb_typeof(c.description_i18n) = 'object' and position(y.old_year in c.description_i18n::text) > 0;

do $verify$
declare
  bad text;
begin
  select string_agg(c.code, ', ') into bad
  from public.countries c join (select code, old_text from _legal_year_fix union all select code, old_text from _new_text) f
    on f.code = c.code
  where c.duplicate_of_id is null
    and (position(f.old_text in c.description) > 0 or position(f.old_text in c.editorial_long) > 0);
  if bad is not null then
    raise exception 'wrong legal year still published: %', bad;
  end if;
end;
$verify$;
