do $patch$ declare definition text;begin
 select pg_get_functiondef('api_private.guard_content_insert()'::regprocedure) into definition;
 definition:=replace(definition,' perform api_private.lock_content_identity(kind,d);',E' if pg_trigger_depth()>1 and current_setting(''app.content_identity_write_context'',true)=''merge_gap'' then return NEW;end if;\n perform api_private.lock_content_identity(kind,d);');
 execute definition;
 select pg_get_functiondef('api_private.resolve_content_identity(text,jsonb)'::regprocedure) into definition;
 definition:=replace(definition,' if cardinality(matches)=1 then return matches[1]; end if;',E' if cardinality(matches)>1 then raise unique_violation using message=''Multiple identity candidates require review'',detail=''candidate_ids=''||matches::text,hint=''Review existing candidates before creating another record.'';end if;\n if cardinality(matches)=1 then return matches[1]; end if;');
 execute definition;
 select pg_get_functiondef('public.merge_gap_write(text,uuid,jsonb)'::regprocedure) into definition;
 definition:=replace(definition,'DECLARE assignments text; kind text; written int;',E'DECLARE assignments text; kind text; written int; previous_identity_context text:=coalesce(current_setting(''app.content_identity_write_context'',true),'''');');
 definition:=replace(definition,'  EXECUTE format(''UPDATE public.%I AS t SET %s',E'  BEGIN\n  perform set_config(''app.content_identity_write_context'',''merge_gap'',true);\n  EXECUTE format(''UPDATE public.%I AS t SET %s');
 definition:=replace(definition,'  GET DIAGNOSTICS written=ROW_COUNT;',E'  GET DIAGNOSTICS written=ROW_COUNT;\n  perform set_config(''app.content_identity_write_context'',previous_identity_context,true);\n  EXCEPTION WHEN OTHERS THEN\n   perform set_config(''app.content_identity_write_context'',previous_identity_context,true);RAISE;\n  END;');
 execute definition;
end $patch$;
