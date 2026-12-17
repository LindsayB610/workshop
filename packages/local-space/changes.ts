import type { Edition, Link } from './model'
import { isSafeHttps } from './model'
import { stoneFrame } from './stoneFrames'

type Copy = { text: string; links: Link[] }
const links = (list: Link[]) => list.map(({ label, url }) => [label, isSafeHttps(url) ? url : null])
const copy = (row: Copy) => [row.text.trim(), links(row.links)]
const empty = (text: string) => /^(none|no household updates|no family events reported)\.?$/i.test(text.trim())

// Gazette suppresses repeated headings in story copy.
function prose(text: string, labels: string[]) {
  let body = text.trim()
  for (const label of labels) {
    if (!label || !body.toLowerCase().startsWith(label.toLowerCase())) continue
    const rest = body.slice(label.length)
    if (/^[.!?]?$/.test(rest)) return ''
    const separator = rest.match(/^\s*(?:[.:|·–—]|\s-)\s+/)
    if (separator) body = rest.slice(separator[0].length)
  }
  return body
}

// Compare only the daily bars and period totals shown by Instruments.
function trafficRows({ traffic, briefing }: Edition) {
  if (!traffic?.sites.length) return null
  const last = new Date(traffic.through)
  const month = last.getUTCDate()
  const prior = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), 0)).getUTCDate()
  return [traffic.through, briefing?.traffic, traffic.sites.map(({ name, domain, visitors }) => {
    const days = Math.min(month, prior)
    const total = (end: number) => visitors.slice(end - days, end).reduce((n, v) => n + BigInt(v), 0n).toString()
    return [name, domain, visitors.slice(-14), total(62 - month + days), total(62 - month + days - prior)]
  })]
}

// Mirror Gazette's placement rules before comparing. Only fixed nouns and counts
// can reach the summary; the comparison keys contain private content.
function sections(d: Edition) {
  const { briefing, dailyRecord, delivery, finance, stone } = d
  const groups = new Map<string, Copy[]>()
  const rows = (key: string) => groups.get(key) ?? []
  const household: Copy[] = []
  for (const item of dailyRecord?.items ?? []) {
    const key = item.kind === 'today' ? d.placements?.[item.id] ?? (briefing ? 'attention' : 'today') : item.kind
    const row = { text: d.display?.[item.id] ?? item.text, links: item.links }
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
    if (key === 'family' || key === 'household') {
      if (!empty(row.text)) household.push(row)
      else if (row.links.length) household.push({ ...row, text: '' })
    }
  }
  const note = d.familyNote.trim()
  if (!rows('family').length && !empty(note) && !household.some(r => r.text.trim() === note) &&
      !d.events.some(e => e.note.trim() === note || e.title.trim() === note))
    household.push({ text: note, links: [] })

  function placed(key: string, fallback: Copy, labels?: string[]) {
    const [item] = rows(key)
    const extras = fallback.links.filter(l => !item?.links.some(i => i.url === l.url))
    const text = item?.text ?? fallback.text
    const sources = item?.links ?? []
    return labels ? [prose(text, labels), links([...sources, ...extras])] : [text, links([...extras, ...sources])]

  }
  function story(key: string, row: Edition['desk'][number]) {
    const { label, title } = row
    const hidden = key !== 'feature' && (!prose(label, [title]) || title.toLowerCase().startsWith(label.toLowerCase() + ' '))
    return [hidden ? null : label, title, placed(key, row, [label, title])]
  }
  const shipment = ({ title, stamp, url }: typeof delivery.scans[number]) => [links([{ label: title, url }]), stamp]
  const accounts = finance?.accounts ?? []
  return {
    singles: {
      headline: [d.headline, d.dek],
      schedule: d.familyOwner,
      feature: [story('feature', d.feature), d.feature.image],
      masthead: stone && [stone.jpeg, stone.label, stoneFrame(stone.jpeg) ? null : [stone.x, stone.y, stone.zoom]],
      'delivery note': dailyRecord ? undefined : delivery.note,
      balances: accounts.length ? [finance?.stamp, briefing?.money,
        [['checking'], ['savings', 'business'], ['owed']].map(kinds =>
          accounts.filter(a => kinds.includes(a.kind)).map(a => [a.name, a.cents]))] : null,
      traffic: trafficRows(d),
      coverage: [d.coverage, dailyRecord?.status],
      'Daily link': d.dailyUrl && isSafeHttps(d.dailyUrl) ? d.dailyUrl : !!d.dailyUrl,
    },
    lists: {
      meeting: d.events.map((e, i) => [e.start, e.end, e.owner, e.title,
        placed('event:' + i, { text: e.note, links: e.links })] as const).sort((a, b) => a[0] - b[0]),
      action: [...rows('today'), ...rows('attention'), ...(briefing?.attention ?? [])].map(copy),
      'watch item': [...rows('watch'), ...(briefing?.watch ?? [])].map(copy),
      'news item': [...rows('news'), ...(briefing?.news ?? [])].map(copy),
      'household item': household.map(copy),
      'upcoming item': rows('tomorrow').map(copy),
      delivery: dailyRecord ? rows('delivery').map(copy) : delivery.scans.map(shipment),
      estimate: [...rows('estimate').map(copy), ...delivery.estimates.map(shipment)],
      'business item': d.desk.map((row, i) => story('desk:' + i, row)),
    },
  }
}

export function changes(before: Edition, after: Edition): string {
  const a = sections(before)
  const b = sections(after)
  const parts: string[] = []
  for (const key of Object.keys(a.lists) as (keyof typeof a.lists)[]) {
    const old = a.lists[key].map(row => JSON.stringify(row))
    const next = b.lists[key].map(row => JSON.stringify(row))
    if (old.length === next.length && old.every((v, i) => v === next[i])) continue
    const counts = new Map<string, number>()
    for (const value of old) counts.set(value, (counts.get(value) ?? 0) + 1)
    let matched = 0
    for (const value of next) {
      const count = counts.get(value) ?? 0
      if (count) {
        counts.set(value, count - 1)
        matched++
      }
    }
    const report = (n: number, verb: string) => {
      const noun = n === 1 ? key : key === 'delivery' ? 'deliveries' : key + 's'
      if (n) parts.push(n + ' ' + noun + ' ' + verb)
    }
    const delta = next.length - old.length
    report(Math.abs(delta), delta > 0 ? 'added' : 'removed')
    report(Math.min(old.length, next.length) - matched, 'updated')
    if (!delta && matched === old.length) parts.push(key + ' order changed')
  }
  for (const key of Object.keys(a.singles) as (keyof typeof a.singles)[]) {
    if (JSON.stringify(a.singles[key]) !== JSON.stringify(b.singles[key])) parts.push(key + ' updated')
  }
  const summary = parts.join(', ')
  return summary ? summary[0].toUpperCase() + summary.slice(1) + '.' : ''
}
