import { describe, expect, it } from 'vitest'
import { candidates, isSafeHttps, parseEdition, type Edition } from './model'

const date = '2030-01-05' // Saturday
const asOf = date + 'T18:00:00Z'
const now = new Date(asOf)
const id = 'a'.repeat(64)
const file = (phase = 'checkin', ms = +now, day = date, hash = id) =>
  [day, ms, phase, hash].join('_') + '.json'
const ref = candidates([file()], now).refs[0]
const sparse: Edition = {
  date, phase: 'checkin', asOf, headline: 'Title', dek: 'Deck',
  feature: { label: 'Feature', title: 'Test', text: 'Original', links: [] },
  delivery: { scans: [], estimates: [], note: 'None' }, events: [], desk: [], familyNote: 'None',
  coverage: 'Balances unavailable. Traffic unavailable.', finance: null, traffic: null,
}
const daily: Edition = {
  ...sparse, delivery: { scans: [], estimates: [] },
  dailyRecord: { date, status: 'partial', digest: id, items: [
    { id, kind: 'today', text: 'Original', links: [] },
  ] },
  placements: { [id]: 'feature' }, display: { [id]: 'Edited' },
}
const parse = (edition: unknown) => parseEdition(JSON.stringify(edition), ref)

describe('revision selection', () => {
  it('keeps older fallback revisions, deduplicates replays and skips ambiguous ranks', () => {
    const names = [file(), file(), file('delivery'), file('preflight'), file('preflight', +now + 1),
      file('delivery', +now, date, 'b'.repeat(64)), '../' + file(), file('delivery', +now, '2029-02-29')]
    const result = candidates(names, new Date(+now + 1))
    expect(result.conflict).toBe(true)
    expect(result.refs.map(r => r.name)).toEqual([names[4], file(), names[3]])
    expect(candidates(names.slice(0, 4), now).refs[0].phase).toBe('delivery')
  })

  it('excludes same-day future revisions until their exact instant', () => {
    const future = file('delivery', +now + 1)
    expect(candidates([file(), future], now).refs).toEqual([ref])
    expect(candidates([file(), future], new Date(+now + 1)).refs[0].name).toBe(future)
  })

  const sunday = '2030-01-06'
  function readSunday(phase: string, stamp: string, through = '2030-01-04', scans: Edition['delivery']['scans'] = []) {
    const time = new Date(stamp)
    const revision = candidates([file(phase, +time, sunday)], new Date('2030-01-07T12:00:00Z')).refs[0]
    expect(revision).toBeDefined()
    return parseEdition(JSON.stringify({
      ...sparse, date: sunday, phase, asOf: stamp, delivery: { ...sparse.delivery, scans },
      traffic: { through, sites: [{ name: 'Test', domain: 'example.org', visitors: Array(62).fill(0) }] },
    }), revision)
  }

  it('accepts checkin only during Pacific Sunday and keeps traffic through Friday', () => {
    const midnight = '2030-01-06T08:00:00Z'
    expect(readSunday('checkin', midnight).phase).toBe('checkin')
    expect(readSunday('checkin', '2030-01-07T07:59:59Z').date).toBe(sunday)
    expect(() => readSunday('checkin', '2030-01-06T07:59:59Z')).toThrow('Invalid edition')
    expect(() => readSunday('checkin', '2030-01-07T08:00:00Z')).toThrow('Invalid edition')
    expect(() => readSunday('checkin', midnight, date)).toThrow('Invalid edition')
    expect(() => readSunday('preflight', midnight)).toThrow('Invalid edition')
    expect(() => readSunday('delivery', midnight)).toThrow('Invalid edition')
  })

  it.each([['preflight', asOf], ['checkin', '2030-01-06T18:00:00Z']])('rejects Sunday scans for %s', (phase, stamp) => {
    const scans = [{ title: 'Test', stamp: 'Today', url: 'https://example.org/package' }]
    expect(() => readSunday(phase, stamp, '2030-01-04', scans)).toThrow('Invalid edition')
  })

  it('admits Sunday preflight only at Pacific midnight with Friday traffic cutoff', () => {
    const names = [file(), file('preflight', +now, sunday)]
    expect(candidates(names, new Date(sunday + 'T07:59:59Z')).refs).toEqual([ref])
    const first = candidates(names, new Date(sunday + 'T08:00:00Z')).refs[0]
    const edition = { ...sparse, date: sunday, phase: 'preflight', traffic: {
      through: '2030-01-04', sites: [{ name: 'Test', domain: 'example.org', visitors: Array(62).fill(0) }],
    } }
    expect(parseEdition(JSON.stringify(edition), first)).toEqual(edition)
    edition.traffic.through = date
    expect(() => parseEdition(JSON.stringify(edition), first)).toThrow()
  })
})

describe('source integrity', () => {
  it('preserves sparse, original and edited copy, zero amounts and disabled thread links', () => {
    expect(parse(sparse)).toEqual(sparse)
    const edition = { ...daily, dailyUrl: 'codex://threads/00000000-0000-0000-0000-000000000000',
      finance: { stamp: 'Test', accounts: [{ name: 'Test', cents: 0, kind: 'checking' }] } }
    expect(parse(edition)).toEqual(edition)
  })

  it.each([
    { version: 2 }, { familyOwner: 'Injected' }, { coverage: 'Incomplete' }, { phase: 'delivery' },
    { asOf: date + 'T18:00:01Z' }, { date: '2030-01-04' }, { headline: '<script>' },
    { placements: { [id]: 'desk:0' } }, { display: { [id]: 'https://example.org' } },
    { briefing: { watch: [{ text: 'EDITED', links: [] }] } }, { delivery: sparse.delivery },
    { dailyUrl: 'javascript:alert(1)' }, { traffic: null, finance: {} },
  ])('rejects invalid source %#', patch => {
    expect(() => parse({ ...daily, ...patch })).toThrow('Invalid edition')
  })

  it('hides parser excerpts and checks the filename itself', () => {
    expect(() => parseEdition('private malformed input', ref)).toThrow(/^Invalid edition$/)
    expect(() => parseEdition(JSON.stringify(sparse), { ...ref, name: file('delivery') })).toThrow()
  })
})

it('permits plain HTTPS and rejects sensitive, nested, ambiguous and unsupported links', () => {
  expect(isSafeHttps('https://example.org/a%20b?authuser=1#page')).toBe(true)
  for (const url of ['https://@example.org', 'https://user:pass@example.org', 'http://example.org',
    'codex://threads/00000000-0000-0000-0000-000000000000', 'https:///example.org',
    'https://example.org/?%2574oken=x', 'https://example.org/#sig=x', 'https://example.org/%0a',
    'https://example.org/#state=token%3Dx', 'https://example.org/#route/sig=x',
    'https://example.org/#state=token%253Dx',
    'https://example.org/?next=https%3A%2F%2Fexample.org', 'https://example.org/\\x']) {
    expect(isSafeHttps(url)).toBe(false)
  }
})
it('validates pinned header framing and restricts the inline format',()=>{
 const stone={id:'GEM-123',label:'Topaz',jpeg:'/9j//9k=',x:50,y:40,zoom:3}
 const read=(value:unknown)=>parseEdition(JSON.stringify({...sparse,stone:value}),ref)
 expect(read(stone).stone).toEqual(stone)
 for(const delta of [{jpeg:'https://example.org'},{jpeg:'/9j/AAAA'},{x:102},{zoom:1},{extra:1}])
   expect(()=>read({...stone,...delta})).toThrow()
})

describe('Autofactories', () => {
  const url = 'https://example.org/boards/test-board/tasks/abcdef01-2345-4678-9012-000000000000'
  const item = { kind: 'resume', text: 'Review the sample', url }
  const group = { board: 'Test Board', items: [item] }
  const rows = Array.from({ length: 6 }, (_, i) => ({ ...item, url: url.slice(0, -1) + i }))
  const read = (autofactories: unknown) => parse({ ...daily, autofactories })

  it('allows an empty list and one to five actions per board', () => {
    const groups = [group, { board: 'Other', items: rows.slice(1) }]
    expect(read([]).autofactories).toEqual([])
    expect(read(groups).autofactories).toEqual(groups)
  })

  it('rejects invalid shapes, duplicate boards and repeated tasks across boards', () => {
    for (const invalid of [
      null, group, [{ ...group, board: ' ' }], [{ ...group, extra: true }],
      [{ ...group, items: [] }], [{ ...group, items: rows }],
      [group, { board: ' test board ', items: rows.slice(1) }],
      [group, { ...group, board: 'Other' }],
    ]) expect(() => read(invalid)).toThrow('Invalid edition')
  })

  it('requires exact action fields and direct HTTPS task links', () => {
    for (const change of [
      { kind: 'open' }, { text: '' }, { extra: true }, { url: url.replace('https', 'http') },
      { url: url.replace('example', 'user@example') }, { url: url.replace('abcdef', 'ABCDEF') },
      { url: url.replace('test-board', '..') }, { url: url.slice(0, -1) },
      { url: url + '?q=test' }, { url: url + '#test' }, { url: url.replace('/tasks/', '/other/') },
    ]) expect(() => read([{ ...group, items: [{ ...item, ...change }] }])).toThrow('Invalid edition')
  })
})
