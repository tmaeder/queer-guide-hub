-- One spelling for street names, applied on every write to venues.street.
--
-- WHY: the site shows street names in one spelling (plan
-- docs/plans/2026-12-17-address-normalization.md §13): "Strasse" without ß in
-- DE/AT/CH/LI (decision 2026-12-22), and the trailing US/CA street type written
-- out ("13th Street", not "13th St"). The backlog is rewritten by
-- scripts/data-quality/normalize-street-abbreviations.mjs. Without this
-- trigger every new venue from ingest, the editor's address picker or the
-- address-parts backfill would arrive in the source's spelling again.
--
-- WHAT:
--   1. public.normalize_street_spelling(street, country_code) -> (street, rule):
--      the SQL twin of expandStreetAbbreviation() in src/lib/streetAbbrev.ts.
--      Same rules, same rule names, NULL when nothing applies.
--      src/lib/__tests__/streetSpellingSqlParity.test.ts runs every TS test
--      case through both and fails on any difference, so a change to one side
--      that is not made on the other cannot ship.
--   2. trg_venues_zz_street_spelling: BEFORE INSERT OR UPDATE on venues,
--      rewrites new.street and stamps enrichment_status.street_abbrev with the
--      old value. UNSCOPED on purpose: country_id is often written by
--      trg_venues_geo_derive in the same statement, and a column-scoped
--      trigger fires on the columns named in the statement, not on what
--      another BEFORE trigger wrote (the 20260807100200 trap). It returns early
--      when neither street nor country_id changed, so other writes pay one
--      comparison.
--
-- Trigger order: BEFORE triggers fire in NAME order. `trg_venues_zz_…` sorts
-- after trg_venues_address_parts (blank -> NULL) and trg_venues_geo_derive
-- (country_id), and before zzz_private_address_guard, so the guard sees the
-- final street.
--
-- Letters: TS uses \p{L}; here a letter is anything that is not whitespace,
-- a digit or ASCII punctuation, which agrees for every street the parity test
-- covers and does not depend on the server's locale.

create or replace function public.normalize_street_spelling(
  p_street text,
  p_country_code text,
  out street text,
  out rule text
)
language plpgsql
immutable
set search_path = public
as $fn$
declare
  s text;
  cc text := upper(coalesce(p_country_code, ''));
  m text[];
  toks text[];
  i int;
  bare text;
  full_word text;
  ss text;
begin
  street := null;
  rule := null;
  s := btrim(regexp_replace(coalesce(p_street, ''), '[[:space:]]+', ' ', 'g'));
  if s = '' then
    return;
  end if;

  if cc in ('DE', 'AT', 'CH', 'LI') then
    -- Glued: "Hauptstr." / "Hauptstr" -> "Hauptstrasse". Needs a letter before.
    m := regexp_match(s, '^(.*[^[:space:][:digit:][:punct:]])str\.?$');
    if m is not null then
      street := m[1] || 'strasse';
      rule := 'de:str:glued';
    else
      -- Separate or hyphenated last word: "Berliner Str." / "Karl-Marx-Str."
      m := regexp_match(s, '^(.*[^[:space:]])([[:space:]-])Str\.?$');
      if m is not null then
        street := m[1] || m[2] || 'Strasse';
        rule := 'de:str:word';
      else
        -- Leading: "Str. des 17. Juni". Needs the period.
        m := regexp_match(s, '^Str\.[[:space:]]+([^[:space:]].*)$');
        if m is not null then
          street := 'Strasse ' || m[1];
          rule := 'de:str:leading';
        end if;
      end if;
    end if;

    ss := regexp_replace(coalesce(street, s), '([Ss])traße', '\1trasse', 'g');
    if ss <> coalesce(street, s) then
      street := ss;
      rule := case when rule is null then 'de:ss' else rule || '+ss' end;
    end if;

  elsif cc in ('US', 'CA') then
    if s !~ '[a-z]' then
      return; -- all caps or no letters: leave alone
    end if;
    toks := string_to_array(s, ' ');
    i := array_length(toks, 1);
    if i >= 2 and regexp_replace(toks[i], '\.$', '') in ('N','S','E','W','NE','NW','SE','SW') then
      i := i - 1;
    end if;
    if i < 2 then
      return; -- the type word needs a name before it
    end if;
    bare := regexp_replace(toks[i], '\.$', '');
    full_word := case bare
      when 'St' then 'Street'
      when 'Ave' then 'Avenue'
      when 'Av' then 'Avenue'
      when 'Blvd' then 'Boulevard'
      when 'Rd' then 'Road'
      when 'Dr' then 'Drive'
      when 'Ln' then 'Lane'
      when 'Pl' then 'Place'
      when 'Ct' then 'Court'
      when 'Hwy' then 'Highway'
      when 'Pkwy' then 'Parkway'
      when 'Pky' then 'Parkway'
      when 'Sq' then 'Square'
      when 'Ter' then 'Terrace'
      when 'Cir' then 'Circle'
      when 'Trl' then 'Trail'
    end;
    if full_word is null then
      return;
    end if;
    toks[i] := full_word;
    street := array_to_string(toks, ' ');
    rule := 'en:' || lower(bare);
  end if;

  if street is not null and street = s then
    street := null;
    rule := null;
  end if;
end
$fn$;

comment on function public.normalize_street_spelling(text, text) is
  'SQL twin of expandStreetAbbreviation() (src/lib/streetAbbrev.ts): one street spelling per country. NULL street = nothing to change. Parity-tested by streetSpellingSqlParity.test.ts.';

create or replace function public.venues_street_spelling()
returns trigger
language plpgsql
set search_path = public
as $fn$
declare
  v_cc text;
  r record;
begin
  if new.street is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.street is not distinct from old.street
     and new.country_id is not distinct from old.country_id then
    return new;
  end if;
  if new.country_id is null then
    return new;
  end if;

  select c.code into v_cc from public.countries c where c.id = new.country_id;
  r := public.normalize_street_spelling(new.street, v_cc);
  if r.street is null then
    return new;
  end if;

  new.enrichment_status := coalesce(new.enrichment_status, '{}'::jsonb)
    || jsonb_build_object('street_abbrev', jsonb_build_object(
         'source', 'street-spelling-trigger@1',
         'rule', r.rule,
         'from', new.street,
         'at', now()));
  new.street := r.street;
  return new;
end
$fn$;

drop trigger if exists trg_venues_zz_street_spelling on public.venues;
create trigger trg_venues_zz_street_spelling
  before insert or update on public.venues
  for each row execute function public.venues_street_spelling();

do $verify$
declare
  r record;
begin
  r := public.normalize_street_spelling('Augsburger Straße', 'DE');
  if r.street is distinct from 'Augsburger Strasse' then
    raise exception 'street spelling: Augsburger Straße -> %', r.street;
  end if;
  r := public.normalize_street_spelling('Hauptstr.', 'AT');
  if r.street is distinct from 'Hauptstrasse' or r.rule is distinct from 'de:str:glued' then
    raise exception 'street spelling: Hauptstr. -> % (%)', r.street, r.rule;
  end if;
  r := public.normalize_street_spelling('Richmond St W', 'CA');
  if r.street is distinct from 'Richmond Street W' then
    raise exception 'street spelling: Richmond St W -> %', r.street;
  end if;
  r := public.normalize_street_spelling('St Laurent Blvd', 'CA');
  if r.street is distinct from 'St Laurent Boulevard' then
    raise exception 'street spelling: St Laurent Blvd -> %', r.street;
  end if;
  r := public.normalize_street_spelling('Seestrasse', 'CH');
  if r.street is not null then
    raise exception 'street spelling: Seestrasse should stay, got %', r.street;
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.venues'::regclass
      and tgname = 'trg_venues_zz_street_spelling'
      and not tgisinternal
  ) then
    raise exception 'trg_venues_zz_street_spelling is not attached to venues';
  end if;
end
$verify$;
