-- tag_prose_standard_signals(): same counts, without the slow regexes.
--
-- The glossary standard sentinel in check-pipeline-health.mjs calls this over
-- PostgREST (8 s limit) and has been timing out. Measured on prod 2026-12-12,
-- the function needed more than 55 s, almost all of it in four checks:
--
--   check                         old       new
--   unresolved_disambiguation   12.0 s    0.5 s   anchored ^[^.!?]{0,60} prefix
--   surname_stub (2nd arm)      16.8 s    0.5 s   anchored ^[^.!?]{0,80} prefix
--   refers_to_lead              15.2 s    1.0 s   anchored ^[^.!?]{0,60} prefix
--   commonwealth_in_own_voice   17.2 s   ~2.4 s   37-way case-insensitive
--                                                 alternation with lookaheads
--
-- (The instance was CPU-starved while measuring, so every number is inflated
-- by the same factor; the ratios are what matter.) Whole function: >55 s ->
-- 5.0-7.1 s on the same load.
--
-- The rewrites are exact, not approximations:
--
--  * '^[^.!?]{0,N}X' matches iff X has a match starting at position 1..N+1
--    with no sentence terminator before it. regexp_instr() returns the
--    leftmost start, and if any qualifying match exists the leftmost one
--    qualifies too, so the test is: p between 1 and N+1 and the text before p
--    holds no [.!?]. X itself contains no terminator.
--  * regexp_instr() only runs on rows whose lowercased text contains a
--    literal every match must contain ('refer to', 'is a surname', 'refer' or
--    'is a'); the others cannot match.
--  * The spelling list becomes LIKE patterns on lower(d), with
--    organis[aei] spelled out as three patterns. The two lookaheads keep their
--    regex, run only on rows containing 'programme' or 'haemo'.
--
-- Checked on the live corpus before writing this file: every count is equal
-- (refers_to_lead 14 = 14, commonwealth_in_own_voice 679 = 679, and the
-- matching row sets are identical in both directions; disambiguation and
-- surname are 0 = 0). tagProseStandardSignalsFastRegex.test.ts runs the old and
-- the new function in PGlite over edge-case fixtures that make every arm
-- match and not match.
--
-- The function also gets SET statement_timeout = '30s' (PostgREST hoists it),
-- so a slow moment on the instance makes the probe slower instead of failing
-- it. It is granted to service_role only.
--
-- functiondef-assert-ok: the patch block reads the LIVE body (unstripped) and
-- re-executes it, so its comments survive; the verify block strips comments
-- before it searches the source.
--
-- Undo: restore the function from 99991789858199 and
-- alter function public.tag_prose_standard_signals() reset statement_timeout.

do $patch$
declare
  v_def text;
  procedure_note text := 'tag_prose_standard_signals';

  a_cte_old text := E'    select description as d\n    from unified_tags\n';
  a_cte_new text := E'    select description as d, lower(description) as l\n    from unified_tags\n';

  a_wrap_old text := E'  )\n  select jsonb_build_object(\n    ''probe_ok'', true,';
  a_wrap_new text :=
       E'  ), a as (\n'
    || E'    -- Leftmost match position of each lead pattern, computed only where the\n'
    || E'    -- lowercased text holds a literal every match must contain\n'
    || E'    -- (99991797071407). 0 = no match.\n'
    || E'    select d, l,\n'
    || $s$      case when strpos(l, 'refer to') > 0$s$ || E'\n'
    || $s$        then regexp_instr(d, '(may|could) refer to\s*:', 1, 1, 0, 'i') else 0 end as p_disamb,$s$ || E'\n'
    || $s$      case when strpos(l, 'is a surname') > 0$s$ || E'\n'
    || $s$        then regexp_instr(d, '\mis a surname\M', 1, 1, 0, 'i') else 0 end as p_surname,$s$ || E'\n'
    || $s$      case when strpos(l, 'refer') > 0 or strpos(l, 'is a') > 0$s$ || E'\n'
    || $s$        then regexp_instr(d, '\m(refers? to|is a term|is a slang term|is an? (umbrella|informal|colloquial) term)\M', 1, 1, 0, 'i') else 0 end as p_refers$s$ || E'\n'
    || E'    from a0\n'
    || E'  )\n  select jsonb_build_object(\n    ''probe_ok'', true,';

  a_with_old text := E'  with a as (\n    select description as d';
  a_with_new text := E'  with a0 as (\n    select description as d';

  a_dis_old text := $s$      where d ~* '^[^.!?]{0,60}(may|could) refer to\s*:'),$s$;
  a_dis_new text := $s$      where p_disamb between 1 and 61 and left(d, p_disamb - 1) !~ '[.!?]'),$s$;

  a_sur_old text := $s$         or d ~* '^[^.!?]{0,80}\mis a surname\M'),$s$;
  a_sur_new text := $s$         or (p_surname between 1 and 81 and left(d, p_surname - 1) !~ '[.!?]')),$s$;

  a_ref_old text := $s$      where d ~* '^[^.!?]{0,60}\m(refers? to|is a term|is a slang term|is an? (umbrella|informal|colloquial) term)\M'),$s$;
  a_ref_new text := $s$      where p_refers between 1 and 61 and left(d, p_refers - 1) !~ '[.!?]'),$s$;

  a_cw_old text := $s$        and d ~* '(colour|behaviour|centre|programme(?!d)|litre|metre|fibre|defence|offence|licence|practise|organis[aei]|recognis|catalogu|paediatr|oestro|anaemi|diarrhoea|gonorrhoea|haemo(?!philus)|foetal|oedema|aluminium|sulphur|ageing|jewellery|honour|favour|flavour|neighbour|odour|rumour|savour|vapour|armour|tumour|vigour)'),$s$;
  a_cw_new text :=
       $s$        and (l like any (array['%colour%', '%behaviour%', '%centre%', '%litre%',$s$ || E'\n'
    || $s$               '%metre%', '%fibre%', '%defence%', '%offence%', '%licence%', '%practise%',$s$ || E'\n'
    || $s$               '%organisa%', '%organise%', '%organisi%', '%recognis%', '%catalogu%',$s$ || E'\n'
    || $s$               '%paediatr%', '%oestro%', '%anaemi%', '%diarrhoea%', '%gonorrhoea%',$s$ || E'\n'
    || $s$               '%foetal%', '%oedema%', '%aluminium%', '%sulphur%', '%ageing%', '%jewellery%',$s$ || E'\n'
    || $s$               '%honour%', '%favour%', '%flavour%', '%neighbour%', '%odour%', '%rumour%',$s$ || E'\n'
    || $s$               '%savour%', '%vapour%', '%armour%', '%tumour%', '%vigour%'])$s$ || E'\n'
    || $s$          or (l like '%programme%' and l ~ 'programme(?!d)')$s$ || E'\n'
    || $s$          or (l like '%haemo%' and l ~ 'haemo(?!philus)'))),$s$;

  pairs text[][];
  i int;
begin
  select pg_get_functiondef('public.tag_prose_standard_signals()'::regprocedure) into v_def;

  if position('regexp_instr(' in v_def) > 0 then
    raise notice '% already uses regexp_instr; left alone', procedure_note;
  else
    -- Order matters: the CTE rename runs before the wrap, whose new text
    -- contains 'from a0' and a fresh 'a as ('.
    pairs := array[
      array[a_with_old, a_with_new],
      array[a_cte_old, a_cte_new],
      array[a_wrap_old, a_wrap_new],
      array[a_dis_old, a_dis_new],
      array[a_sur_old, a_sur_new],
      array[a_ref_old, a_ref_new],
      array[a_cw_old, a_cw_new]];
    for i in 1 .. array_length(pairs, 1) loop
      if (length(v_def) - length(replace(v_def, pairs[i][1], ''))) / length(pairs[i][1]) <> 1 then
        raise exception '%: anchor % does not occur exactly once: %', procedure_note, i, pairs[i][1];
      end if;
      v_def := replace(v_def, pairs[i][1], pairs[i][2]);
    end loop;
    execute v_def;
  end if;
end
$patch$;

alter function public.tag_prose_standard_signals() set statement_timeout = '30s';

notify pgrst, 'reload schema';

do $verify$
declare
  v_src  text;
  v_key  text;
  v_conf text[];
begin
  select regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), p.proconfig
    into v_src, v_conf
    from pg_proc p
   where p.oid = 'public.tag_prose_standard_signals()'::regprocedure;

  if position('{0,60}' in v_src) > 0 or position('{0,80}' in v_src) > 0 then
    raise exception 'tag_prose_standard_signals still uses an anchored counted prefix';
  end if;
  if (length(v_src) - length(replace(v_src, 'regexp_instr(', ''))) / length('regexp_instr(') <> 3 then
    raise exception 'tag_prose_standard_signals: expected exactly 3 regexp_instr calls';
  end if;
  if position('like any (array[' in v_src) = 0
     or position($s$l ~ 'programme(?!d)'$s$ in v_src) = 0
     or position($s$l ~ 'haemo(?!philus)'$s$ in v_src) = 0 then
    raise exception 'tag_prose_standard_signals: spelling check not rewritten';
  end if;
  foreach v_key in array array['truncated_description', 'stamp_as_definition',
      'unresolved_disambiguation', 'surname_stub', 'refers_to_lead',
      'commonwealth_in_own_voice', 'whitespace_dirty', 'rows_scanned', 'probe_ok'] loop
    if position('''' || v_key || '''' in v_src) = 0 then
      raise exception 'tag_prose_standard_signals lost key %', v_key;
    end if;
  end loop;
  if not ('statement_timeout=30s' = any(v_conf)) or not ('search_path=public' = any(v_conf)) then
    raise exception 'tag_prose_standard_signals proconfig is %', v_conf;
  end if;
end
$verify$;
