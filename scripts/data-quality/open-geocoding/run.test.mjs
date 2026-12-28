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
  assert.equal(held.outcome,'license_not_accepted')
  assert.deepEqual(held.patch,{timezone:'America/New_York'})
  assert.deepEqual(decide({...row,safety_gated:true},[point]),{outcome:'blocked_by_policy'})
})
test('swisstopo and the National Address Database are accepted by name and country, others stay held',()=>{
  const from=(dataset,extra={})=>({...point,sources:[{dataset,license:'LicenseRef-Proprietary'}],...extra})
  for(const dataset of ['National Address Database','NAD'])assert.equal(decide(row,[from(dataset)]).outcome,'matched')
  assert.deepEqual(decide(row,[from('us/ny/city_of_new_york')]).held_sources,['us/ny/city_of_new_york (LicenseRef-Proprietary)'])
  assert.equal(decide(row,[from('ch/countrywide')]).outcome,'license_not_accepted')
  assert.equal(decide(row,[{...point,sources:[...from('NAD').sources,{dataset:'other',license:null}]}]).outcome,'license_not_accepted')
  const swiss={...row,address:'Hauptstrasse 5',country_code:'CH',postal_code:'8000',city_latitude:47.37,city_longitude:8.54}
  const swissPoint=from('ch/countrywide',{country:'CH',street:'Hauptstrasse',number:'5',postcode:'8000',latitude:47.371,longitude:8.541})
  assert.equal(decide(swiss,[swissPoint]).patch.latitude,47.371)
})
test('The same address from an accepted and a held source uses the accepted one',()=>{
  const held={...point,id:'a-first',sources:[{dataset:'us/ny/city_of_new_york',license:'LicenseRef-Proprietary'}]}
  assert.equal(decide(row,[held,point]).point.id,'source')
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
