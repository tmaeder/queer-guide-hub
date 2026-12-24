import {test} from 'node:test'
import assert from 'node:assert/strict'
import {addressBounds} from './catalogue.mjs'
const row={address:'123 Main Street',country_code:'US',postal_code:'12345',city_aliases:['Example'],city_latitude:40,city_longitude:-75}
const contains=(box,latitude,longitude)=>latitude>=box.south&&latitude<=box.north&&longitude>=box.west&&longitude<=box.east
test('One-pass spatial pruning covers nearby points, dateline and polar cities',()=>{
  const ordinary=addressBounds([row,row])
  assert.equal(ordinary.boxes.length,1)
  assert.ok(contains(ordinary.boxes[0],40.4,-75.4))
  const dateline=addressBounds([{...row,city_latitude:0,city_longitude:179.9}])
  assert.ok(dateline.boxes.some(box=>contains(box,0,-179.9)))
  const polar=addressBounds([{...row,city_latitude:89.9,city_longitude:50}])
  assert.ok(polar.boxes.some(box=>contains(box,89.9,-120)))
})
test('Missing city points retain country-wide matching; invalid/unparseable inputs never create SQL filters',()=>{
  assert.deepEqual(addressBounds([{...row,city_latitude:null}]).wholeCountries,['US'])
  assert.equal(addressBounds([{...row,country_code:"US'; DROP"},{...row,address:'No house number'}]).boxes.length,0)
})
