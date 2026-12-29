export type Link = { label: string; url: string }
export type Item = { id: string; kind: string; text: string; links: Link[] }
export type Ref = { name: string; date: string; phase: string; ms: number }
type Story = { label: string; title: string; text: string; links: Link[] }
type Shipment = { title: string; stamp: string; url: string }
type Section = 'attention' | 'watch' | 'news'

export type Edition = {
  date: string
  phase: string
  asOf: string
  dailyUrl?: string | null
  headline: string
  dek: string
  feature: Story & { image?: 'spinel' | null }
  delivery: { scans: Shipment[]; estimates: Shipment[]; note?: string }
  events: { owner: string; title: string; start: number; end: number; note: string; links: Link[] }[]
  familyNote: string
  stone?: {id:string; label:string; jpeg:string; x:number; y:number; zoom:number}
  familyOwner?: string
  desk: Story[]
  autofactories?: {
    board: string
    items: { kind: 'resume' | 'update' | 'close'; text: string; url: string }[]
  }[]
  coverage: string
  finance: { stamp: string; accounts: { name: string; cents: number; kind: string }[] } | null
  traffic: { through: string; sites: { name: string; domain: string; visitors: number[] }[] } | null
  dailyRecord?: { date: string; digest: string; status: string; items: Item[] }
  placements?: Record<string, string>
  display?: Record<string, string>
  briefing?: Partial<Record<Section, { text: string; links: Link[] }[]>> & { money?: string; traffic?: string }
}

const phases = ['preflight', 'checkin', 'delivery']
const pacific = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' })
const filename = /^(\d{4}-\d\d-\d\d)_(\d{13})_(preflight|checkin|delivery)_[a-f0-9]{64}\.json$/

function validDay(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}

function reference(name: string): Ref | undefined {
  const match = filename.exec(name)
  if (!match || !validDay(match[1])) return
  return { name, date: match[1], ms: Number(match[2]), phase: match[3] }
}

export function candidates(names: string[], now: Date): { refs: Ref[]; conflict: boolean } {
  const today = pacific.format(now)
  const ranks = new Map<string, Ref | null>()
  for (const name of new Set(names)) {
    const ref = reference(name)
    if (!ref || ref.date > today || ref.ms > now.getTime()) continue
    const key = [ref.date, ref.ms, ref.phase].join('_')
    ranks.set(key, ranks.has(key) ? null : ref)
  }
  const refs = [...ranks.values()].filter((r): r is Ref => r !== null)
  refs.sort((a, b) => b.date.localeCompare(a.date) || b.ms - a.ms ||
    phases.indexOf(b.phase) - phases.indexOf(a.phase))
  return { refs, conflict: ranks.size !== refs.length }
}

const thread = /^codex:\/\/threads\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export function isThreadUrl(url: string): boolean {
  return typeof url === 'string' && thread.test(url)
}

const sensitive = /token|auth|credential|password|session|secret|pwd|passcode|signature|key$|^sig$|^code$/i

export function isSafeHttps(url: string): boolean {
  if (typeof url !== 'string' || !/^https:\/\/[^/?#]/i.test(url) ||
      /[\s\\<>\x00-\x1f\x7f]/.test(url) || /%(?![\da-f]{2})/i.test(url)) return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
    let value = url.slice(8)
    for (let depth = 0; depth <= 4; depth++) {
      if (/https?:\/\/|[\\\x00-\x1f\x7f]/i.test(value) || value.split(/[/?#]/, 1)[0].includes('@')) return false
      const hash = value.indexOf('#')
      if (hash >= 0 && /(?:auth|pwd|passcode|sig|token|signature|secret|password|credential|key|session|code)=/i
        .test(value.slice(hash + 1).replace(/[\s+]/g, ''))) return false
      for (const segment of value.split(/[?&#;]/).slice(1)) {
        const key = segment.split('=', 1)[0].replace(/[\s+]/g, '')
        if (!/^authuser$/i.test(key) && sensitive.test(key)) return false
      }
      if (!/%[\da-f]{2}/i.test(value)) return true
      value = decodeURIComponent(value.replace(/%(?![\da-f]{2})/gi, '%25'))
    }
  } catch { return false }
  return false
}

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid edition')
}

function plain(value: unknown): asserts value is string {
  check(typeof value === 'string' && value.trim() && !/<[^>]+>|[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value))
  for (const match of value.matchAll(/https?:\/\/[^\s<>]+/gi)) check(isSafeHttps(match[0]))
}

function object(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
}

function fields(value: unknown, required: string, other = '') {
  object(value)
  const keys = required.split(' ').filter(Boolean)
  const allowed = new Set([...keys, ...other.split(' ').filter(Boolean)])
  check(Object.keys(value).every(key => allowed.has(key)))
  for (const key of keys) plain(value[key])
}

function list<T>(rows: T[], visit: (row: T) => void) {
  check(Array.isArray(rows))
  rows.forEach(visit)
}

function sourceUrl(url: string) {
  check(typeof url === 'string' && (isSafeHttps(url) || isThreadUrl(url)))
}

function links(row: { links: Link[] }) {
  list(row.links, link => {
    fields(link, 'label', 'url')
    sourceUrl(link.url)
  })
}

function validate(d: Edition, ref: Ref) {
  fields(d, 'date phase headline dek coverage familyNote asOf',
    'dailyUrl feature delivery events desk autofactories finance traffic dailyRecord placements display briefing stone')
  if ("stone" in d) {
    const s = d.stone
    check(s)
    fields(s,"","id label jpeg x y zoom")
    check(typeof s.id==="string" && /^GEM-\d{3}$/.test(s.id) && typeof s.label==="string" && /^[A-Za-z][A-Za-z -]{0,39}$/.test(s.label))
    check([s.x,s.y].every(n=>Number.isInteger(n)&&n>=0&&n<=100) && Number.isInteger(s.zoom)&&s.zoom>=2&&s.zoom<=12)
    check(typeof s.jpeg==="string" && s.jpeg.length<=400000 && /^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(s.jpeg))
    const raw=atob(s.jpeg)
    check(btoa(raw)===s.jpeg && raw.endsWith("\xff\xd9"))
  }
  const expected = reference(ref.name)
  check(expected && expected.date === ref.date && expected.phase === ref.phase && expected.ms === ref.ms)
  check(d.date === ref.date && d.phase === ref.phase && Date.parse(d.asOf) === ref.ms)
  check(/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(d.asOf)
    && validDay(d.asOf.slice(0, 10)))
  const issue = new Date(d.date)
  const sunday = issue.getUTCDay() === 0
  if (sunday) {
    check(d.phase === 'preflight' || d.phase === 'checkin')
    if (d.phase === 'preflight') issue.setUTCDate(issue.getUTCDate() - 1)
  }
  check(pacific.format(ref.ms) === issue.toISOString().slice(0, 10))
  if (d.dailyUrl != null) sourceUrl(d.dailyUrl)
  fields(d.feature, 'label title text', 'links image')
  links(d.feature)
  check(d.feature.image == null || d.feature.image === 'spinel')
  fields(d.delivery, d.dailyRecord ? '' : 'note', 'scans estimates')
  if (sunday) check(d.delivery.scans.length === 0)
  for (const rows of [d.delivery.scans, d.delivery.estimates]) list(rows, row => {
    fields(row, 'title stamp', 'url')
    sourceUrl(row.url)
  })
  list(d.events, event => {
    fields(event, 'owner title note', 'start end links')
    links(event)
    check(Number.isInteger(event.start) && Number.isInteger(event.end) &&
      event.start >= 0 && event.end <= 1440 && event.start <= event.end)
  })
  list(d.desk, story => {
    fields(story, 'label title text', 'links')
    links(story)
  })
  if (d.autofactories !== undefined) validateAutofactories(d.autofactories)
  validateReadouts(d)
  validateEditorial(d, sunday)
}

function validateAutofactories(groups: NonNullable<Edition['autofactories']>) {
  const boards = new Set<string>()
  const urls = new Set<string>()
  const task = /^https:\/\/[^/?#]+\/boards\/[a-z0-9]+(?:-[a-z0-9]+)*\/tasks\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
  list(groups, group => {
    fields(group, 'board', 'items')
    const name = group.board.trim().replace(/\s+/g, ' ').toLowerCase()
    check(!boards.has(name))
    boards.add(name)
    check(Array.isArray(group.items) && group.items.length >= 1 && group.items.length <= 5)
    list(group.items, item => {
      fields(item, 'kind text url')
      check(['resume', 'update', 'close'].includes(item.kind))
      check(isSafeHttps(item.url) && task.test(item.url))
      const href = new URL(item.url).href
      check(!urls.has(href))
      urls.add(href)
    })
  })
}

function validateReadouts(d: Edition) {
  if (d.finance !== null) {
    fields(d.finance, 'stamp', 'accounts')
    const names = new Set<string>()
    list(d.finance.accounts, account => {
      fields(account, 'name kind', 'cents')
      check(!names.has(account.name) && Number.isSafeInteger(account.cents) &&
        ['checking', 'savings', 'business', 'owed'].includes(account.kind))
      names.add(account.name)
    })
    const checking = d.finance.accounts.filter(a => a.kind === 'checking')
    check(checking.length <= 1 || !checking.some(a => /\bcombined\b/i.test(a.name)))
  }
  if (d.traffic !== null) {
    fields(d.traffic, 'through', 'sites')
    const cutoff = new Date(d.date)
    cutoff.setUTCDate(cutoff.getUTCDate() - (cutoff.getUTCDay() === 0 ? 2 : 1))
    check(d.traffic.through === cutoff.toISOString().slice(0, 10))
    list(d.traffic.sites, site => {
      fields(site, 'name domain', 'visitors')
      check(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(site.domain))
      list(site.visitors, n => check(Number.isSafeInteger(n) && n >= 0))
      check(site.visitors.length === 62)
    })
  }
  const notes = new Set(d.coverage.trim().split(/(?<=[.!?])\s+/))
  if (!d.finance?.accounts.length) check(notes.has('Preflight balances unavailable.') || notes.has('Balances unavailable.'))
  if (!d.traffic?.sites.length) check(notes.has('No complete 62-day Plausible histories available.') || notes.has('Traffic unavailable.'))
}

const sections: Section[] = ['attention', 'watch', 'news']
const emptyFamily = /^(none|no household updates|no family events reported)\.?$/i
const digest = /^[a-f0-9]{64}$/
const inlineUrls = (text: string) => text.match(/(?:https?:|codex:)\/\/[^\s<>]+/gi) ?? []

function validateEditorial(d: Edition, sunday: boolean) {
  const items = new Map<string, Item>()
  if ('dailyRecord' in d || 'placements' in d || 'display' in d) {
    const record = d.dailyRecord
    check(record)
    fields(record, 'date digest status', 'items')
    check(record.date === d.date && digest.test(record.digest) &&
      ['complete', 'partial', 'unverified', 'ledger_changed'].includes(record.status))
    const shipments = new Map<string, string>()
    list(record.items, item => {
      fields(item, 'id kind text', 'links')
      links(item)
      check(/^[a-f0-9]{64}(-[1-9][0-9]*)?$/.test(item.id) && !items.has(item.id))
      check(['today', 'delivery', 'estimate', 'tomorrow'].includes(item.kind) && !(sunday && item.kind === 'delivery'))
      items.set(item.id, item)
      if (item.kind === 'delivery' || item.kind === 'estimate') {
        for (const { url } of item.links) {
          check(!shipments.has(url) || shipments.get(url) === item.kind)
          shipments.set(url, item.kind)
        }
      }
    })
    check(items.size && !d.delivery.scans.length && !d.delivery.estimates.some(row => shipments.has(row.url)))
    if ('display' in d) {
      object(d.display)
      for (const [id, text] of Object.entries(d.display)) {
        const item = items.get(id)
        check(item)
        plain(text)
        check(JSON.stringify(inlineUrls(item.text)) === JSON.stringify(inlineUrls(text)))
      }
    }
    if ('placements' in d) {
      object(d.placements)
      const targets = new Map<string, string>([['feature', d.feature.text], ['family', d.familyNote]])
      d.events.forEach((event, i) => targets.set('event:' + i, event.note))
      d.desk.forEach((story, i) => targets.set('desk:' + i, story.text))
      for (const [id, target] of Object.entries(d.placements)) {
        const item = items.get(id)
        check(item?.kind === 'today' && typeof target === 'string')
        const copy = d.display?.[id] ?? item.text
        if (d.briefing && sections.some(section => section === target)) continue
        if (target === 'household') {
          check(!emptyFamily.test(copy.trim()))
          continue
        }
        if (target === 'family' && emptyFamily.test(copy.trim())) check(copy === d.familyNote)
        check(targets.get(target) === item.text)
        targets.delete(target)
      }
    }
  }
  if ('briefing' in d) {
    const brief = d.briefing
    check(brief)
    fields(brief, '', 'attention watch news money traffic')
    const seen = new Set<string>()
    const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
    for (const item of items.values()) {
      seen.add(normalize(item.text))
      seen.add(normalize(d.display?.[item.id] ?? item.text))
    }
    function unique(text: string) {
      const key = normalize(text)
      check(!seen.has(key))
      seen.add(key)
    }
    if (!Object.values(d.placements ?? {}).includes('family') && !emptyFamily.test(d.familyNote.trim())) unique(d.familyNote)
    for (const key of sections) {
      const rows = brief[key]
      if (rows !== undefined) list(rows, row => {
        fields(row, 'text', 'links')
        links(row)
        unique(row.text)
      })
    }
    if ('money' in brief) { plain(brief.money); check(d.finance?.accounts.length) }
    if ('traffic' in brief) { plain(brief.traffic); check(d.traffic?.sites.length) }
  }
}

export function parseEdition(raw: string, ref: Ref): Edition {
  try {
    const edition: Edition = JSON.parse(raw)
    validate(edition, ref)
    return edition
  } catch {
    // JSON and URL exceptions can include excerpts of the private edition.
    throw Error('Invalid edition')
  }
}
