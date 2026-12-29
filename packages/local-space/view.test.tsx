import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openSource } from './bridge'
import { WorkshopToolView } from './view'
import type { Edition } from './model'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('./Gazette', () => ({
  Gazette: ({ edition }: { edition: Edition }) => <article>{edition.headline}</article>,
}))

function issue(date: string, headline: string, hour = '12') {
  const asOf = date + 'T' + hour + ':00:00-08:00'
  const name = [date, Date.parse(asOf), 'delivery', 'a'.repeat(64)].join('_') + '.json'
  const raw = JSON.stringify({
    date, headline, asOf, phase: 'delivery', dek: 'Overview', familyNote: 'None',
    coverage: 'Balances unavailable. Traffic unavailable.', finance: null, traffic: null,
    desk: [], events: [], delivery: { note: 'None', scans: [], estimates: [] },
    feature: { label: 'Feature', title: 'Title', text: 'Text', links: [] },
  })
  return { name, raw }
}
const first = issue('2026-01-05', 'First')
const second = issue('2026-01-06', 'Second')
const files = new Map<string, string>()
const list = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-06T23:59:59-08:00'))
  files.clear()
  list.mockReset().mockImplementation(() => [...files.keys()])
  invoke.mockReset().mockImplementation(async (command, args) => {
    switch (command) {
      case 'open_edition_session': return 'test'
      case 'list_editions': return list()
      case 'read_edition': return files.get(args.name)
      case 'close_edition_session':
      case 'open_external_url': return
      default: throw Error('Optional file missing')
    }
  })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

async function mount() {
  await act(async () => { render(<StrictMode><WorkshopToolView /></StrictMode>) })
}
async function focus() {
  await act(async () => { fireEvent.focus(window) })
}
it('recovers from empty and failed lists without exposing errors', async () => {
  await mount()
  screen.getByText(/No verified editions/)
  list.mockRejectedValueOnce(Error('hidden detail'))
  await focus()
  screen.getByText(/Local editions unavailable/)
  expect(screen.queryByText(/hidden detail/)).toBeNull()
  files.set(second.name, second.raw)
  await act(async () => { fireEvent.click(screen.getByText('Refresh')) })
  screen.getByText('Second')
  expect(screen.queryByText(/Provisional/)).toBeNull()
  screen.getByText(/Household events/)
})
it('falls back and never substitutes a different date for a pin', async () => {
  files.set(first.name, first.raw)
  files.set(second.name, '{}')
  await mount()
  screen.getByText('First')
  screen.getByText(/Skipped/)
  screen.getByText(/No verified edition for today/)
  files.set(second.name, second.raw)
  await focus()
  screen.getByText('Second')
  const select = screen.getByRole('combobox')
  await act(async () => { fireEvent.change(select, { target: { value: '2026-01-05' } }) })
  await focus()
  screen.getByText('First')
  files.delete(first.name)
  await focus()
  expect(screen.queryByRole('article')).toBeNull()
  screen.getByText(/No verified edition for 2026-01-05/)
  await act(async () => { fireEvent.change(select, { target: { value: '' } }) })
  screen.getByText('Second')
})
it('admits the next date at Pacific midnight and ignores a late list', async () => {
  const third = issue('2026-01-07', 'Third', '00')
  files.set(second.name, second.raw)
  files.set(third.name, third.raw)
  await mount()
  screen.getByText('Second')
  expect(screen.queryByText('2026-01-07')).toBeNull()
  let resolve!: (names: string[]) => void
  list.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await focus()
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  screen.getByText('Third')
  await act(async () => { resolve([second.name]) })
  screen.getByText('Third')
  cleanup()
  await focus()
  await vi.advanceTimersByTimeAsync(60000)
  expect(list).toHaveBeenCalledTimes(3)
  expect(invoke).toHaveBeenCalledWith('close_edition_session', { token: 'test' })
})
it('revokes a late session without reading', async () => {
  let resolve!: (token: string) => void
  invoke.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await mount()
  cleanup()
  await act(async () => { resolve('late') })
  expect(invoke).toHaveBeenCalledWith('close_edition_session', { token: 'late' })
  expect(list).not.toHaveBeenCalled()
})
it('checks sources again at the bridge', async () => {
  await expect(openSource('file:///test')).rejects.toThrow()
  expect(invoke).not.toHaveBeenCalled()
  const url = 'https://example.org/'
  await openSource(url)
  expect(invoke).toHaveBeenCalledWith('open_external_url', { url })
})
it('routes a direct Meet room to the app and never silently retries in the browser', async () => {
  const url = 'https://meet.google.com/abc-defg-hij'
  invoke.mockResolvedValueOnce(undefined)
  await openSource(url)
  expect(invoke).toHaveBeenCalledWith('open_edition_meet', { url })
  invoke.mockRejectedValueOnce('Unavailable')
  await expect(openSource(url)).rejects.toThrow('Google Meet')
  expect(invoke).toHaveBeenCalledTimes(2)
  for (const other of ['https://meet.google.com.example.org/abc-defg-hij', 'https://example.org/prep']) {
    await openSource(other)
    expect(invoke).toHaveBeenLastCalledWith('open_external_url', { url: other })
  }
  await expect(openSource(url + '?token=invalid')).rejects.toThrow()
  expect(invoke).toHaveBeenCalledTimes(4)
})
it('normalizes Meet presentation variants without losing a requested account or opening Chrome', async () => {
  const url = 'https://meet.google.com/abc-defg-hij'
  invoke.mockResolvedValue(undefined)
  await openSource('https://MEET.GOOGLE.COM:443/abc-defg-hij/?hs=122')
  expect(invoke).toHaveBeenCalledWith('open_edition_meet', { url })
  for (const suffix of ['?authuser=1', '?foo=bar', '#details']) {
    await expect(openSource(url + suffix)).rejects.toThrow('Google Meet')
  }
  expect(invoke).toHaveBeenCalledTimes(1)
})
it('passes the invited email to Meet without silently changing accounts', async () => {
  const url = 'https://meet.google.com/abc-defg-hij?authuser=work%2Bteam%40example.org'
  invoke.mockResolvedValue(undefined)
  await openSource(url)
  expect(invoke).toHaveBeenCalledWith('open_edition_meet', { url })
  for (const suffix of ['&authuser=1', '&hs=122', '%0a', '%40other.org']) {
    await expect(openSource(url + suffix)).rejects.toThrow()
  }
  expect(invoke).toHaveBeenCalledTimes(1)
})
it('stops polling while hidden and resumes on visibility change', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  try {
    await mount()
    await focus()
    expect(invoke).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    await act(async () => { fireEvent(document, new Event('visibilitychange')) })
    expect(list).toHaveBeenCalledTimes(1)
    hidden.mockReturnValue(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(61000) })
    expect(list).toHaveBeenCalledTimes(1)
  } finally {
    hidden.mockRestore()
  }
})
it('warns on conflicting revisions and keeps the previous edition mounted on refresh', async () => {
  files.set(first.name, first.raw)
  files.set(second.name, second.raw)
  files.set(second.name.replace('a'.repeat(64), 'b'.repeat(64)), '{}')
  await mount()
  screen.getByText(/Conflicting revisions/)
  const original = screen.getByText('First')
  await focus()
  expect(screen.getByText('First')).toBe(original)
})
it('reopens a revoked session on retry while marking the prior read stale', async () => {
  files.set(first.name, first.raw)
  await mount()
  invoke.mockRejectedValueOnce('Inactive edition session')
  await focus()
  screen.getByText(/Showing the last successful read/)
  screen.getByText('First')
  files.set(second.name, second.raw)
  invoke.mockResolvedValueOnce('new session')
  await act(async () => { fireEvent.click(screen.getByText('Refresh')) })
  expect(invoke).toHaveBeenCalledWith('list_editions', { token: 'new session' })
  screen.getByText('Second')
  expect(screen.queryByText(/Showing the last successful read/)).toBeNull()
})
it('checks today independently of a pin, including a malformed newest day', async () => {
  files.set(first.name, first.raw)
  files.set(second.name, '{}')
  await mount()
  await act(async () => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2026-01-05' } })
  })
  screen.getByText(/No verified edition for today/)
  files.set(second.name, second.raw)
  await focus()
  expect(screen.queryByText(/No verified edition for today/)).toBeNull()
  screen.getByText('First')
})
it('hides cached future stories and dates after clock correction even if refresh fails', async () => {
  files.set(first.name, first.raw)
  await mount()
  await act(async () => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2026-01-05' } })
  })
  screen.getByText('First')
  vi.setSystemTime(new Date('2026-01-04T20:00:00-08:00'))
  list.mockRejectedValueOnce(Error('offline'))
  await act(async () => { fireEvent.click(screen.getByText('Refresh')) })
  screen.getByText(/Local editions unavailable/)
  expect(screen.queryByText('First')).toBeNull()
  expect(screen.queryByText('2026-01-05')).toBeNull()
  await focus()
  expect(screen.queryByText('2026-01-05')).toBeNull()
  screen.getByText(/No verified editions/)
})
it('remounts when the family label or revision changes', async () => {
  files.set(first.name, first.raw)
  await mount()
  const before = screen.getByText('First')
  invoke.mockImplementationOnce(async () => [first.name])
    .mockImplementationOnce(async () => first.raw)
    .mockImplementationOnce(async () => 'Example')
  await focus()
  const after = screen.getByText('First')
  expect(after).not.toBe(before)
  files.set(second.name, second.raw)
  await focus()
  expect(screen.getByText('Second')).not.toBe(after)
})

const button = () => screen.getByRole('button', { name: 'Refresh' })
const refresh = () => fireEvent.click(button())
function expectFeedback(label: string) {
  expect(button().textContent).toBe(label)
  expect(document.querySelector('.ls-feedback[aria-live="polite"]')?.textContent).toBe(label === 'Refresh' ? '' : label)
}
it('reports a local check even with the same edition mounted, including a rapid repeat', async () => {
  files.set(second.name, second.raw)
  await mount()
  const original = screen.getByText('Second')
  let resolve!: (names: string[]) => void
  list.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await act(async () => { refresh() })
  expectFeedback('Checking…')
  await focus()
  expect(list).toHaveBeenCalledTimes(2)
  await act(async () => { resolve([second.name]) })
  expectFeedback('No change')
  expect(screen.getByText('Second')).toBe(original)
  await act(async () => { await vi.advanceTimersByTimeAsync(1200) })
  await act(async () => { refresh() })
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expectFeedback('No change')
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expectFeedback('Refresh')
  expect(list).toHaveBeenCalledTimes(4)
})
it('clears stale feedback only when a background read changes the edition', async () => {
  files.set(second.name, second.raw)
  await mount()
  await act(async () => { refresh() })
  await focus()
  expectFeedback('No change')
  const revised = issue('2026-01-06', 'Revised', '13')
  files.set(revised.name, revised.raw)
  await focus()
  screen.getByText('Revised')
  expectFeedback('Refresh')
  files.delete(revised.name)
  await act(async () => { refresh() })
  expectFeedback('Updated')
  files.clear()
  await focus()
  expectFeedback('Refresh')
})
it('Refresh leaves a pinned day and loads the newest verified edition', async () => {
  files.set(first.name, first.raw)
  files.set(second.name, second.raw)
  await mount()
  await act(async () => {fireEvent.change(screen.getByRole('combobox'), {target:{value:'2026-01-05'}})})
  screen.getByText('First')
  await act(async () => {refresh()})
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('')
  screen.getByText('Second')
  expectFeedback('Updated')
})
it('keeps automatic updates silent and reports refresh errors',async()=>{
  files.set(second.name,second.raw)
  await mount()
  const update=issue('2026-01-06','Revised','13')
  files.set(update.name,update.raw)
  await focus()
  screen.getByText('Revised')
  expectFeedback('Refresh')
  await act(async () => { refresh() })
  expectFeedback('No change')
  list.mockRejectedValueOnce(Error('secret'))
  await act(async()=>{refresh()})
  expectFeedback('Refresh')
  screen.getByText(/Local editions unavailable/)
  expect(screen.queryByText(/secret|Last change|Checked .*PT/)).toBeNull()
  screen.getByText('Revised')
})

it('shows a verified change and then no change alongside an unreadable candidate', async () => {
  files.set(second.name, second.raw)
  await mount()
  const newer = issue('2026-01-06', 'Newer', '13')
  files.set(newer.name, newer.raw)
  files.set(issue('2026-01-06','Invalid','14').name,'{}')
  await act(async()=>{refresh()})
  expectFeedback('Updated')
  screen.getByText(/Skipped/)
  await act(async()=>{refresh()})
  expectFeedback('No change')
  screen.getByText('Newer')
})
it('briefly confirms an empty check and silently loads the first verified copy', async () => {
  await mount()
  await act(async () => { refresh() })
  expectFeedback('Checked')
  await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
  expectFeedback('Refresh')
  files.set(second.name, second.raw)
  await focus()
  screen.getByText('Second')
  expectFeedback('Refresh')
})

it('keeps the empty state quiet during background checks', async () => {
  await mount()
  let resolve!: (names: string[]) => void
  list.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await focus()
  expectFeedback('Refresh')
  screen.getByText(/No verified editions/)
  expect(screen.queryByText(/Checking local editions/)).toBeNull()
  await act(async () => { resolve([]) })
})

it('opens only exact Codex thread links, without URL navigation or fallback', async () => {
  const url = 'codex://threads/12345678-1234-1234-abcd-0123456789ab'
  for (const value of [url + '?x=1', url + '#post', url + '/', url + '\n',
    url.replace('threads', 'open'), url.replace('threads', 'user@threads'),
    url.replace('abcd', '%61bcd'), url.slice(0, -1), 'file:///tmp/example']) {
    await expect(openSource(value)).rejects.toThrow()
  }
  expect(invoke).not.toHaveBeenCalled()
  invoke.mockResolvedValueOnce(undefined)
  await openSource(url.toUpperCase())
  expect(invoke).toHaveBeenCalledWith('open_edition_thread', { url })
  invoke.mockRejectedValueOnce('private native details')
  await expect(openSource(url)).rejects.toThrow('Could not open this chat')
  expect(invoke).toHaveBeenCalledTimes(2)
})
