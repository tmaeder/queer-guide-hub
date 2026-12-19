import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { osmAddressExtra } from './osm-address.ts'

Deno.test('joins unit and floor into one supplement line', () => {
  assertEquals(osmAddressExtra({ 'addr:unit': '4', 'addr:floor': '2' }), 'Unit 4, Floor 2')
  assertEquals(osmAddressExtra({ 'addr:floor': '1' }), 'Floor 1')
})

Deno.test('is undefined without unit or floor', () => {
  assertEquals(osmAddressExtra({ 'addr:street': 'Konradstrasse' }), undefined)
})
