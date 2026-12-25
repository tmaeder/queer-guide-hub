import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decide} from './run.mjs'
import {applySQL,selectionSQL,literal} from './database.mjs'
const row={entity_table:'venues',id:'00000000-0000-0000-0000-000000000001',fingerprint:'a'.repeat(32),
  job_fingerprint:'b'.repeat(32),evidence_fingerprint:'c'.repeat(32),address:'123 Main St',country_code:'US',
  city_aliases:['Example City'],city_latitude:40,city_longitude:-75,city_timezone:'America/New_York',postal_code:'12345'}
const point={id:'source',country:'US',street:'Main Street',number:'123',postcode:'12345',locality:'Example City',
  latitude:40.001,longitude:-75.001,sources:[{dataset:'example',license:'CC-BY-4.0'}]}
test('Only verified licensed points add coordinates; timezone can use existing canonical city',()=>{
  assert.equal(decide(row,[point]).patch.latitude,point.latitude)
  const held=decide(row,[{...point,sources:[{dataset:'unknown',license:null}]}])
  assert.equal(held.outcome,'license_review_required')
  assert.deepEqual(held.patch,{timezone:'America/New_York'})
  assert.deepEqual(decide({...row,safety_gated:true},[point]),{outcome:'blocked_by_policy'})
})
test('SQL rejects unsupported tables and arbitrary write fields',()=>{
  assert.throws(()=>selectionSQL('users','2026-12-16.0'))
  assert.throws(()=>selectionSQL('venues','2026-12-16.0','bad'))
  assert.throws(()=>applySQL(row,{patch:{address:'bad'}},'2026-12-16.0'))
})
test('Audit source quoting cannot break out of SQL or procedural block',()=>{
  const result={patch:{latitude:40},point:{id:"a'; select 1; -- $qg_open_geocoding$",sources:[]},outcome:'matched'}
  const sql=applySQL(row,result,'2026-12-16.0')
  assert.equal(literal("a'b"),"'a''b'")
  assert.match(sql,/do \$qg_x_open_geocoding\$/)
  assert.match(sql,/for update/)
  assert.match(sql,/evidence_fingerprint|jsonb_build_array/)
  assert.match(sql,/Location policy changed approved point/)
})
