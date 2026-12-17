import type { Edition } from './model'
import { Links } from './Links'
import './instruments.css'

type Props = { edition: Edition; open: (url: string) => void }
type Events = Edition['events']

function clock(minutes: number) {
  const hour = Math.floor(minutes / 60)
  return (hour % 12 || 12) + ':' + String(minutes % 60).padStart(2, '0') +
    (hour % 24 < 12 ? ' AM' : ' PM')
}

function range(start: number, end: number) {
  return clock(start) + (start === end ? '' : '–' + clock(end))
}

// Merge nested or overlapping calls before looking for the first free interval.
function firstGap(calls: Events) {
  let until = calls[0]?.end
  for (const call of calls.slice(1)) {
    if (call.start > until) return range(until, call.start)
    until = Math.max(until, call.end)
  }
}

// Identical rows may repeat. Only disambiguate within matching identities.
function rowKeys() {
  const seen = new Map<string, number>()
  return (...identity: unknown[]) => {
    const key = JSON.stringify(identity)
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return occurrence + ':' + key
  }
}

export function Timeline({ edition: { events, familyOwner }, open }: Props) {
  const eventKey = rowKeys()
  const sorted = [...events].sort((a, b) => a.start - b.start)
  const work = sorted.filter(e => e.owner !== familyOwner)
  const lanes: [string, Events][] = familyOwner
    ? [['Work', work], [familyOwner, sorted.filter(e => e.owner === familyOwner)]]
    : [['All events', sorted]]
  const gap = familyOwner && firstGap(work)
  const start = Math.floor(Math.min(480, sorted[0]?.start ?? 480) / 60) * 60
  const end = Math.ceil(sorted.reduce((m, e) => Math.max(m, e.end), 1080) / 60) * 60
  const pct = (n: number) => (100 * n / (end - start)) + '%'
  return <section className="ls-agenda">
    <h2>Today’s schedule</h2>
    <p>Pacific time · Select an event for details.</p>
    {lanes.map(([label, rows], lane) => <div key={!familyOwner ? 'all' : lane ? 'family:' + familyOwner : 'work'} className={lane ? 'ls-family-lane' : undefined}>
      <h3>{label}</h3>
      {!rows.length ? <p>No events reported.</p> :
        <div className="ls-hours" aria-hidden="true">
          {[0, 1, 2, 3, 4].map(i => <span key={i}>{clock(start + (end - start) * i / 4).replace(':00', '')}</span>)}
        </div>}
      {rows.map(event => <details key={eventKey(
        event.owner, event.start, event.end, event.title, event.note,
        event.links.map(link => [link.label, link.url])
      )}>
        <summary>
          <strong>{event.title}</strong>
          <span>{event.owner} · {range(event.start, event.end)} PT</span>
          <span aria-hidden="true" className="ls-interval">
            <i style={{ left: pct(event.start - start), width: pct(event.end - event.start) }} />
          </span>
        </summary>
        {event.note !== event.title && <p>{event.note}</p>}
        <Links links={event.links} open={open} />
      </details>)}
    </div>)}
    {gap && <p>Between calls · {gap}</p>}
  </section>
}

const day = 86400000
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const count = (n: number | bigint) => n.toLocaleString('en-US')

function Traffic({ date, traffic, briefing }: Edition) {
  const siteKey = rowKeys()
  const sunday = new Date(date).getUTCDay() === 0
  // UTC here represents calendar dates, independent of Pacific DST transitions.
  const last = new Date(Date.parse(date) - (sunday ? 2 : 1) * day)
  if (!traffic?.sites.length || traffic.through !== last.toISOString().slice(0, 10))
    return <p>Traffic unavailable for the last complete reporting day.</p>
  const label = (offset: number) => dateFormat.format(+last + offset * day)
  const week = -((last.getUTCDay() + 6) % 7)
  const month = 1 - last.getUTCDate()
  const priorMonthDays = new Date(+last + (month - 1) * day).getUTCDate()
  const periods = [['Week to date', week, 7], ['Month to date', month, priorMonthDays]] as const
  return <>
    {briefing?.traffic && <p>{briefing.traffic}</p>}
    <p>Daily visitors through {label(0)}. Weeks start Monday. Both periods cover the same number of days.</p>
    {traffic.sites.map(({ name, domain, visitors }) => {
      const key = siteKey(domain, name)
      if (visitors.length !== 62 || !visitors.every(n => Number.isSafeInteger(n) && n >= 0))
        return <p key={key}>{name} · Counts unavailable.</p>
      const recent = visitors.slice(-14)
      const peak = Math.max(1, ...recent)
      const comparisons = periods.map(([title, offset, distance]) => {
        const days = Math.min(1 - offset, distance)
        const values = [offset, offset - distance].map(from => ({
          dates: label(from) + ' – ' + label(from + days - 1),
          total: visitors.slice(61 + from, 61 + from + days).reduce((sum, n) => sum + BigInt(n), 0n)
        }))
        const [now, prior] = values.map(v => v.total)
        const change = prior === 0n ? '—' :
          (now > prior ? '+' : '') + (100 * Number(now - prior) / Number(prior)).toFixed(1) + '%'
        return { title, values, change }
      })
      return <details key={key}>
        <summary>
          <strong>{name} <small>{domain}</small></strong>
          <span className="ls-metrics">
            <span>{sunday ? 'Friday' : 'Yesterday'} <b>{count(visitors[61])}</b></span>
            <span>Last 14 days
              <span className="ls-bars" aria-hidden="true">
                {recent.map((n, i) => <i key={i} title={label(i - 13) + ' · ' + count(n)}
                  style={{ height: (100 * n / peak) + '%' }} />)}
              </span>
            </span>
            {comparisons.map(c => <span key={c.title}>{c.title} <b>{c.change}</b></span>)}
          </span>
        </summary>
        <table>
          <caption>{name} visitor comparisons</caption>
          <thead><tr><th scope="col">Visitors</th><th scope="col">This period</th><th scope="col">Prior period</th></tr></thead>
          <tbody>{comparisons.map(c => <tr key={c.title}>
            <th scope="row">{c.title}</th>
            {c.values.map(v => <td key={v.dates}>{count(v.total)}<small>{v.dates}</small></td>)}
          </tr>)}</tbody>
        </table>
        <dl className="ls-daily-counts">{recent.map((n, i) =>
          <div key={i}><dt>{label(i - 13)}</dt><dd>{count(n)}</dd></div>)}</dl>
      </details>
    })}
    <p>Each chart starts at zero with its own scale. Pink marks the latest day. Open a site for dates and counts. A dash means the prior total was zero.</p>
  </>
}

const groups = [
  ['Household cash available', ['checking']],
  ['Savings & business cash available', ['savings', 'business']],
  ['Credit cards · current owed', ['owed']]
] as const

function money(cents: bigint) {
  const value = cents < 0n ? -cents : cents
  return (cents < 0n ? '−$' : '$') + count(value / 100n) + '.' + String(value % 100n).padStart(2, '0')
}

export function Readouts({ edition }: Props) {
  const { finance, briefing } = edition
  return <div className="ls-instruments">
    <section id="ls-traffic">
      <h2>Plausible traffic</h2>
      <Traffic {...edition} />
    </section>
    <section id="ls-accounts">
      <h2>Account balances</h2>
      {briefing?.money && <p>{briefing.money}</p>}
      {!finance?.accounts.length ? <p>Balances unavailable.</p> : <>
        <p>{finance.stamp} · USD</p>
        {groups.map(([title, kinds]) => {
          const accounts = finance.accounts.filter(a => kinds.some(kind => kind === a.kind))
          return <div key={title}>
            <h3>{title}</h3>
            {!accounts.length ? <p>Unavailable</p> : <dl>
              {accounts.map(a => <div key={a.name}><dt>{a.name}</dt><dd>{money(BigInt(a.cents))}</dd></div>)}
              {kinds[0] === 'checking' && accounts.length > 1 && <div className="ls-subtotal">
                <dt>Household subtotal</dt><dd>{money(accounts.reduce((n, a) => n + BigInt(a.cents), 0n))}</dd>
              </div>}
            </dl>}
          </div>
        })}
      </>}
    </section>
  </div>
}
