import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normalize,parseAddress,selectAddressPoint,streetKeys} from './match.mjs'
const row={name:'Example',address:'123 Main St, Example City',postal_code:'12345',country_code:'US',city_aliases:['Example City'],city_latitude:40,city_longitude:-75,latitude:null,longitude:null}
const point={id:'source-1',country:'US',street:'Main Street',number:'123',postcode:'12345',locality:'Example City',latitude:40.001,longitude:-75.001}
test('Unicode street names stay distinct and nonempty',()=>{
 assert.equal(normalize('Straße'),'strasse')
 assert.notEqual(normalize('Москва'),normalize('東京'))
 assert.ok(streetKeys('Rue de l’Église','FR').includes('ruedeleglise'))
})
test('Structured and international street formats parse without selecting city/postcode lines',()=>{
 assert.deepEqual(parseAddress({...row,street:'Main St',house_number:'123'}).number_key,'123')
 assert.equal(parseAddress({...row,address:'Hauptstrasse 12, 8000 Zürich',country_code:'CH',postal_code:'8000',city_aliases:['Zürich']}).number_key,'12')
 assert.equal(parseAddress({...row,address:'Route 66',postal_code:null}),null)
 assert.equal(parseAddress({...row,address:'12345 Example City'}),null)
})
test('Exact normalized street, house number, postcode and country select an actual source point',()=>{
 const result=selectAddressPoint(row,[point])
 assert.equal(result.outcome,'matched')
 assert.equal(result.patch.latitude,point.latitude)
 assert.equal(result.point.id,point.id)
})
test('Wrong house, postal code, country and distant city never auto-match',()=>{
 for(const bad of [{number:'1123'},{postcode:'54321'},{country:'CA'},{latitude:45}]){
  assert.equal(selectAddressPoint(row,[{...point,...bad}]).outcome,'no_verified_match')
 }
})
test('Unnumbered addresses and contradictory street segments stay in review',()=>{
 assert.equal(selectAddressPoint({...row,address:'Main Street'},[point]).outcome,'insufficient_address')
 assert.equal(parseAddress({...row,address:'123 Main St, Second Street 456'}),null)
})
test('Separated same-address points are ambiguous; nearby duplicates use a real point',()=>{
 assert.equal(selectAddressPoint(row,[point,{...point,id:'source-2',latitude:40.01}]).outcome,'ambiguous_address')
 const result=selectAddressPoint(row,[point,{...point,id:'source-2',latitude:40.00101}])
 assert.equal(result.point.id,'source-1')
})
test('Existing coordinates are never overwritten or combined with an incompatible partial point',()=>{
 assert.equal(selectAddressPoint({...row,latitude:41},[point]).outcome,'partial_coordinate_conflict')
 assert.equal(selectAddressPoint({...row,latitude:41,longitude:-75},[point]).outcome,'existing_coordinate_conflict')
 assert.deepEqual(selectAddressPoint({...row,latitude:point.latitude,longitude:point.longitude},[point]).patch,{})
})
test('No-postcode matches require a trusted nearby city and matching locality',()=>{
 assert.equal(selectAddressPoint({...row,postal_code:null},[point]).outcome,'matched')
 assert.equal(selectAddressPoint({...row,postal_code:null,city_latitude:null},[point]).outcome,'no_verified_match')
 assert.equal(selectAddressPoint({...row,postal_code:null},[{...point,locality:'Other City'}]).outcome,'no_verified_match')
})
test('Safety gates and archived/duplicate records are blocked before matching',()=>{
 for(const change of [{safety_gated:true},{gated_location_private:true},{high_risk:true},{review_status:'archived'},{duplicate_of_id:'other'}]){
  assert.equal(selectAddressPoint({...row,...change},[point]).outcome,'blocked_by_policy')
 }
})
test('A city midpoint is a stand-in: the verified address point replaces it (Freedom Fest, Miami)',()=>{
 const event={name:'Freedom Fest 2027',address:'1444 SW 8th Street, Miami, FL 33135, USA',postal_code:null,country_code:'US',
  city_aliases:['Miami'],city_latitude:25.7617,city_longitude:-80.1918,latitude:25.7617,longitude:-80.1918}
 const house={id:'house',country:'US',street:'SW 8TH ST',number:'1444',postcode:'33135',locality:'Miami',latitude:25.7655,longitude:-80.2181}
 assert.equal(selectAddressPoint(event,[house]).outcome,'existing_coordinate_conflict')
 assert.deepEqual(selectAddressPoint({...event,city_centroid:true},[house]).patch,{latitude:25.7655,longitude:-80.2181,postal_code:'33135'})
})
