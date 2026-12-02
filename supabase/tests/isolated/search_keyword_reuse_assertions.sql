do $$begin
 if exists(select 1 from hybrid_cases c where c.result is distinct from
   api_private.search_hybrid(c.query,c.vector,null,c.filters,p_lat=>c.lat,p_lng=>c.lng,p_radius_km=>c.radius,p_limit=>c.n,p_offset=>c.offset_)) then
   raise exception 'Hybrid results changed';
 end if;
 if exists(select * from hybrid_metadata except select proconfig,prosecdef,proacl,proowner,provolatile
   from pg_proc where oid='api_private.search_hybrid(text,extensions.vector,text[],jsonb,double precision,double precision,double precision,timestamptz,integer,integer,timestamptz,timestamptz,numeric,numeric,text)'::regprocedure) then
   raise exception 'Hybrid security or planner settings changed';
 end if;
end$$;
