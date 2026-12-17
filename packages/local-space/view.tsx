import { useCallback, useEffect, useRef, useState } from 'react'
import { closeSession, openSession, openSource, pacificDay, readIssue } from './bridge'
import { Gazette } from './Gazette'
import './reader.css'

const timeZone = 'America/Los_Angeles'
const time = new Intl.DateTimeFormat('en-US', { timeZone, timeStyle: 'short' })
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' })
const stamp = (date: Date) => shortDate.format(date) + ' · ' + time.format(date) + ' PT'
type Snapshot = NonNullable<Awaited<ReturnType<typeof readIssue>>>

export function WorkshopToolView() {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [selected, setPin] = useState('')
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState(false)
  const [linkError, setLinkError] = useState(false)
  const refresh = useRef<(choice?: string) => void>(() => {})
  const open = useCallback((url: string) => {
    setLinkError(false)
    void openSource(url).catch(() => setLinkError(true))
  }, [])

  useEffect(() => {
    let disposed = false
    let revision = 0
    let choice = ''
    let session: Promise<string> | undefined
    let timer: number

    function schedule() {
      window.clearTimeout(timer)
      // Pacific midnight is always on a UTC hour boundary, including DST days.
      timer = window.setTimeout(checkVisible, 60000 - Date.now() % 60000)
    }
    function checkVisible() {
      if (!document.hidden) void load()
    }
    async function load(next = choice) {
      choice = next > pacificDay.format(new Date()) ? '' : next
      if (choice !== next) setPin('')
      const request = ++revision
      const active = () => !disposed && request === revision
      setBusy(true)
      try {
        session ??= openSession().catch(error => {
          session = undefined
          throw error
        })
        const token = await session
        if (!active()) return
        const result = await readIssue(token, choice, active)
        if (active() && result) {
          setSnapshot(result)
          setFailed(false)
        }
      } catch {
        if (active()) {
          const expired = session
          session = undefined
          void expired?.then(closeSession).catch(() => {})
          setFailed(true)
        }
      } finally {
        if (active()) {
          setBusy(false)
          schedule()
        }
      }
    }
    refresh.current = load
    window.addEventListener('focus', checkVisible)
    window.addEventListener('pageshow', checkVisible)
    document.addEventListener('visibilitychange', checkVisible)
    // StrictMode may dispose the first mount before it needs a session.
    void Promise.resolve().then(() => { if (!disposed) checkVisible() })
    return () => {
      disposed = true
      window.clearTimeout(timer)
      window.removeEventListener('focus', checkVisible)
      window.removeEventListener('pageshow', checkVisible)
      document.removeEventListener('visibilitychange', checkVisible)
      void session?.then(closeSession).catch(() => {})
    }
  }, [])

  const today = pacificDay.format(new Date())
  const pin = selected <= today ? selected : ''
  const dates = snapshot?.dates.filter(date => date <= today) ?? []
  const issue = snapshot?.issue && snapshot.issue.edition.date <= today ? snapshot.issue : undefined
  const edition = issue?.edition
  const status = edition?.dailyRecord?.status
  const provisional = status === 'complete' ? '' :
    status === 'partial' ? 'Some sources could not be checked.' :
    status === 'ledger_changed' ? 'The task list has changed since this edition.' :
    status === 'unverified' ? 'Some changes could not be verified.' :
    'Daily coverage is unavailable.'
  return <div className="ls-reader">
    <div className="ls-controls">
      <label>Edition <select value={pin} onChange={event => {
        const next = event.target.value
        setPin(next)
        setSnapshot(previous => previous && { ...previous, issue: undefined })
        setLinkError(false)
        refresh.current(next)
      }}>
        <option value="">Latest</option>
        {pin && !dates.includes(pin) && <option value={pin}>{pin}</option>}
        {dates.map(date => <option key={date} value={date}>{date}</option>)}
      </select></label>
      <button type="button" onClick={() => refresh.current()}>Refresh</button>
      {snapshot && pacificDay.format(snapshot.checked) <= today && <details>
        <summary>Check details</summary>
        {edition && <div>Edition as of {stamp(new Date(edition.asOf))}</div>}
        <div>Last successful local check {stamp(snapshot.checked)}</div>
      </details>}
    </div>
    <div className="ls-status" role="status">
      {busy && !issue && <p>Checking local editions…</p>}
      {failed && <p>Local editions unavailable. {issue && 'Showing the last successful read. '}Try Refresh.</p>}
      {snapshot?.conflict && <p>Conflicting revisions were excluded.</p>}
      {snapshot?.skipped && <p>Skipped an unreadable, unsupported or unverified revision.</p>}
      {!busy && !failed && !issue && <p>{pin ? 'No verified edition for ' + pin + '.' : 'No verified editions available yet.'}</p>}
      {!busy && !failed && snapshot && !snapshot.todayAvailable && (pin || issue) && <p>No verified edition for today.</p>}
      {edition && !edition.familyOwner && <p>Household events can’t be identified without the family label.</p>}
    </div>
    {edition && provisional && <p className="ls-provisional" role="note">Provisional · {provisional}</p>}
    {linkError && <p role="alert">Could not open this source.</p>}
    {issue && <Gazette key={JSON.stringify([issue.revision, issue.edition.familyOwner])} edition={issue.edition} art={issue.art} open={open} />}
  </div>
}
