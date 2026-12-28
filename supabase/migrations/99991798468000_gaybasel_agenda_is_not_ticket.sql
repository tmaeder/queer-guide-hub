-- GayBasel event detail pages are evidence of the event, not of purchase.
-- Their URL remains in website/urls and the exact source receipt. Only an
-- explicitly supplied non-directory ticket field may enter normal commit;
-- do not synthesize it from the receipt or mutate existing records.
do $migration$
declare
 d text := pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure);
 a text := $anchor$v_ticket_url  := nullif(btrim(coalesce(v_norm->>'ticket_url', v_norm->'urls'->>0)), '');$anchor$;
 b text := $replacement$IF v_stage.source_name = 'gaybasel' THEN
    v_ticket_url := nullif(btrim(v_norm->>'ticket_url'), '');
    IF public.url_host(v_ticket_url) = 'gaybasel.org' THEN
      v_ticket_url := NULL;
    END IF;
  ELSE
    v_ticket_url  := nullif(btrim(coalesce(v_norm->>'ticket_url', v_norm->'urls'->>0)), '');
  END IF;$replacement$;
begin
 if d is null then raise exception 'event commit function missing'; end if;
 if position(b in d)>0 then return; end if;
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then
   raise exception 'GayBasel ticket guard: event commit anchor changed';
 end if;
 execute replace(d,a,b);
end;
$migration$;
