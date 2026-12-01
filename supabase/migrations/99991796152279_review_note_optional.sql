-- Admin decisions no longer need a typed note: the admin asked not to supply evidence by hand.
-- An empty note is recorded as 'Reviewed by an admin', so the audit trail still says who decided.
-- Patched in place (anchor replace) rather than restating the function body.
set local lock_timeout='5s';

do $patch$ declare s text;
 a text := $a$if nullif(btrim(p_notes),'') is null then raise exception 'An evidence note is required'; end if;$a$;
 b text := $a$p_notes := coalesce(nullif(btrim(p_notes),''), 'Reviewed by an admin');$a$;
begin
 s := pg_get_functiondef('api_private.decide_admin_review_case(uuid,text,text,text,boolean,jsonb)'::regprocedure);
 if position(a in s) = 0 then
   if position(b in s) > 0 then return; end if;  -- already applied
   raise exception 'review note anchor changed';
 end if;
 execute replace(s, a, b);
end $patch$;

do $verify$ begin
  if position('An evidence note is required' in
       pg_get_functiondef('api_private.decide_admin_review_case(uuid,text,text,text,boolean,jsonb)'::regprocedure)) > 0 then
    raise exception 'note is still required';
  end if;
end $verify$;
