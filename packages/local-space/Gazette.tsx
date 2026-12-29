import { useState } from 'react'
import { stoneFrame } from './stoneFrames'
import type { Edition, Item, Link } from './model'
import { Links } from './Links'
import { Readouts, Timeline } from './Instruments'
import './gazette.css'

type Props = {
  edition: Edition
  openDeliveries?: () => void
  art: { masthead?: string; spinel?: string }
  open: (url: string) => void
}
type Copy = { id?: string; text: string; links: Link[] }

const separator = ' · '

function actionFields(text: string) {
  const parts = text.split(separator)
  const status =
    parts[0] === 'Overdue' || parts[0] === 'Past target'
      ? parts.shift()
      : undefined
  const date = status ? parts.shift() : undefined
  const owner = parts.shift()
  const action = parts.join(separator)
  if (!owner?.trim() || !action.trim() || (status && !date?.trim())) return
  return { status, date, owner, action }
}

const actionLabels = {
  resume: 'Pick back up',
  update: 'New update',
  close: 'Ready to close',
}

function clock(minutes: number) {
  return (
    (Math.floor(minutes / 60) % 12 || 12) +
    ':' +
    String(minutes % 60).padStart(2, '0') +
    (minutes % 1440 < 720 ? ' AM' : ' PM')
  )
}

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

function extra(items: Item[], links: Link[]) {
  const used = new Set(items.flatMap((i) => i.links.map((l) => l.url)))
  return links.filter((l) => !used.has(l.url))
}

function empty(text: string) {
  return (
    !text.trim() ||
    /^(none|no household updates|no family events reported)\.?$/i.test(
      text.trim(),
    )
  )
}

function invoiceLines(body: string) {
  return body
    .split(
      /(?<=[;!?])\s+|(?<=\.)\s+(?=[A-Z$\d])|\n+|\s+·\s+(?=(?:overdue|paid|open|due|draft|past due)\b)/i,
    )
    .map((line, index) => (
      <span key={index} className="ls-invoice-line">
        {line.split(/(\b(?:overdue|past due)\b)/i).map((part, i) =>
          i % 2 ? (
            <strong className="ls-gold" key={i}>
              {part}
            </strong>
          ) : (
            part
          ),
        )}
      </span>
    ))
}

export function Gazette({ edition, art, open, openDeliveries }: Props) {
  const [failedPhoto, setFailedPhoto] = useState<string>()
  const stone = edition.stone?.jpeg === failedPhoto ? undefined : edition.stone
  const frame = stone && stoneFrame(stone.jpeg)
  const {
    date,
    asOf,
    events,
    feature,
    delivery,
    desk,
    autofactories = [],
    dailyRecord,
    briefing,
    display,
    placements,
    familyOwner,
  } = edition
  const day = new Date(date + 'T00:00:00Z')
  const pretty = day.toLocaleDateString('en-US', {
    dateStyle: 'full',
    timeZone: 'UTC',
  })
  const tomorrow = new Date(+day + 86400000).toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  })
  const stamp = new Date(asOf)
  const timeZone = 'America/Los_Angeles'
  const local = stamp.toLocaleTimeString('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const now =
    stamp.toLocaleDateString('sv-SE', { timeZone }) < date
      ? -1
      : Number(local.slice(0, 2)) * 60 + Number(local.slice(3))
  const groups = new Map<string, Item[]>()
  const rows = (key: string) => groups.get(key) ?? []
  const household: Copy[] = []
  const emptyHousehold: string[] = []
  for (const raw of dailyRecord?.items ?? []) {
    const item =
      display && Object.prototype.hasOwnProperty.call(display, raw.id)
        ? { ...raw, text: display[raw.id] }
        : raw
    const target =
      placements && Object.prototype.hasOwnProperty.call(placements, item.id)
        ? placements[item.id]
        : undefined
    const key =
      item.kind === 'today'
        ? (target ?? (briefing && !actionFields(item.text) ? 'attention' : 'today'))
        : item.kind
    if (!groups.has(key)) groups.set(key, [])
    rows(key).push(item)
    if (key === 'family' || key === 'household') {
      if (!empty(item.text)) household.push(item)
      else if (item.links.length) household.push({ ...item, text: '' })
      else emptyHousehold.push(item.id)
    }
  }
  const note = edition.familyNote.trim()
  if (
    !rows('family').length &&
    !empty(note) &&
    !household.some((i) => i.text.trim() === note) &&
    !events.some((e) => e.note.trim() === note || e.title.trim() === note)
  )
    household.push({ text: note, links: [] })

  // Placement indices refer to the publisher's order, even when calls arrive out of order.
  const schedule = events
    .map((original, index) => {
      const items = rows('event:' + index)
      const event = items.length
        ? {
            ...original,
            note: items.map((i) => i.text).join('\n\n'),
            links: [
              ...extra(items, original.links),
              ...items.flatMap((i) => i.links),
            ],
          }
        : original
      return { original, event, items, index }
    })
    .sort((a, b) => a.event.start - b.event.start)
  const calls = schedule.filter((c) => c.event.owner !== familyOwner)
  const next = briefing
    ? calls[0]
    : calls.find(({ event: e }) => e.end > now || e.start >= now)
  const prep = briefing ? calls.slice(1) : calls
  const sources = (links: Link[]) => <Links links={links} open={open} />
  function row(
    item: Copy,
    index: number,
    labels: string[] = [],
    invoice = false,
  ) {
    const body = prose(item.text, labels)
    return (
      <div key={index} className="ls-copy" data-daily-id={item.id}>
        {body && <p>{invoice ? invoiceLines(body) : body}</p>}
        {sources(item.links)}
      </div>
    )
  }
  function headingId(items: Item[], labels: string[]) {
    return items.find((i) => !i.links.length && !prose(i.text, labels))?.id
  }
  function story(
    items: Item[],
    fallback: Copy,
    labels: string[],
    invoice = false,
  ) {
    return items.length ? (
      <>
        {items.map((item, i) =>
          item.id === headingId(items, labels)
            ? null
            : row(item, i, labels, invoice),
        )}
        {sources(extra(items, fallback.links))}
      </>
    ) : (
      row(fallback, 0, labels, invoice)
    )
  }
  function eventLabels(e: Edition['events'][number]) {
    const start = clock(e.start)
    const range = e.start === e.end ? start : start + '–' + clock(e.end)
    return [e.title, range, start, e.title]
  }
  function notes({ original: e, items }: (typeof schedule)[number]) {
    return story(items, { text: e.note, links: e.links }, eventLabels(e))
  }
  const briefs = {
    attention: [...rows('attention'), ...(briefing?.attention ?? [])],
    watch: [...rows('watch'), ...(briefing?.watch ?? [])],
    news: [...rows('news'), ...(briefing?.news ?? [])],
    tomorrow: rows('tomorrow'),
    today: rows('today'),
    household,
  }
  const titles = {
    front: 'Today',
    timeline: 'Schedule',
    attention: 'Needs your attention',
    today: 'Today’s actions',
    calls: familyOwner ? 'Call prep' : 'Event prep',
    tomorrow: briefing ? 'Looking ahead' : 'Prep for ' + tomorrow,
    bench: feature.label.split(' · ')[0] || 'Feature',
    watch: 'I’ve got this',
    news: 'Worth knowing',
    household: 'Household updates',
    delivery: 'Delivery watch',
    traffic: 'Site traffic',
    accounts: 'Account balances',
    business: 'Business',
    ...(autofactories.length ? { autofactories: 'Autofactories' } : {}),
  }
  function labeledRow(item: Copy, index: number) {
    const [label, ...rest] = item.text.split(separator)
    const body = rest.join(separator)
    if (!label.trim() || !body.trim()) return row(item, index)
    return (
      <div key={index} className="ls-copy" data-daily-id={item.id}>
        <p><strong className="ls-lead">{label}</strong> {body}</p>
        {sources(item.links)}
      </div>
    )
  }
  function actions(items: Copy[]) {
    const parsed = items.map(item => ({ item, fields: actionFields(item.text) }))
    const dated = parsed.some(entry => entry.fields?.status)
    return ['Overdue', 'Past target', undefined].map(status => {
      const group = parsed.filter(entry => entry.fields?.status === status)
      if (!group.length) return null
      if (!group.some(entry => entry.fields))
        return group.map(({ item }, i) => row(item, i))
      return (
        <table
          key={status ?? 'today'}
          className="ls-actions"
          aria-label={status || dated ? undefined : titles.today}
        >
          {(status || dated) && <caption>{status ?? 'Other actions'}</caption>}
          <thead>
            <tr>
              {status && <th scope="col">Date</th>}
              <th scope="col">Owner</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {group.map(({ item, fields }, i) => (
              <tr key={i} data-daily-id={item.id}>
                {fields?.date && <td>{fields.date}</td>}
                {fields && <th scope="row">{fields.owner}</th>}
                <td colSpan={fields ? 1 : 2}>
                  {fields?.action ?? item.text}
                  {sources(item.links)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )
    })
  }
  function brief(key: keyof typeof briefs) {
    const items = briefs[key]
    return items.length ? (
      <section id={'ls-' + key} tabIndex={-1} className="ls-column-story">
        <h2>{titles[key]}</h2>
        {key === 'today' ? actions(items) : key === 'attention' ? (
          <ol className="ls-decisions">
            {items.map((item, i) => (
              <li key={i}>
                <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                {labeledRow(item, i)}
              </li>
            ))}
          </ol>
        ) : items.map(labeledRow)}
      </section>
    ) : null
  }
  const shipments = (list: typeof delivery.scans) =>
    list.map(({ title, url, stamp }, i) => (
      <div key={i} className="ls-copy">
        {sources([{ label: title, url }])} <small>{stamp}</small>
      </div>
    ))
  return (
    <article
      className="ls-gazette"
      aria-label={pretty + ' edition'}
      data-date={date}
    >
      <header className={frame ? 'ls-mast ls-mast-framed' : 'ls-mast'}>
        {stone ? (
          <div
            className="ls-stone"
            style={frame && { backgroundImage: frame.glow }}
          >
            <img
              key={stone.jpeg}
              alt={stone.label + ' · ' + stone.id}
              src={'data:image/jpeg;base64,' + stone.jpeg}
              onError={() => setFailedPhoto(stone.jpeg)}
              style={frame ? {
                width: frame.width,
                transform: frame.transform,
                clipPath: frame.clipPath,
                filter: frame.filter,
              } : {
                width: stone.zoom * 100 + '%',
                transform: 'translate(-' + stone.x + '%,-' + stone.y + '%)',
              }}
            />
            {frame && <span className="ls-stone-label" aria-hidden="true">{stone.label}</span>}
          </div>
        ) : art.masthead && (
          <img
            key={art.masthead}
            onError={(e) => { e.currentTarget.hidden = true }}
            src={art.masthead}
            alt=""
          />
        )}
        <div>
          <p className="ls-flag">Morning briefing</p>
          <h1>Today’s Telemetry</h1>
        </div>
        <time dateTime={date}>{pretty}</time>
      </header>
      <nav aria-label="In this edition">
        {Object.entries(titles).map(([key, title]) => {
          if (
            (key === 'calls' && !prep.length) ||
            (key in briefs && !briefs[key as keyof typeof briefs].length)
          )
            return null
          return (
            <button
              type="button"
              key={key}
              onClick={(e) => {
                const target = e.currentTarget
                  .closest('article')
                  ?.querySelector<HTMLElement>('#ls-' + key)
                if (target) {
                  target.tabIndex = -1
                  target.focus({ preventScroll: true })
                  target.scrollIntoView?.({ block: 'start' })
                }
              }}
            >
              {title}
            </button>
          )
        })}
        {edition.dailyUrl &&
          sources([{ label: 'Open Daily', url: edition.dailyUrl }])}
      </nav>
      <div className="ls-spread">
        <div>
          <header id="ls-front" tabIndex={-1}>
            {briefing && now >= 720 && (
              <p className="ls-flag">Morning edition · Revised</p>
            )}
            <h2>{edition.headline}</h2>
            {next && (
              <>
                <div className="ls-first">
                  <div>
                    {clock(next.event.start).split(' ')[0]}{' '}
                    <small>{clock(next.event.start).slice(-2)}</small>
                  </div>
                  <div>
                    <p className="ls-flag">
                      {briefing
                        ? familyOwner
                          ? 'First call'
                          : 'First event'
                        : next.event.start <= now && next.event.end > now
                          ? 'Underway at update'
                          : 'Up next'}{' '}
                      · {next.event.owner}
                    </p>
                    <h3
                      data-daily-id={
                        briefing
                          ? headingId(next.items, eventLabels(next.event))
                          : undefined
                      }
                    >
                      {next.event.title}
                    </h3>
                  </div>
                </div>
                {briefing
                  ? notes(next)
                  : sources(extra(next.items, next.original.links))}
              </>
            )}
            {edition.dek.split(/\r?\n(?:[ \t]*\r?\n)+/).map((p, i) => (
              <p className="ls-dek" key={i}>
                {p}
              </p>
            ))}
          </header>
          <div id="ls-timeline" tabIndex={-1}>
            {briefing && !schedule.length ? (
              <p className="ls-quiet">No meetings today</p>
            ) : (
              <Timeline
                edition={{ ...edition, events: schedule.map((c) => c.event) }}
                open={open}
              />
            )}
            {schedule
              .filter((c) => c.event.owner === familyOwner)
              .flatMap((c) => c.items)
              .map((item, i) => row(item, i))}
          </div>
          {brief('attention')}
          {brief('today')}
          {prep.length > 0 && (
            <section id="ls-calls" tabIndex={-1} className="ls-column-story">
              <h2>{titles.calls}</h2>
              {prep.map((c) => (
                <article key={c.index} className="ls-prep">
                  <div>
                    {clock(c.event.start)}
                    {c.event.end !== c.event.start && (
                      <small>to {clock(c.event.end)}</small>
                    )}
                  </div>
                  <div>
                    <p className="ls-flag">{c.event.owner}</p>
                    <h3
                      data-daily-id={headingId(c.items, eventLabels(c.event))}
                    >
                      {c.event.title}
                    </h3>
                    {notes(c)}
                  </div>
                </article>
              ))}
            </section>
          )}
          {brief('tomorrow')}
        </div>
        <div>
          <section id="ls-bench" tabIndex={-1}>
            {prose(feature.label, [feature.title]) && (
              <p className="ls-flag">{feature.label}</p>
            )}
            {feature.image === 'spinel' && art.spinel && (
              <img
                onLoad={(e) => {
                  e.currentTarget.hidden = false
                }}
                onError={(e) => {
                  e.currentTarget.hidden = true
                }}
                src={art.spinel}
                alt="Blue spinel before setting"
              />
            )}
            <h2
              data-daily-id={headingId(rows('feature'), [
                feature.label,
                feature.title,
              ])}
            >
              {feature.title}
            </h2>
            {story(rows('feature'), feature, [feature.label, feature.title])}
          </section>
          {brief('watch')}
          {brief('news')}
          {brief('household')}
          {emptyHousehold.map(id => <span key={id} hidden data-daily-id={id} />)}
          <section id="ls-delivery" tabIndex={-1} className="ls-column-story">
            <p className="ls-flag ls-gold">Delivery watch</p>
            <h2>
              {rows('delivery').length || delivery.scans.length
                ? 'Out for delivery'
                : 'No active carrier scans'}
            </h2>
            {dailyRecord
              ? rows('delivery').map(labeledRow)
              : shipments(delivery.scans)}
            {!dailyRecord && delivery.note && <p>{delivery.note}</p>}
            {(rows('estimate').length > 0 || delivery.estimates.length > 0) && (
              <h3 className="ls-flag">
                {briefing ? 'Awaiting confirmation' : 'Estimate only'}
              </h3>
            )}
            {rows('estimate').map(labeledRow)}
            {shipments(delivery.estimates)}
            {openDeliveries && (
              <p><button type="button" className="ls-source" onClick={openDeliveries}>
                Open Deliveries in Slate
              </button></p>
            )}
          </section>
        </div>
      </div>
      <Readouts edition={edition} open={open} />
      <section id="ls-business" tabIndex={-1} className="ls-column-story">
        <h2>Business</h2>
        <div className="ls-desk">
          {desk.length === 0 && <p>No business updates.</p>}
          {desk.map((item, i) => (
            <article key={i}>
              <header>
                {prose(item.label, [item.title]) &&
                  !item.title
                    .toLowerCase()
                    .startsWith(item.label.toLowerCase() + ' ') && (
                    <p className="ls-flag">{item.label}</p>
                  )}
                <h3
                  data-daily-id={headingId(rows('desk:' + i), [
                    item.label,
                    item.title,
                  ])}
                >
                  {item.title}
                </h3>
              </header>
              <div>
                {story(
                  rows('desk:' + i),
                  item,
                  [item.label, item.title],
                  /\bstripe\b/i.test(item.label + ' ' + item.title),
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      {autofactories.length > 0 && (
        <section id="ls-autofactories" tabIndex={-1} className="ls-column-story">
          <h2>{titles.autofactories}</h2>
          <div className="ls-desk">
            {autofactories.map(({ board, items }) => (
              <article key={board}>
                <h3>{board}</h3>
                {items.map(({ kind, text, url }) => (
                  <div className="ls-task" key={url}>
                    <small>{actionLabels[kind]}</small>
                    {sources([{ label: text, url }])}
                  </div>
                ))}
              </article>
            ))}
          </div>
        </section>
      )}
    </article>
  )
}
