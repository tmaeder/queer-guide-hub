-- "49 030 23638818" (no plus, trunk 0 kept) was stored as +49 49030 23638818.
--
-- canonicalize_phone read it as a national number: German area codes can start
-- with 49 (04902 Jemgum), so the digits pass the national pattern. Two different
-- phone numbers veto a venue match, which kept copies such as the two entries
-- for Cafe Kalwil apart.
--
-- A separator after "49" is necessary but not sufficient. The genuine
-- area codes 4902 (Jemgum-Ditzum) and 4903 (Wymeer) can be written with
-- separators inside the area code. A subscriber number cannot start with
-- 0. Without an explicit "(0)", preserve the old reading if the candidate
-- also has the 4902/4903 prefix followed by a nonzero subscriber digit.
-- https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Nummerierung/ONRufnr/_DL/ONK_num.pdf
-- https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Nummerierung/DramaNumbers/artikel.html
-- Contiguous ambiguous digits and stored numbers are not changed.

set local lock_timeout = '15s';

do $patch$
declare
  v_fn  constant regprocedure := 'public.canonicalize_phone(text,text)'::regprocedure;
  v_old constant text := $a$  s := replace(s, '(0)', '');$a$;
  v_new constant text := $b$  if (v_cc = 'DE' or s ~ '^(\+|00)')
     and s ~ '^((\+|00)\s*49[\s./-]+)?49[\s./-]+(\(0\)|0)[\s./-]*[1-9]' then
    nsn := regexp_replace(
      regexp_replace(s, '^((\+|00)\s*49[\s./-]+)?49[\s./-]+(\(0\)|0)', ''), '\D', '', 'g');
    -- The new path must not create an overlong E.164 result. Preserve the
    -- legacy interpretation of ambiguous split 4902/4903 numbers unless
    -- the raw input explicitly denotes a trunk prefix with "(0)".
    if length(nsn) <= 13
       and (nsn !~ '^[23][1-9]'
            or s ~ '^((\+|00)\s*49[\s./-]+)?49[\s./-]+\(0\)')
       and exists (select 1 from public.phone_country_rules p
                where p.country_code = 'DE' and nsn ~ ('^(?:' || p.nsn_pattern || ')$')) then
      return jsonb_build_object('verdict', 'ok', 'e164', '+49' || nsn,
                                'country', 'DE', 'reason', 'repeated_calling_code');
    end if;
  end if;
  s := replace(s, '(0)', '');$b$;
  -- functiondef-assert-ok: v_def (raw) is only rewritten by replace() and executed; every check runs on comment-stripped v_code.
  v_def text := pg_get_functiondef(v_fn);
  v_code text := regexp_replace(v_def, '--[^\n]*', '', 'g');
begin
  if position('repeated_calling_code' in v_code) > 0 then return; end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'canonicalize_phone: expected exactly one trunk prefix line';
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;

do $verify$
declare
  r record;
  v_got text;
begin
  for r in select * from (values
    ('49 030 23638818', '+493023638818'),
    ('+49 49 030 23638818', '+493023638818'),
    ('+49 030 23638818', '+493023638818'),
    ('030 23638818', '+493023638818'),
    ('04902 912345', '+494902912345'),
    ('+49 49 02 912345', '+494902912345'),
    ('+49 49 03 912345', '+494903912345'),
    ('+49 49 032 12345678', '+494903212345678'),
    ('49 030 1234567890123', null::text),
    ('+494902123456789', '+494902123456789')
  ) x(raw, want) loop
    v_got := public.canonicalize_phone(r.raw, 'DE')->>'e164';
    if v_got is distinct from r.want then
      raise exception 'phone %: got %, expected %', r.raw, v_got, r.want;
    end if;
  end loop;
end
$verify$;
