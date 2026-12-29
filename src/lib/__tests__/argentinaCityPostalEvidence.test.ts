import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798536541_argentina_city_postal_evidence.sql',
  'utf8',
);
const backfill = readFileSync('supabase/functions/city-factual-backfill/index.ts', 'utf8');
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
it('patches the actual postal resolution arm only, country-scoped, no historical record changes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table countries(id uuid primary key,code text);create table cities(id uuid primary key,country_id uuid,name text,postal_codes text[],duplicate_of_id uuid);
 insert into countries values('${id(1)}','AR'),('${id(2)}','US');
 insert into cities values('${id(3)}','${id(1)}','Buenos Aires',array['29445','C1000-14xx','1089','C1000','C1000ABC'],null),('${id(4)}','${id(1)}','Rosario',array['S2000'],null),('${id(5)}','${id(2)}','US city',array['29445'],null);
 create function public.city_resolve_or_create(p_name text,p_country_id uuid,p_country_code text,p_region_hint text,p_lat numeric,p_lng numeric,p_wikidata_qid text,p_source_slug text,p_source_entity_id text,p_allow_create bool,p_actor text,p_requester text,p_requester_ref uuid,p_postal_code text) returns table(city_id uuid,action text,match_type text,confidence numeric,reason text,candidates jsonb) language plpgsql as $f$
 declare v_country_id uuid:=p_country_id;v_country_cc text;v_postal text;v_postal_n int;v_postal_hit uuid;v_hit uuid;v_mt text;v_conf numeric;
 begin select code into v_country_cc from countries where id=v_country_id;select c.id into v_hit from cities c where c.name=p_name and c.country_id=v_country_id;
  v_postal := nullif(btrim(p_postal_code), '');
  IF v_postal IS NOT NULL THEN
    SELECT count(DISTINCT coalesce(c.duplicate_of_id, c.id)),
           (array_agg(DISTINCT coalesce(c.duplicate_of_id, c.id)))[1]
      INTO v_postal_n, v_postal_hit
      FROM public.cities c
     WHERE c.country_id = v_country_id
       AND c.postal_codes @> ARRAY[v_postal];
    IF v_hit IS NOT NULL AND v_postal_n = 1 AND v_postal_hit IS DISTINCT FROM v_hit THEN
      RETURN QUERY SELECT NULL::uuid, 'refused', 'postal_conflict', 0::numeric,'name_and_postal_disagree',null::jsonb;RETURN;
    END IF;
    IF v_hit IS NULL AND v_postal_n = 1 THEN
      v_hit := v_postal_hit; v_mt := 'postal_code'; v_conf := 0.95;
    END IF;
  END IF;
 return query select v_hit,case when v_hit is null then 'refused' else 'matched' end,v_mt,v_conf,null::text,null::jsonb;end $f$;`);
    const get = (name: string, country: string, postal: string) =>
      db.query<{
        city_id: string | null;
        action: string;
        match_type: string | null;
        reason: string | null;
      }>(
        `select * from public.city_resolve_or_create($1,$2,null,null,null,null,null,null,null,false,null,null,null,$3)`,
        [name, country, postal],
      );
    expect((await get('missing', id(1), '29445')).rows[0].city_id).toBe(id(3));
    await db.exec(migration);
    await db.exec(migration);
    for (const postal of ['29445', 'C1000-14xx', 'C1000AB', 'I1234', 'O1234ABC', 'C1000 C1001'])
      expect((await get('missing', id(1), postal)).rows[0].city_id).toBeNull();
    expect((await get('Rosario', id(1), '29445')).rows[0]).toMatchObject({
      city_id: id(4),
      action: 'matched',
      reason: null,
    });
    for (const postal of ['1089', 'C1000', 'C1000ABC'])
      expect((await get('missing', id(1), postal)).rows[0]).toMatchObject({
        city_id: id(3),
        match_type: 'postal_code',
      });
    expect((await get('missing', id(1), '1000')).rows[0].city_id).toBeNull(); // no prefix truncation/invention
    expect((await get('Rosario', id(1), '1089')).rows[0]).toMatchObject({
      city_id: null,
      reason: 'name_and_postal_disagree',
    });
    expect((await get('missing', id(2), '29445')).rows[0]).toMatchObject({
      city_id: id(5),
      match_type: 'postal_code',
    });
    expect((await db.query(`select postal_codes from cities where id='${id(3)}'`)).rows[0]).toEqual(
      { postal_codes: ['29445', 'C1000-14xx', '1089', 'C1000', 'C1000ABC'] },
    );
  } finally {
    await db.close();
  }
}, 30000);
it('backfill applies the country-aware filter before candidate or saved value, never clears an existing value solely because a malformed source was refused', () => {
  const start = backfill.indexOf(
    'const postalEvidence = cityPostalEvidence(c.countries?.code, facts.postal_codes)',
  );
  const end = backfill.indexOf('if (facts.area_codes', start);
  const block = backfill.slice(start, end);
  expect(start).toBeGreaterThan(0);
  expect(block).toContain(
    "addCandidate(prov, 'postal_codes', 'wikidata', postalEvidence.accepted)",
  );
  expect(block).toContain('update.postal_codes = postalEvidence.accepted');
  expect(block).toContain(
    "if (!postalEvidence.rejected.length) clearIfStale('postal_codes', c.postal_codes, undefined)",
  );
  expect(block).not.toContain('update.postal_codes = facts.postal_codes');
  expect(backfill).toContain('invalid_postal_values_rejected: invalidPostalValues');
});

