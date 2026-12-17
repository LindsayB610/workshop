import { useCallback, useEffect, useRef, useState } from 'react'
import { closeSession, openSession, openSource, pacificDay, readIssue } from './bridge'
import { changes } from './changes'
import { Gazette } from './Gazette'
import './reader.css'

const timeZone = 'America/Los_Angeles'
const time = new Intl.DateTimeFormat('en-US', { timeZone, timeStyle: 'short' })
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' })
const stamp = (date: Date) => shortDate.format(date) + ' · ' + time.format(date) + ' PT'
type Snapshot = NonNullable<Awaited<ReturnType<typeof readIssue>>>

const checkTime = new Intl.DateTimeFormat('en-US', { timeZone, timeStyle: 'medium' })
type Issue = NonNullable<Snapshot['issue']>

function difference(before: Issue | undefined, after: Issue) {
  const a = before?.edition
  const b = after.edition
  if (!a || a.date !== b.date) return 'Loaded ' + shortDate.format(new Date(b.date + 'T12:00:00Z'))
  if (before?.revision === after.revision && a.familyOwner === b.familyOwner) return ''
  const summary = changes(a, b)
  if (summary) return summary.replace(/\.$/, '')
  if (a.familyOwner !== b.familyOwner) return 'Household schedule updated'
  if (before?.revision !== after.revision) return 'Edition changed · No content changes'
  return ''
}

export function WorkshopToolView() {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [selected, setPin] = useState('')
  const [checking, setChecking] = useState(false)
  const [click, setClick] = useState(0)
  const [notice, setNotice] = useState('')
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
    let current: Issue | undefined
    let attempted = false
    let manual = false
    let recent = ''
    let session: Promise<string> | undefined
    let timer: number

    function schedule() {
      window.clearTimeout(timer)
      // Pacific midnight is always on a UTC hour boundary, including DST days.
      timer = window.setTimeout(checkVisible, 60000 - Date.now() % 60000)
    }
    function checkVisible() {
      if (!document.hidden && !manual) void load()
    }
    async function load(next = choice, trigger: 'check' | 'select' | 'manual' = 'check') {
      manual = trigger === 'manual'
      setChecking(manual)
      if (trigger === 'select') {
        current = undefined
        recent = ''
        setNotice('')
      }
      if (manual) {
        setClick(n => n + 1)
        setPin('')
        setNotice('')
        setLinkError(false)
      }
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
          const after = result.issue
          const previous = current
          const checked = 'Checked ' + checkTime.format(new Date()) + ' PT'
          if (!after) {
            recent = ''
            setNotice(manual ? checked : '')
          } else if (previous || manual || (attempted && trigger === 'check')) {
            const diff = difference(previous, after)
            if (diff) recent = previous?.edition.date === after.edition.date && !diff.startsWith('Edition changed') ? diff : ''
            const fallback = result.skipped || result.conflict
            if (manual || diff) {
              const unchanged = recent
                ? 'No newer edition · Last change: ' + recent
                : 'No newer edition'
              const message = diff || (fallback ? 'No change to verified copy' : unchanged)
              setNotice(message + ' · ' + checked)
            }
          }
          current = after
          setSnapshot(result)
          setFailed(false)
        }
      } catch {
        if (active()) {
          const expired = session
          session = undefined
          void expired?.then(closeSession).catch(() => {})
          setNotice('')
          setFailed(true)
        }
      } finally {
        if (active()) {
          attempted = true
          manual = false
          setChecking(false)
          setBusy(false)
          schedule()
        }
      }
    }
    refresh.current = next => next === undefined ? void load('', 'manual') : void load(next, 'select')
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
      <button type="button" title="Load the latest verified edition saved on this Mac" disabled={checking} onClick={() => refresh.current()}>Refresh</button>
      {edition && <span className="ls-edition-time">Edition as of {stamp(new Date(edition.asOf))}</span>}
      <span className="ls-feedback" role="status" aria-atomic="true">
        {checking ? 'Checking this Mac…' : !failed && notice && <span key={click}>{notice}</span>}
      </span>
    </div>
    <div className="ls-status" role="status">
      {busy && !checking && !issue && <p>Checking local editions…</p>}
      {failed && !checking && <p>Local editions unavailable. {issue && 'Showing the last successful read. '}Try Refresh.</p>}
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
