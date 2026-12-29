import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { cityPostalEvidence } from './city-postal-evidence.ts';
Deno.test('AR accepts exact historic CP, city prefix, and full CPA but not foreign-looking numeric or ranges', () => {
  const valid=['1089','C1000','R8328','X5186','C1000ABC','c1000abc'];
  const invalid=['29445','C1000-14xx','C1000 C1001','C1000AB','I1234','O1234ABC','12345','C10','unknown'];
  assertEquals(cityPostalEvidence('AR',[...valid,...invalid]),{accepted:valid,rejected:invalid});
});
Deno.test('other countries and unknown country preserve existing evidence unmodified', () => {
  const values=['29445','75001–75020','X5186'];
  assertEquals(cityPostalEvidence('US',values),{accepted:values,rejected:[]});
  assertEquals(cityPostalEvidence(undefined,values),{accepted:values,rejected:[]});
  assertEquals(cityPostalEvidence('AR',undefined),{accepted:[],rejected:[]});
});
