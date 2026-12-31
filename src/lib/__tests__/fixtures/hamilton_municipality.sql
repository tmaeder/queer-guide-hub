begin;
do $test$
begin
 if public.resolve_region_code('BM','Hamilton') is not null
 or public.resolve_region_code('BM','Hamilton Parish') is distinct from 'BM-HA'
 or public.resolve_region_code('BM','02') is distinct from 'BM-HA'
 or public.resolve_region_code('BM','03') is distinct from 'BM-HC'
 or public.resolve_region_code('BM','City of Hamilton') is distinct from 'BM-HC'
 or public.resolve_region_code('BM','Hamilton City') is distinct from 'BM-HC'
 or api_private.verified_city_boundary('City of Hamilton','1c40e5705b7332c2b73163a5e6efbb78') is not true
 or api_private.verified_city_boundary('City of Hamilton','5f5459cb22b66cd3778f2eec56966037')
 or api_private.verified_city_boundary('Hamilton Parish','1c40e5705b7332c2b73163a5e6efbb78')
 then raise exception 'Bermuda subdivision or boundary resolution regression';end if;
end $test$;
rollback;
