import { expect, it } from 'vitest'
import { changes } from './changes'
import type { Edition } from './model'

function edition(): Edition {
  return {
    date: '2026-12-17', asOf: '2026-12-17T15:00:00Z', phase: 'preflight',
    headline: 'Hello', dek: 'Intro', coverage: 'Complete', familyNote: 'None',
    feature: { label: 'Private', title: 'Title', text: 'Body', links: [] },
    events: [{ title: 'Secret', owner: 'Private', start: 540, end: 600, note: 'Prep', links: [] }],
    desk: [], delivery: { scans: [], estimates: [] }, briefing: {},
    dailyRecord: { status: 'complete', date: '2026-12-17', digest: 'old',
      items: [{ id: 'a', kind: 'today', text: 'Prep', links: [{ label: 'Secret', url: 'https://example.org' }] }] },
    placements: { a: 'event:0' }, display: { a: 'Visible' }, finance: null, traffic: null,
  }
}

it('ignores metadata, key order and replaced source text', () => {
  const b = edition()
  b.phase = 'checkin'
  b.asOf = '2026-12-17T18:00:00Z'
  b.dailyRecord!.digest = 'new'
  b.events[0].note = 'Changed'
  b.dailyRecord!.items = [{ text: 'Changed', kind: 'today', id: 'b', links: [{ url: 'https://example.org', label: 'Secret' }] }]
  b.placements = { b: 'event:0' }
  b.display = { b: 'Visible' }
  b.familyNote = 'No household updates.'
  expect(changes(edition(), b)).toBe('')
})

it('attributes placed links and display changes once, preserving duplicate counts', () => {
  const b = edition()
  b.dailyRecord!.items[0].links[0].url += '/private'
  expect(changes(edition(), b)).toBe('1 meeting updated.')
  b.display!.a = 'Revised'
  b.events.push({ ...b.events[0], start: 700 })
  b.briefing!.attention = Array(2).fill({ text: 'Private', links: [] })
  expect(changes(edition(), b)).toBe('1 meeting added, 1 meeting updated, 2 actions added.')
  const c = structuredClone(b)
  c.briefing!.attention!.pop()
  expect(changes(b, c)).toBe('1 action removed.')
})

it('distinguishes estimates, scans and editorial placements', () => {
  const a = edition()
  a.placements!.a = 'watch'
  a.dailyRecord!.items.push({ id: 'x', text: 'Private', kind: 'estimate', links: [] })
  const b = structuredClone(a)
  b.placements!.a = 'news'
  b.dailyRecord!.items[1].kind = 'delivery'
  expect(changes(a, b)).toBe('1 watch item removed, 1 news item added, 1 delivery added, 1 estimate removed.')
})

it('reports readouts, links and status without exposing values', () => {
  const b = edition()
  b.finance = { stamp: 'Now', accounts: [{ name: 'Secret', kind: 'owed', cents: 12345 }] }
  b.traffic = { through: '2026-12-16', sites: [{ name: 'Private', domain: 'example.org', visitors: Array(62).fill(222) }] }
  b.dailyRecord!.status = 'partial'
  b.dailyUrl = 'https://example.org'
  expect(changes(edition(), b)).toBe('Balances updated, traffic updated, coverage updated, Daily link updated.')
  const c = structuredClone(b)
  c.traffic!.sites[0].visitors[0]++
  expect(changes(b, c)).toBe('')
  c.traffic!.sites[0].visitors[16]++
  c.coverage = 'Private'
  c.briefing!.money = 'Private'
  expect(changes(b, c)).toBe('Balances updated, traffic updated, coverage updated.')
})

it('ignores redundant story headings and honors placed business copy', () => {
  const a = edition()
  a.desk = [{ title: 'Private report', label: 'Private', text: 'Prep', links: [] }]
  a.placements!.a = 'desk:0'
  const b = structuredClone(a)
  b.feature.text = 'Title. Body'
  b.display!.a = 'Private report. Visible'
  expect(changes(a, b)).toBe('')
  b.display!.a = 'New copy'
  expect(changes(a, b)).toBe('1 business item updated.')
})
