import { fireEvent, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Timeline, Readouts } from './Instruments'
import type { Edition } from './model'

const base: Edition = {
  date: '2025-04-01', phase: 'delivery', asOf: '', headline: '', dek: '',
  feature: { title: '', text: '', label: '', links: [] }, desk: [], coverage: '',
  delivery: { scans: [], estimates: [] }, events: [], familyNote: '', finance: null, traffic: null
}

it('shares the axis across lanes and finds the first real gap after nested and adjacent calls', () => {
  const open = vi.fn()
  const event = (start: number, end: number, owner = 'Team') => ({
    start, end, owner, title: 'Review ' + start, note: 'Agenda ' + start,
    links: [{ label: 'Notes ' + start, url: 'https://example.org/notes' }]
  })
  const events = [event(780, 800), event(600, 600, 'Home'), event(540, 660), event(600, 630), event(660, 720)]
  const ui = render(<Timeline edition={{ ...base, familyOwner: 'Home', events }} open={open} />)
  ui.getByText('Between calls · 12:00 PM–1:00 PM')
  const bars = ui.container.querySelectorAll<HTMLElement>('.ls-interval i')
  expect(bars).toHaveLength(5)
  expect(bars[1].style.left).toBe(bars[4].style.left)
  expect(bars[4].style.width).toBe('0%')
  fireEvent.click(ui.getByText('Review 540'))
  expect(ui.getByText('Agenda 540').closest('details')?.open).toBe(true)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(ui.getByText('Notes 540'))
  expect(open).toHaveBeenCalledWith('https://example.org/notes')
})

const traffic = (through: string, visitors = Array(62).fill(1)) => ({
  through, sites: [{ name: 'Demo', domain: 'example.org', visitors }]
})

it('compares the first 28 days of March to February while retaining the latest chart point', () => {
  const visitors = Array(62).fill(1)
  visitors[61] = 11
  const ui = render(<Readouts edition={{ ...base, traffic: traffic('2025-03-31', visitors) }} open={vi.fn()} />)
  fireEvent.click(ui.getByText('Demo'))
  ui.getByRole('table', { name: 'Demo visitor comparisons' })
  expect(ui.getByText('Mar 1 – Mar 28').parentElement?.textContent).toMatch(/^28/)
  ui.getByText('Feb 1 – Feb 28')
  ui.getByText('+1000.0%')
  ui.getByText('0.0%')
  expect(ui.container.querySelectorAll('.ls-bars i')).toHaveLength(14)
  expect(ui.container.querySelectorAll('dt')).toHaveLength(14)
})

it('uses Friday on Sunday and distinguishes zero counts from absent history', () => {
  const edition = { ...base, date: '2025-03-09', traffic: traffic('2025-03-07', Array(62).fill(0)) }
  const ui = render(<Readouts edition={edition} open={vi.fn()} />)
  ui.getByText('Friday')
  ui.getByText('Mar 3 – Mar 7')
  expect(ui.getAllByText('—')).toHaveLength(2)
  ui.rerender(<Readouts edition={{ ...edition, traffic: traffic('2025-03-08') }} open={vi.fn()} />)
  ui.getByText(/Traffic unavailable/)
})

it('preserves zero and signed cents and excludes owed balances from cash', () => {
  const finance = { stamp: 'At dawn', accounts: [
    { kind: 'checking', name: 'First', cents: 0 }, { kind: 'checking', name: 'Second', cents: -5 },
    { kind: 'owed', name: 'Card', cents: 900 }
  ] }
  const ui = render(<Readouts edition={{ ...base, finance }} open={vi.fn()} />)
  ui.getByText('$0.00')
  ui.getByText('$9.00')
  expect(ui.getByText('Household subtotal').nextElementSibling?.textContent).toBe('−$0.05')
})

it('never redirects a focused source on regroup, reorder or link replacement', () => {
  const open = vi.fn()
  const event = (owner: string) => ({
    start: 540, end: 600, owner, title: owner, note: 'Agenda',
    links: [{ label: owner + ' source', url: 'https://example.org/' + owner }]
  })
  const team = event('Team')
  const home = event('Home')
  const view = (events: Edition['events'], familyOwner?: string) =>
    <Timeline edition={{ ...base, events, familyOwner }} open={open} />
  const ui = render(view([home, team], 'Home'))
  fireEvent.click(ui.getByText('Team'))
  const original = ui.getByText('Team source')
  original.focus()
  expect(document.activeElement).toBe(original)
  ui.rerender(view([home, team]))
  expect(original.isConnected).toBe(false)
  expect(ui.getByText('Home').closest('details')?.open).toBe(false)
  fireEvent.click(ui.getByText('Team'))
  const source = ui.getByText('Team source')
  source.focus()
  ui.rerender(view([team, home]))
  expect(ui.getByText('Team source')).toBe(source)
  expect(source.closest('details')?.open).toBe(true)
  fireEvent.click(source)
  expect(open).toHaveBeenCalledWith(team.links[0].url)
  source.focus()
  ui.rerender(view([{ ...team, links: [{ label: 'Team source', url: 'https://example.org/new' }] }, home]))
  expect(source.isConnected).toBe(false)
  expect(ui.getByText('Team source').closest('details')?.open).toBe(false)
})
