import { render, fireEvent, within } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { stoneFrame } from './stoneFrames'
import { Gazette } from './Gazette'
import type { Edition } from './model'

vi.mock('./stoneFrames', () => ({ stoneFrame: vi.fn() }))

const link = { label: 'Read notes', url: 'https://example.org/notes' }
const event = {
  owner: 'Studio',
  title: 'Review',
  start: 600,
  end: 630,
  note: 'Old prep',
  links: [link],
}
const base: Edition = {
  date: '2026-01-05',
  phase: 'delivery',
  asOf: '2026-01-05T17:00:00Z',
  headline: 'Hello',
  dek: 'Lead copy',
  familyOwner: 'Home',
  familyNote: 'None',
  events: [],
  feature: {
    title: 'Bench',
    label: 'Feature',
    text: 'Feature copy',
    links: [],
    image: 'spinel',
  },
  delivery: { scans: [], estimates: [] },
  desk: [],
  coverage: 'Partial',
  finance: null,
  traffic: null,
}
it('places each edited item once, resolves event indices before sort and keeps evidence distinct', () => {
  const join = { label: 'Join', url: 'https://example.org/room' }
  const items = [
    'later',
    'early',
    'family',
    'house',
    'scan',
    'eta',
    'next',
    'feature',
    'desk',
    'action',
  ].map((id, i) => ({
    id,
    kind:
      (
        { scan: 'delivery', eta: 'estimate', next: 'tomorrow' } as Record<
          string,
          string
        >
      )[id] ?? 'today',
    text: i === 0 ? 'Old prep' : 'Report ' + id,
    links: i === 0 ? [join] : [],
  }))
  const edition: Edition = {
    ...base,
    briefing: { news: [{ text: 'Supplement', links: [] }] },
    events: [
      { ...event, links: [join] },
      { ...event, title: 'Standup', start: 540, end: 560, links: [] },
      { ...event, owner: 'Home', title: 'Bus', start: 510, links: [] },
    ],
    desk: [
      { label: 'Stripe', title: 'Invoices', text: 'Report desk', links: [] },
    ],
    dailyRecord: {
      date: base.date,
      digest: 'a'.repeat(64),
      items,
      status: 'complete',
    },
    placements: {
      later: 'event:0',
      early: 'event:1',
      family: 'family',
      house: 'household',
      feature: 'feature',
      desk: 'desk:0',
    },
    display: { later: 'New prep', desk: 'Paid. Past due.' },
  }
  const open = vi.fn()
  const { container, getByText, getByRole } = render(
    <Gazette edition={edition} art={{}} open={open} />,
  )
  const section = (id: string) =>
    container.querySelector<HTMLElement>('#ls-' + id)!
  expect(
    Array.from(container.querySelectorAll('[data-daily-id]'), (n) =>
      n.getAttribute('data-daily-id'),
    ).sort(),
  ).toEqual(items.map((i) => i.id).sort())
  expect(section('front').textContent).toContain('Standup')
  expect(section('front').textContent).toContain('Report early')
  expect(section('calls').textContent).toContain('New prep')
  expect(section('timeline').textContent).toContain('New prep')
  expect(section('household').nextElementSibling).toBe(section('delivery'))
  expect(section('delivery').textContent).toMatch(
    /Out for delivery.*Report scan.*Awaiting confirmation.*Report eta/,
  )
  expect(section('business').querySelector('article > header h3')?.textContent).toBe('Invoices')
  expect(section('business').querySelectorAll('.ls-invoice-line')).toHaveLength(
    2,
  )
  expect(section('attention').textContent).toContain('Report action')
  getByText('Supplement')
  const inline = within(section('calls')).getByRole('button', { name: 'Join' })
  const details = section('timeline').querySelectorAll('details')
  const review = Array.from(details).find(d => d.querySelector('summary')?.textContent?.includes(event.title))!
  fireEvent.click(review.querySelector('summary')!)
  const disclosed = within(review).getByRole('button', { name: 'Join' })
  fireEvent.click(inline)
  fireEvent.click(disclosed)
  expect(open.mock.calls).toEqual([[join.url], [join.url]])
  fireEvent.click(getByRole('button', { name: 'Call prep' }))
  expect(document.activeElement).toBe(section('calls'))
  expect(event.note).toBe('Old prep')
})
it('omits vacant sections, suppresses repeated family notes and hides failed art', () => {
  const { container, getByAltText, rerender } = render(
    <Gazette
      edition={{
        ...base,
        events: [{ ...event, owner: 'Home' }],
        familyNote: event.note,
      }}
      art={{ spinel: 'data:image/jpeg;base64,AA==' }}
      open={vi.fn()}
    />,
  )
  expect(
    container.querySelector(
      '#ls-household,#ls-watch,#ls-calls,#ls-news,#ls-attention',
    ),
  ).toBeNull()
  const img = getByAltText(/spinel/)
  fireEvent.error(img)
  expect(img.hidden).toBe(true)
  rerender(
    <Gazette
      edition={{
        ...base,
        familyNote: 'Gate repair',
        delivery: {
          scans: [],
          estimates: [{ title: 'Box', stamp: 'Expected', url: link.url }],
        },
      }}
      art={{}}
      open={vi.fn()}
    />,
  )
  expect(container.querySelector('#ls-household')?.textContent).toContain(
    'Gate repair',
  )
  expect(container.querySelector('#ls-delivery')?.textContent).toContain(
    'Estimate only',
  )
})
it('uses neutral event labels without a family role and marks a title-only item on its heading', () => {
  const edition: Edition = {
    ...base,
    familyOwner: undefined,
    briefing: {},
    events: [{ ...event, title: 'Pickup', note: 'Pickup', links: [] }, event],
    dailyRecord: {
      date: base.date,
      digest: 'a'.repeat(64),
      status: 'partial',
      items: [{ id: 'point', kind: 'today', text: 'Pickup', links: [] }],
    },
    placements: { point: 'event:0' },
  }
  const { container } = render(
    <Gazette edition={edition} art={{}} open={vi.fn()} />,
  )
  expect(container.querySelector('#ls-front')?.textContent).toContain(
    'First event',
  )
  expect(container.querySelector('#ls-calls h2')?.textContent).toBe(
    'Event prep',
  )
  expect(container.querySelectorAll('[data-daily-id]')).toHaveLength(1)
  expect(
    container.querySelector('h3[data-daily-id="point"]')?.textContent,
  ).toBe('Pickup')
})
it.each(['complete', 'partial', 'unverified', 'ledger_changed', undefined])(
  'omits the audit footer for daily record status %s',
  (status) => {
    const edition: Edition = {
      ...base,
      coverage: 'Source audit marker',
      dailyRecord: status
        ? { date: base.date, digest: 'a'.repeat(64), status, items: [] }
        : undefined,
    }
    const { container } = render(
      <Gazette edition={edition} art={{}} open={vi.fn()} />,
    )
    expect(container.querySelector('#ls-business > details')).toBeNull()
    expect(container.textContent).not.toContain(edition.coverage)
    expect(container.textContent).not.toMatch(
      /What I couldn’t verify|Sources and last checks|Provisional|Task list changed since this edition|Some sources unavailable|Changes unverified|Daily coverage unavailable/i,
    )
  },
)
it('keeps a point event at update time upcoming with its join link in the legacy lead', () => {
  const { container } = render(
    <Gazette
      edition={{ ...base, events: [{ ...event, start: 540, end: 540 }] }}
      art={{}}
      open={vi.fn()}
    />,
  )
  expect(container.querySelector('#ls-front')?.textContent).toMatch(
    /Up next.*Read notes/,
  )
})
it('uses the dated stone in place of the fallback and resets for old editions',()=>{
 const stone={id:'GEM-123',label:'Topaz',jpeg:'/9j//9k=',x:50,y:40,zoom:3}
 const show=(edition: Edition)=><Gazette edition={edition} art={{masthead:'default.webp'}} open={vi.fn()}/>
 const {container,rerender}=render(show({...base,stone}))
 const img=()=>container.querySelector('.ls-mast img')!
 expect(img().getAttribute('src')).toBe('data:image/jpeg;base64,'+stone.jpeg)
 expect(img().getAttribute('alt')).toContain(stone.id)
 fireEvent.error(img())
 expect(img().getAttribute('src')).toBe('default.webp')
 rerender(show(base))
 expect(img().getAttribute('src')).toBe('default.webp')
})

it('frames only recognized photos and clears the silhouette after a decode error', () => {
  const stone = { id: 'GEM-123', label: 'Topaz', jpeg: 'AAAA', x: 45, y: 30, zoom: 3 }
  const frame = {
    width: '244px',
    transform: 'translate(-45%, -50%)',
    clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
    glow: 'radial-gradient(plum, transparent)',
    filter: 'brightness(1.2)',
  }
  vi.mocked(stoneFrame).mockImplementation(jpeg => jpeg === stone.jpeg ? frame : undefined)
  const show = (jpeg: string) => (
    <Gazette edition={{ ...base, stone: { ...stone, jpeg } }} art={{ masthead: 'default.webp' }} open={vi.fn()} />
  )
  const { container, rerender } = render(show(stone.jpeg))
  const img = () => container.querySelector<HTMLImageElement>('.ls-mast img')!
  expect(container.querySelector('.ls-mast-framed .ls-stone')).toBe(img().parentElement)
  expect(img().parentElement?.style.backgroundImage).toBe(frame.glow)
  const label = () => container.querySelector('.ls-stone-label')
  expect(label()?.textContent).toBe(stone.label)
  expect(label()?.getAttribute('aria-hidden')).toBe('true')
  expect(img().alt).toBe(stone.label + ' · ' + stone.id)
  expect(img().style.filter).toBe(frame.filter)
  expect(img().style.width).toBe(frame.width)
  expect(img().style.transform).toBe(frame.transform)
  expect(img().style.clipPath).toBe(frame.clipPath)
  rerender(<Gazette edition={base} art={{ masthead: 'default.webp' }} open={vi.fn()} />)
  expect(label()).toBeNull()
  rerender(show(stone.jpeg))
  expect(label()?.textContent).toBe(stone.label)
  fireEvent.error(img())
  expect(container.querySelector('.ls-mast-framed, .ls-stone')).toBeNull()
  expect(img().getAttribute('src')).toBe('default.webp')
  expect(label()).toBeNull()
  expect(img().alt).toBe('')
  fireEvent.error(img())
  expect(img().hidden).toBe(true)
  rerender(show('BBBB'))
  expect(img().hidden).toBe(false)
  expect(img().style.width).toBe('300%')
  expect(img().style.transform).toBe('translate(-45%,-30%)')
  expect(img().style.clipPath).toBe('')
  expect(img().parentElement?.style.backgroundImage).toBe('')
  expect(img().style.filter).toBe('')
  expect(label()).toBeNull()
})

it('opens Slate from an empty delivery section only on click when available', () => {
  const openDeliveries = vi.fn()
  const open = vi.fn()
  const props = { edition: base, art: {}, open }
  const view = render(<Gazette {...props} />)
  const section = within(view.container.querySelector<HTMLElement>('#ls-delivery')!)
  expect(section.queryByText('Open Deliveries in Slate')).toBeNull()
  view.rerender(<Gazette {...props} openDeliveries={openDeliveries} />)
  expect(openDeliveries).not.toHaveBeenCalled()
  fireEvent.click(section.getByRole('button', {name: 'Open Deliveries in Slate'}))
  expect(openDeliveries).toHaveBeenCalledOnce()
  expect(open).not.toHaveBeenCalled()
})

it('shows Autofactories only with tasks and opens each action through Workshop', () => {
  const open = vi.fn()
  const reader = (autofactories?: Edition['autofactories']) => (
    <Gazette edition={{ ...base, autofactories }} art={{}} open={open} />
  )
  const view = render(reader())
  expect(view.queryByText('Autofactories')).toBeNull()
  view.rerender(reader([]))
  expect(view.queryByText('Autofactories')).toBeNull()
  const items = (['resume', 'update', 'close'] as const).map((kind, index) => ({
    kind,
    text: 'Review sample ' + index,
    url: 'https://example.org/boards/test/tasks/abcdef01-2345-4678-9012-00000000000' + index,
  }))
  view.rerender(reader([{ board: 'Test Board', items }]))
  const section = view.getByRole('heading', { name: 'Autofactories' }).parentElement!
  expect(section.previousElementSibling?.id).toBe('ls-business')
  fireEvent.click(view.getByRole('button', { name: 'Autofactories' }))
  expect(document.activeElement).toBe(section)
  expect(within(section).getByRole('heading', { name: 'Test Board' })).toBeTruthy()
  const actions = within(section).getAllByRole('button')
  expect(actions).toHaveLength(3)
  actions.forEach((action, i) => {
    expect(action.textContent).toBe(items[i].text)
    expect(action.closest('.ls-task')?.textContent).toContain(
      ['Pick back up', 'New update', 'Ready to close'][i],
    )
    fireEvent.click(action)
  })
  expect(open.mock.calls).toEqual(items.map(({ url }) => [url]))
})

it('keeps Schedule navigable on a quiet briefing and restores lanes for events and legacy editions', () => {
  const show = (edition: Edition) => <Gazette edition={edition} art={{}} open={vi.fn()} />
  const view = render(show({ ...base, briefing: {} }))
  const schedule = view.container.querySelector('#ls-timeline')!
  expect(schedule.textContent).toBe('No meetings today')
  expect(schedule.querySelector('.ls-agenda')).toBeNull()
  fireEvent.click(view.getByRole('button', { name: 'Schedule' }))
  expect(document.activeElement).toBe(schedule)
  view.rerender(show({ ...base, briefing: {}, events: [event] }))
  expect(schedule.querySelector('summary')?.textContent).toContain(event.title)
  view.rerender(show(base))
  expect(schedule.querySelector('.ls-agenda')).toBeTruthy()
})

it('numbers decisions and groups only explicitly dated statuses, preserving every row and source', () => {
  const display = {
    decision: 'Review · Choose a date',
    target: 'Past target · Jan 4 · Studio · Check draft',
    task: 'Team · Prepare copy · Include credits',
    late: 'Overdue · Jan 3 · Editor · Send notes',
    legacy: 'Follow up next week.',
    watch: 'Monitor · Verify later',
    news: 'Report · Ready',
    home: 'Repair · Confirm time',
    delivery: '2–4 PM · Parcel',
    estimate: 'Friday · Supplies',
  }
  const items = Object.keys(display).map(id => ({
    id,
    kind: ['delivery', 'estimate'].includes(id) ? id : 'today',
    text: 'Original ' + id,
    links: [{ label: 'Source ' + id, url: 'https://example.org/' + id }],
  }))
  const edition: Edition = {
    ...base,
    briefing: {},
    dailyRecord: { date: base.date, digest: 'a'.repeat(64), status: 'complete', items },
    placements: { decision: 'attention', watch: 'watch', news: 'news', home: 'household' },
    display,
  }
  const open = vi.fn()
  const view = render(<Gazette edition={edition} art={{}} open={open} />)
  const find = (selector: string) => view.container.querySelector<HTMLElement>(selector)!
  expect(find('#ls-attention li').textContent).toContain('01Review')
  expect(find('#ls-attention li + li').textContent).toContain('02Follow up next week.')
  const actions = within(find('#ls-today'))
  expect(actions.getAllByRole('table').map(table => table.querySelector('caption')?.textContent))
    .toEqual(['Overdue', 'Past target', 'Other actions'])
  expect(actions.getAllByText('Today’s actions')).toHaveLength(1)
  expect(actions.getByRole('table', { name: 'Other actions' })).toBeTruthy()
  expect(actions.getByRole('table', { name: 'Overdue' }).textContent).toContain('Jan 3EditorSend notes')
  expect(actions.getByRole('table', { name: 'Past target' }).textContent).toContain('Jan 4StudioCheck draft')
  expect(actions.getByRole('cell', { name: /Prepare copy · Include credits/ })).toBeTruthy()
  for (const id of ['watch', 'news', 'home', 'delivery', 'estimate'] as const) {
    expect(find(`[data-daily-id="${id}"] strong`).textContent).toBe(display[id].split(' · ')[0])
  }
  expect(view.container.querySelectorAll('[data-daily-id]')).toHaveLength(items.length)
  for (const { id, links: [source] } of items) {
    const button = view.getByRole('button', { name: source.label })
    expect(button.closest('[data-daily-id]')?.getAttribute('data-daily-id')).toBe(id)
    fireEvent.click(button)
    expect(open).toHaveBeenLastCalledWith(source.url)
  }
})

it('leaves legacy text intact alongside structured actions without inferring a deadline', () => {
  const items = ['Past target · Unconfirmed', 'Plain copy', 'Studio · Review'].map((text, i) => ({
    id: 'item' + i, text, kind: 'today', links: [],
  }))
  const edition: Edition = {
    ...base,
    dailyRecord: { date: base.date, digest: 'a'.repeat(64), status: 'partial', items },
  }
  const view = render(<Gazette edition={edition} art={{}} open={vi.fn()} />)
  expect(view.getAllByRole('table')).toHaveLength(1)
  expect(view.getByText('Past target · Unconfirmed')).toBeTruthy()
  expect(view.getByText('Plain copy')).toBeTruthy()
})
