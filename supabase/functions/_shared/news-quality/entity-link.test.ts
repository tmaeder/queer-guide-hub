import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.168.0/testing/asserts.ts'
import { _internals, resolveEntities } from './entity-link.ts'

const { trigramSimilarity, passesDisambiguationGuard } = _internals

Deno.test('trigramSimilarity exact match = 1', () => {
  assertEquals(trigramSimilarity('berlin', 'berlin'), 1)
})

Deno.test('trigramSimilarity catches small typos', () => {
  assert(trigramSimilarity('berlim', 'berlin') > 0.6)
})

Deno.test('trigramSimilarity rejects unrelated', () => {
  assert(trigramSimilarity('berlin', 'tokyo') < 0.3)
})

Deno.test('Georgia disambiguation: blocks without country context', () => {
  const r = passesDisambiguationGuard('country', 'Georgia',
    'A new law in the state of Georgia takes effect Monday, Atlanta lawmakers said.')
  assertFalse(r.ok)
  assert(r.reason?.includes('Georgia'))
})

Deno.test('Georgia disambiguation: passes with Tbilisi context', () => {
  const r = passesDisambiguationGuard('country', 'Georgia',
    'In Tbilisi, the Georgian government announced new restrictions.')
  assert(r.ok)
})

Deno.test('Disambiguation only applies to countries, not cities', () => {
  const r = passesDisambiguationGuard('city', 'Georgia',
    'Random body without any disambiguation hints.')
  assert(r.ok)
})

function cityLookup(rows: { id: string; name: string; region_name: string; region_code?: string; shell_status?: string }[], key = rows[0]?.name.toLowerCase(), total = rows.length) {
  const client = {
    rpc(name: string, args: unknown) {
      assertEquals(name, 'city_canonical_key')
      assertEquals(args, { p_name: 'Montréal' })
      return Promise.resolve({ data: 'montreal', error: null })
    },
    from(table: string) {
      assertEquals(table, 'cities')
      return {
        select: (_fields: string, opts: unknown) => ({
          eq(column: string, actualKey: string) {
            assertEquals(opts, { count: 'exact' })
            assertEquals(column, 'canonical_key')
            assertEquals(actualKey, key)
            return {
              is(column: string, value: unknown) {
                assertEquals(column, 'duplicate_of_id')
                assertEquals(value, null)
                return {
                  limit(n: number) {
                    assertEquals(n, 100)
                    return Promise.resolve({ data: rows, error: null, count: total })
                  },
                }
              },
            }
          },
        }),
      }
    },
  }
  return client as unknown as Parameters<typeof resolveEntities>[0]
}

Deno.test('an exact archived city name does not fall back to a different settlement', async () => {
  const client = cityLookup([
    { id: 'texas', name: 'Texas', region_name: 'Texas', shell_status: 'ghost' },
  ])
  const result = await resolveEntities(client, 'cities', 'city', ['Texas'], 'A law in Texas.')
  assertEquals(result, { linked: [], needsReview: [] })
})

Deno.test('fuzzy city search excludes archived and merged records before limiting candidates', async () => {
  const filters: unknown[][] = []
  const fuzzy = {
    ilike(column: string, pattern: string) {
      filters.push([column, pattern])
      return this
    },
    neq(column: string, value: string) {
      filters.push([column, value])
      return this
    },
    is(column: string, value: null) {
      filters.push([column, value])
      return this
    },
    limit(count: number) {
      filters.push([count])
      return Promise.resolve({ data: [], error: null })
    },
  }
  const client = {
    from: () => ({
      select: () => ({
        ...fuzzy,
        eq: () => ({ is: () => ({ limit: () => Promise.resolve({ data: [], error: null, count: 0 }) }) }),
      }),
    }),
  } as unknown as Parameters<typeof resolveEntities>[0]
  await resolveEntities(client, 'cities', 'city', ['Texa'], 'A law in Texa.')
  assertEquals(filters, [['name', '%Texa%'], ['shell_status', 'ghost'], ['duplicate_of_id', null], [8]])
})

Deno.test('city resolution prefers the canonical key for accented city names', async () => {
  const client = cityLookup([{ id: 'montreal', name: 'Montreal', region_name: 'Quebec' }])
  const result = await resolveEntities(client, 'cities', 'city', ['Montréal'], 'Un festival à Montréal.')
  assertEquals(result, {
    linked: [{ id: 'montreal', name: 'Montreal', score: 1 }],
    needsReview: [],
  })
})

Deno.test('city resolution does not choose between same-name canonical cities', async () => {
  const client = cityLookup([
    { id: 'london-uk', name: 'London', region_name: 'England' },
    { id: 'london-ca', name: 'London', region_name: 'Ontario' },
  ])
  const result = await resolveEntities(client, 'cities', 'city', ['London'], 'A festival in London.')
  assertEquals(result.linked, [])
  assertEquals(result.needsReview.length, 1)
  assert(result.needsReview[0].reason.startsWith('ambiguous:'))
})

Deno.test('an exact city key still honors the region conflict guard', async () => {
  const client = cityLookup([{ id: 'richmond-bc', name: 'Richmond', region_name: 'British Columbia' }])
  const result = await resolveEntities(client, 'cities', 'city', ['Richmond'], 'A festival in Richmond, Virginia.')
  assertEquals(result.linked, [])
  assertEquals(result.needsReview.length, 1)
  assert(result.needsReview[0].reason.startsWith('city_collision:'))
})

function fuzzyCityLookup(name: string, region_name: string) {
  const exact = { limit: () => Promise.resolve({ data: [], error: null, count: 0 }) }
  const fuzzy = {
    neq() { return this },
    is() { return this },
    limit: () => Promise.resolve({ data: [{ id: 'city', name, region_name }], error: null }),
  }
  return {
    from: () => ({ select: () => ({ eq: () => ({ is: () => exact }), ilike: () => fuzzy }) }),
  } as unknown as Parameters<typeof resolveEntities>[0]
}

Deno.test('state-only hints do not queue a city that the article never mentions', async () => {
  const client = fuzzyCityLookup('California City', 'California')
  const result = await resolveEntities(client, 'cities', 'city', ['California'], 'California voters elected a senator.')
  assertEquals(result, { linked: [], needsReview: [] })
})

Deno.test('a city in the headline remains reviewable even when the body names only the state', async () => {
  const client = fuzzyCityLookup('California City', 'California')
  const result = await resolveEntities(
    client, 'cities', 'city', ['California'], 'California voters elected a senator.', 'name', 'Election night in California City',
  )
  assertEquals(result.needsReview.map((row) => row.name), ['California City'])
})

Deno.test('a separately named city remains reviewable when its state was the model hint', async () => {
  const client = fuzzyCityLookup('Raleigh, North Carolina', 'North Carolina')
  const result = await resolveEntities(
    client, 'cities', 'city', ['North Carolina'], 'Delegates from North Carolina gathered in Raleigh.',
  )
  assertEquals(result.needsReview.map((row) => row.name), ['Raleigh, North Carolina'])
})

Deno.test('Delaware state does not invent Delaware Water Gap from source or domain', async () => {
  const client = fuzzyCityLookup('Delaware Water Gap', 'Pennsylvania')
  const result = await resolveEntities(client,'cities','city',['Delaware'],
    'Delaware state lawmakers debated a measure. https://example.org/delaware-water-gap')
  assertEquals(result,{linked:[],needsReview:[]})
})
const dc={id:'dc',name:'Washington, D.C.',region_name:'District of Columbia',region_code:'US-DC'}
Deno.test('publisher credit does not establish DC; explicit known DC aliases do', async () => {
  const client=cityLookup([dc])
  const falseHint=await resolveEntities(client,'cities','city',['Washington DC'],
    'The president spoke about Russia.\nPhoto credit: Washington Blade','name','Is Trump a Russian asset?')
  assertEquals(falseHint,{linked:[],needsReview:[]})
  for(const [hint,body] of [
    ['District of Columbia','The District of Columbia approved a measure.'],
    ['Washington DC','A rally was held in Washington, D.C.'],
    ['Washington','Officials gathered in Washington DC.'],
  ]) assertEquals((await resolveEntities(client,'cities','city',[hint],body)).linked,[{id:'dc',name:dc.name,score:1}])
})
const bangors=[
  {id:'bangor-me',name:'Bangor',region_name:'Maine',region_code:'US-ME'},
  {id:'bangor-ni',name:'Bangor',region_name:'Northern Ireland',region_code:'GB-NIR'},
]
Deno.test('exhaustive exact lookup selects Bangor only with adjacent unambiguous region', async () => {
  for(const headline of ['A parade in Bangor, Maine','A parade in Bangor, ME']) {
    const result=await resolveEntities(cityLookup(bangors),'cities','city',['Bangor'],'A parade took place.','name',headline)
    assertEquals(result.linked,[{id:'bangor-me',name:'Bangor',score:1}])
    assertEquals(result.needsReview,[])
  }
  for(const body of ['A parade in Bangor. Maine passed a law.', 'Bangor, Maine and Bangor, Northern Ireland both held events.',
    'Bangor, Maine and Bangor, Oregon ran programmes.','A parade in Bangor, me.']) {
    const res=await resolveEntities(cityLookup(bangors),'cities','city',['Bangor'],body)
    assertEquals(res.linked,[])
    assert(res.needsReview[0]?.reason.startsWith('ambiguous:') || res.needsReview[0]?.reason.startsWith('city_collision:'))
  }
  const incomplete=await resolveEntities(cityLookup(bangors,'bangor',101),'cities','city',['Bangor'],'Bangor, Maine held a parade.')
  assertEquals(incomplete.linked,[])
  assert(incomplete.needsReview[0]?.reason.includes('exhaustively'))
})
Deno.test('unique candidate contradicted by adjacent source region is not linked', async () => {
  const result=await resolveEntities(cityLookup([bangors[0]]),'cities','city',['Bangor'],'A festival in Bangor, Oregon.')
  assertEquals(result.linked,[])
  assert(result.needsReview[0]?.reason.startsWith('city_collision:'))
})
Deno.test('qualified AI hint can resolve the unqualified canonical key only if actual source corroborates it', async () => {
  const client={
    from:()=>({select:()=>({eq:(_column:string,key:string)=>({is:()=>({limit:()=>Promise.resolve(
      key==='bangor' ? {data:bangors,count:2,error:null} : {data:[],count:0,error:null}
    )})})})}),
  } as unknown as Parameters<typeof resolveEntities>[0]
  assertEquals((await resolveEntities(client,'cities','city',['Bangor, Maine'],'A festival in Bangor, Maine.')).linked,[{id:'bangor-me',name:'Bangor',score:1}])
  assertEquals((await resolveEntities(client,'cities','city',['Bangor, Maine'],'A festival in Bangor.')).linked,[])
  assertEquals((await resolveEntities(client,'cities','city',['Bangor, Maine'],'A festival in Bangor, Northern Ireland.')).linked,[])
})
Deno.test('Charlotte brewery is reviewable but a person named Charlotte is not a city', async () => {
  const rows=[
    {id:'charlotte-mi',name:'Charlotte',region_name:'Michigan',region_code:'US-MI'},
    {id:'charlotte-nc',name:'Charlotte',region_name:'North Carolina',region_code:'US-NC'},
  ]
  const client=cityLookup(rows)
  const ambiguous=await resolveEntities(client,'cities','city',['Charlotte'],'A Charlotte brewery hosted an event.')
  assertEquals(ambiguous.linked,[])
  assertEquals(ambiguous.needsReview.length,1)
  const explicit=await resolveEntities(client,'cities','city',['Charlotte'],'A brewery in Charlotte, North Carolina hosted an event.')
  assertEquals(explicit.linked,[{id:'charlotte-nc',name:'Charlotte',score:1}])
  assertEquals(await resolveEntities(client,'cities','city',['Charlotte'],'Charlotte Jones won the award.'),{linked:[],needsReview:[]})
})
Deno.test('a genuine fuzzy city mention is reviewable, never auto-linked from limited results', async () => {
  const result=await resolveEntities(fuzzyCityLookup('Portland Heights','Oregon'),'cities','city',['Portland Heights Suburb'],'In Portland Heights, a community gathering.')
  assertEquals(result.linked,[])
  // Exact candidate name absent from actual prose is always dropped; this
  // qualified candidate exists in the text and is reviewable above threshold.
  assertEquals(result.needsReview.map(x=>x.name),['Portland Heights'])
})

Deno.test('an exact hallucinated city is dropped even when catalogue lookup succeeds', async () => {
  const client=cityLookup([{id:'gap',name:'Delaware Water Gap',region_name:'Pennsylvania',region_code:'US-PA'}])
  const r=await resolveEntities(client,'cities','city',['Delaware Water Gap'],'Lawmakers in Delaware state debated a measure.')
  assertEquals(r,{linked:[],needsReview:[]})
})
Deno.test('two explicit exact cities in distinct states remain review-only', async () => {
  const rows=[
    {id:'greenville-nc',name:'Greenville',region_name:'North Carolina',region_code:'US-NC'},
    {id:'greenville-sc',name:'Greenville',region_name:'South Carolina',region_code:'US-SC'},
    {id:'greenville-tx',name:'Greenville',region_name:'Texas',region_code:'US-TX'},
  ]
  const client=cityLookup(rows)
  assertEquals((await resolveEntities(client,'cities','city',['Greenville'],'A fundraiser in Greenville.')).linked,[])
  assertEquals((await resolveEntities(client,'cities','city',['Greenville'],'Greenville, South Carolina hosted a fundraiser.')).linked,[{id:'greenville-sc',name:'Greenville',score:1}])
  assertEquals((await resolveEntities(client,'cities','city',['Greenville'],'Greenville, South Carolina and Greenville, Texas hosted events.')).linked,[])
})
Deno.test('country resolution retains the original matching and disambiguation path', async () => {
  const client={from:(_table:string)=>({select:()=>({ilike:()=>({limit:()=>Promise.resolve({data:[{id:'ge',name:'Georgia'}],error:null})})})})} as unknown as Parameters<typeof resolveEntities>[0]
  assertEquals((await resolveEntities(client,'countries','country',['Georgia'],'In Tbilisi, the government announced new rules.')).linked,[{id:'ge',name:'Georgia',score:1}])
  assertEquals((await resolveEntities(client,'countries','country',['Georgia'],'Atlanta lawmakers debated a law.')).linked,[])
})

Deno.test('established city event labels remain reviewable without independently locating the event', async () => {
  const cases = [
    { city: { id:'paris',name:'Paris',region_name:'Île-de-France',region_code:'FR-IDF' }, labels: ['Paris Fashion Week announces a campaign'] },
    { city: { id:'sydney',name:'Sydney',region_name:'New South Wales',region_code:'AU-NSW' }, labels: ['Sydney Mardi Gras announces a campaign','Sydney Gay and Lesbian Mardi Gras announces a campaign','Sydney Gay & Lesbian Mardi Gras announces a campaign'] },
  ]
  for (const {city, labels} of cases) {
    for (const headline of labels) {
      const result = await resolveEntities(cityLookup([city]), 'cities','city',[city.name],'The campaign was announced abroad.','name',headline)
      assertEquals(result.linked, [])
      assertEquals(result.needsReview.map(row => row.name), [city.name])
      assert(result.needsReview[0]?.reason.includes('event label'))
    }
    const result = await resolveEntities(cityLookup([city]), 'cities','city',[city.name],`A campaign in ${city.name} was announced.`,'name',labels[0])
    assertEquals(result.linked,[{id:city.id,name:city.name,score:1}])
  }
})
Deno.test('event label exception neither manufactures a city from a personal name nor from a URL or photo credit', async () => {
  const charlotte = {id:'charlotte',name:'Charlotte',region_name:'North Carolina',region_code:'US-NC'}
  assertEquals(await resolveEntities(cityLookup([charlotte]),'cities','city',['Charlotte'],'Charlotte Jones debuted at Fashion Week.'),{linked:[],needsReview:[]})
  const paris = {id:'paris',name:'Paris',region_name:'Île-de-France',region_code:'FR-IDF'}
  for (const body of ['Paris Hilton appeared at Fashion Week.','A campaign was announced. https://example.org/paris-fashion-week','A campaign was announced.\nPhoto credit: Paris Fashion Week']) {
    assertEquals(await resolveEntities(cityLookup([paris]),'cities','city',['Paris'],body),{linked:[],needsReview:[]})
  }
})
