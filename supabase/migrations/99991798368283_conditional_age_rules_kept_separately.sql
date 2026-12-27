-- normalize_age_restriction() squeezed every wording into one value: "21+ after
-- 10 pm" became 21+ for the whole event, and "under 16s must be accompanied"
-- became all-ages. The condition was lost, because the events trigger replaces
-- the text it is given.
--
-- events.age_restriction now holds a limit only when it applies to everyone for
-- the whole event. A conditional wording goes word for word into
-- events.admission_rules, which the event page already shows as "Admission".
-- Accompaniment is not all-ages unless the source says "all ages" itself, and
-- "16+ (under 18s must be accompanied)" keeps 16+ next to the rule.

-- The wording, when it states a condition; NULL when it is a plain limit.
create or replace function public.conditional_age_rule(p_raw text)
returns text language sql immutable set search_path = 'public', 'pg_temp' as $fn$
  with t as (
    -- "none stated, but ID may be requested after 7pm": the second half is the rule
    select btrim(regexp_replace(btrim(coalesce(p_raw, '')), '^none\s+(stated|mentioned)\s*,?\s*(but\s+)?', '', 'i')) as rule
  )
  select left(rule, 500) from t
  where rule ~* '(accompan|supervis|guardian|\mparents?\M|\mwith an? adult|\mbegleit|erziehungsberechtigt|\meltern\M)'
    or rule ~* '\m(after|before|until|till|from|past|by|ab|bis|nach|vor)\s+\d{1,2}([:.]\d{2})?\s*([ap]\.?m\M|[ap]\.m\.|uhr\M|h\M)'
    or rule ~* '\m(after|before|until|till|from|past|by|ab|bis|nach|vor)\s+\d{1,2}[:.]\d{2}'
    or rule ~* '\m(mon|tues|wednes|thurs|fri|satur|sun)days?\M|\m(weekends?|evenings?|matin[eé]es?|midnight)\M'
    or rule ~* '\mvar(ies|y)\M|\mfor (some|others)\M|\m(recommended|suggested|advised|except|unless)\M|\mbut\M.*\mwelcome\M'
    or (select count(distinct m[1]) from regexp_matches(rule, '(\d{1,2})\s*\+', 'g') m) > 1
$fn$;
comment on function public.conditional_age_rule(text) is
  'The given age wording when it depends on time, day, session or accompaniment, else NULL. Kept in events.admission_rules by normalize_event_taxonomy().';

create or replace function public.normalize_age_restriction(p_raw text)
returns text language plpgsql immutable set search_path = 'public', 'pg_temp' as $fn$
declare
  v text := lower(btrim(coalesce(p_raw, '')));
  v_n integer;
  v_under integer;
begin
  if v = '' or v ~ '^(null|n/a|unknown|none|none (stated|mentioned)\M.*)$' or v like '%implied%' then
    return null;
  end if;

  if public.conditional_age_rule(p_raw) is not null then
    -- Only accompaniment leaves a limit standing, and only one the source states.
    if public.conditional_age_rule(regexp_replace(v,
         '(accompan|supervis|guardian|\mparents?\M|\mwith an? adult|\mbegleit|erziehungsberechtigt|\meltern\M)', '', 'g')) is not null then
      return null;
    end if;
    if v ~ 'all[- ]age|no age limit|family friendly' then return 'all-ages'; end if;
    v_n := (regexp_match(v, '^\D{0,12}(\d{1,2})\s*\+'))[1]::integer;
    v_under := (regexp_match(v, '(?:under|unter)[- ]?(\d{1,2})'))[1]::integer;
    if v_n between 5 and 99 and v_under > v_n then return v_n::text || '+'; end if;
    return null;
  end if;

  if v ~ 'all[- ]age|no age limit|family friendly' then return 'all-ages'; end if;
  if v ~ 'adults?[- ]only' then return '18+'; end if;

  v_n := (regexp_match(v, '(\d{1,2})'))[1]::integer;
  if v_n is null or v_n < 5 or v_n > 99 then return null; end if;
  return v_n::text || '+';
end $fn$;
comment on function public.normalize_age_restriction(text) is
  'One limit that applies to everyone for the whole event, as <n>+ or all-ages, else NULL. Conditional wording is returned by conditional_age_rule().';

do $patch$
declare
  v_def text := pg_get_functiondef('public.normalize_event_taxonomy()'::regprocedure);
  c_old constant text := '    NEW.age_restriction := public.normalize_age_restriction(NEW.age_restriction);';
  c_new constant text := $b$    -- Read before the column is reduced to a plain limit; repeated text is not added twice.
    IF position(lower(public.conditional_age_rule(NEW.age_restriction)) in lower(coalesce(NEW.admission_rules, ''))) = 0 THEN
      NEW.admission_rules := concat_ws(CASE WHEN btrim(NEW.admission_rules) ~ '[.!?]$' THEN ' ' ELSE '. ' END,
        nullif(btrim(NEW.admission_rules), ''), public.conditional_age_rule(NEW.age_restriction));
    END IF;
$b$;
begin
  if position('conditional_age_rule' in v_def) > 0 then return; end if; -- functiondef-assert-ok: idempotence test, no comment names the function
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'normalize_event_taxonomy: anchor not found exactly once';
  end if;
  execute replace(v_def, c_old, c_new || c_old);
end $patch$;

-- 20260801150315 kept the original wording of the rows it rewrote. Give it to the
-- trigger again; rows an editor has since given admission rules stay as they are.
update public.events set age_restriction = enrichment_status->>'age_restriction_raw'
where admission_rules is null and public.conditional_age_rule(enrichment_status->>'age_restriction_raw') is not null;

-- Three upcoming events whose own description states the condition.
update public.events e set age_restriction = v.rule
from (values
  ('pride-cymru-2027-1', 'Under-16s must be accompanied by an adult.', 'Under-16s must be accompanied by an adult'),
  ('karaoke-night-at-alfie-s-wild-ride', 'Ages 21+ after 21:00.', 'ages 21+ after 21:00'),
  ('queer-eye-for-the-magi-2026-a-holigay-cabaret',
   'This show is intended for adults, but minors are welcome when accompanied by a parent or guardian.',
   'minors are welcome when accompanied by a parent or guardian')
) v(slug, rule, stated)
where e.slug = v.slug and e.admission_rules is null and position(v.stated in e.description) > 0;

do $verify$
declare r record;
begin
  for r in select * from (values
    ('18+', '18+', false), ('all-ages', 'all-ages', false), ('Over 18s only', '18+', false), ('ab 18 Jahren', '18+', false),
    ('21+ after 10 pm', null, true), ('ab 22 Uhr nur ab 18', null, true), ('18+ on Friday evening', null, true),
    ('under-16s must be accompanied by an adult', null, true), ('18+ or accompanied by an adult', null, true),
    ('All ages welcome, guests under 18 must be accompanied by a parent', 'all-ages', true),
    ('16+ (under 18s must be accompanied by an adult over 21)', '16+', true),
    ('18+ for some events, 21+ for others', null, true)
  ) x(raw, age, conditional) loop
    if public.normalize_age_restriction(r.raw) is distinct from r.age
       or (public.conditional_age_rule(r.raw) is not null) <> r.conditional then
      raise exception 'age wording "%": got %, rule %', r.raw, public.normalize_age_restriction(r.raw), public.conditional_age_rule(r.raw);
    end if;
  end loop;
end $verify$;
