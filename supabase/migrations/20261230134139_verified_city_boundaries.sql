-- The existing boundary fingerprint includes city ID, country, region, coordinates
-- and both polygon results. Only suppress the exact reviewed comparison.
-- Eurostat GISCO LAU 2024, IBGE municipal meshes, geoBoundaries gbOpen ADM1
-- and the named settlement records. Reviewed 2026-12-30.
create function api_private.verified_city_boundary(city_label text, evidence text)
returns boolean language sql immutable strict parallel safe security invoker set search_path='' as $verified$
 select exists (
  select from (values
   ('Doboj', 'c4a074bb708b702d2961cc98f5c747af', 'BIH ADM1 Republika Srpska'),
   ('Baarle-Hertog', '48a662b1f7fe33905b93ef2fe360b118', 'GISCO BE_13002'),
   ('Yacuiba', '071c49cbdc36045f920ca9dfab43fb79', 'BOL ADM1 Tarija / GeoNames 3901178'),
   ('Chiador', '8f864657eca3e4af13f75406cf222b8c', 'IBGE 3116209'),
   ('Itambé', '65aef75d1fcd53bd98e20f5bb4787c70', 'IBGE 2607653'),
   ('Santa Clara d''Oeste', '7b20a7cd9ce8d9d7f4802151ec45bf0a', 'IBGE 3546108'),
   ('Botola', '235097709e8052d042c0426099979d86', 'COD ADM1 Nord-Ubangi'),
   ('Yamoussoukro', '8aec26bcb890476e1fab36ede9efe989', 'CIV ADM1 District Autonome De Yamoussoukro'),
   ('Buenos Aires', '36f01a76da868ff67532857fc9b0317b', 'COL ADM1 Cauca'),
   ('Paratebueno', '8ea325b49cc845f26a191432d8c58e5a', 'COL ADM1 Cundinamarca'),
   ('Desamparados', '81a63d3b8b0c2e4189f16420001abde9', 'CRI ADM1 Alajuela'),
   ('Río Azul', 'f1525ad87c96789fbba1fb624e1b976c', 'CRI ADM1 Cartago'),
   ('Caibarién', 'b78cd009c60951210d51c85442b514e0', 'CUB ADM1 Villa Clara'),
   ('O Pazo', '6a0fe5fa39dbd04a2f4d2fe220cda9d5', 'GISCO ES_36001'),
   ('Cap-d''Ail', '996bf0b148e49dc643955a72275cf1db', 'GISCO FR_06032'),
   ('Tombo', '23b2a9bd223f1567142b09ab9e283820', 'GHA ADM1 North East Region'),
   ('Conakry', '46c2639ca875e0caa83ffaf90bc67ff6', 'GIN ADM1 Conakry'),
   ('Mixco', '7c69ea73aef0b156f933dd04ab2c2c44', 'GTM ADM1 Guatemala'),
   ('Hveragerðisbær', 'ffa7fe6ba71be29b2846d3f7cefdd15b', 'GISCO IS_8716'),
   ('Kópavogsbær', '8f050d3a9cda9d233e14b531f53be2f4', 'GISCO IS_1000'),
   ('Gatongora ward', 'd3458f15e19a60823407217cebc5aa4f', 'KEN ADM1 Kiambu'),
   ('Malé', '11bf9a1c7b703dcd73018c3bbfc7f18e', 'MDV ADM1 Male'),
   ('Ciudad de México, D. F.', '3cdaade165c93c4b988a085ef5f6a6bf', 'MEX ADM1 Distrito Federal'),
   ('Cuajimalpa', '7cc36e5296fc7137623360f25d2bba48', 'MEX ADM1 Distrito Federal'),
   ('Cuautepec', 'b35bfd628857e3f66fbf430888b32b05', 'MEX ADM1 Distrito Federal'),
   ('El Rosario, Azcapotzalco', 'c04a7dc1620f3b4a2d7a1f835af6893a', 'MEX ADM1 Distrito Federal'),
   ('Progreso Nacional', '2fc8be31e6678579957edcddedbd2ce3', 'MEX ADM1 Distrito Federal'),
   ('Santa Fe', '097b84a16dabff9c4de9d3936c6ee7ef', 'MEX ADM1 Distrito Federal'),
   ('Los Ángeles', 'a0fc9b33744e87bfae4b34deb8d5852a', 'MEX ADM1 Queretaro'),
   ('San Rafael del Sur', '0f2ed6ad361222c3833e2c8efa925cad', 'NIC ADM1 Managua'),
   ('Carmen de La Legua-Reynoso', '7afa1e81582882a195e04e83cb43513b', 'PER ADM1 Callao'),
   ('Quezon City', '3b00f150754bc3a82441090797d55367', 'GeoNames 1692192 NCR / Quezon City'),
   ('Goma', '4ca33071db53c090e84905e22d12451f', 'COD ADM1 North Kivu / GeoNames 216281'),
   ('Huldange', '0215d88c34469dfeddd73a310288b674', 'GISCO LU_0504'),
   ('Nicosia', '70fae8db4ffdeb9b471a499dd50e44ae', 'GISCO CY_1000'),
   ('Pas de la Casa', '9e097c8aab6623ae50b0cd35f2131157', 'GeoNames 3039604 / Visit Andorra'),
   ('Pyla', 'd666715df2a8450634a6d1dab8cd7841', 'GISCO CY_4104'),
   ('Rizokarpaso', '9d451e01bf73a3cd3debd3ee40b9cefe', 'GISCO CY_3356')
  ) as reviewed(label,proof,authority)
  where reviewed.label=city_label and reviewed.proof=evidence
 )
$verified$;
revoke all on function api_private.verified_city_boundary(text,text) from public,anon,authenticated;

do $patch$
declare
 src text:=pg_get_functiondef('api_private.city_link_conflicts()'::regprocedure);
 marker text:='-- Only registered municipal evidence for the unchanged point can overrule a coarse country polygon.';
 fingerprint text:=$fp$md5(concat_ws('|',c.id,k.code,c.region_code,c.latitude,c.longitude,p.region_code,p.polygon_country))$fp$;
begin
 if array_length(string_to_array(src,marker),1)<>2 or array_length(string_to_array(src,fingerprint),1)<>2 then
  raise exception 'Boundary evidence contract changed';
 end if;
 execute replace(src,marker,'and api_private.verified_city_boundary(c.name,'||fingerprint||') is not true'||chr(10)||marker);
end $patch$;
