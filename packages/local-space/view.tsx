import { useCallback, useEffect, useRef, useState } from 'react'
import { closeSession, MeetUnavailable, ThreadUnavailable, openSession, openSource, pacificDay, readIssue } from './bridge'
import { Gazette } from './Gazette'
import './reader.css'

const timeZone = 'America/Los_Angeles'
const time = new Intl.DateTimeFormat('en-US', { timeZone, timeStyle: 'short' })
const shortDate = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric' })
const stamp = (date: Date) => shortDate.format(date) + ' · ' + time.format(date) + ' PT'
type Snapshot = NonNullable<Awaited<ReturnType<typeof readIssue>>>

type Issue = NonNullable<Snapshot['issue']>

export function WorkshopToolView({ openSlateSection }: { openSlateSection?: (section: string) => void } = {}) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [selected, setPin] = useState('')
  const [feedback, setFeedback] = useState('')
  const checking = feedback === 'Checking…'
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState(false)
  const [linkError, setLinkError] = useState('')
  const refresh = useRef<(choice?: string) => void>(() => {})
  const open = useCallback((url: string) => {
    setLinkError('')
    void openSource(url).catch(error =>
      setLinkError(error instanceof MeetUnavailable || error instanceof ThreadUnavailable ? error.message : 'Could not open this source.'))
  }, [])

  useEffect(() => {
    let disposed = false
    let revision = 0
    let choice = ''
    let current: Issue | undefined
    let manual = false
    let feedbackTimer: number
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
      if (trigger !== 'check') {
        window.clearTimeout(feedbackTimer)
        setFeedback(manual ? 'Checking…' : '')
      }
      if (trigger === 'select') current = undefined
      if (manual) {
        setPin('')
        setLinkError('')
      }
      choice = next > pacificDay.format(new Date()) ? '' : next
      if (choice !== next) setPin('')
      const request = ++revision
      const active = () => !disposed && request === revision
      if (trigger !== 'check') setBusy(true)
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
          const unchanged = current?.revision === after?.revision &&
            current?.edition.familyOwner === after?.edition.familyOwner
          if (manual) {
            setFeedback(!after ? 'Checked' : unchanged ? 'No change' : 'Updated')
            feedbackTimer = window.setTimeout(() => setFeedback(''), 2000)
          } else if (!unchanged) {
            window.clearTimeout(feedbackTimer)
            setFeedback('')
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
          setFeedback('')
          setFailed(true)
        }
      } finally {
        if (active()) {
          manual = false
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
      window.clearTimeout(feedbackTimer)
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
  return <div className="ls-reader">
    <div className="ls-controls">
      <label>Edition <select value={pin} onChange={event => {
        const next = event.target.value
        setPin(next)
        setSnapshot(previous => previous && { ...previous, issue: undefined })
        setLinkError('')
        refresh.current(next)
      }}>
        <option value="">Latest</option>
        {pin && !dates.includes(pin) && <option value={pin}>{pin}</option>}
        {dates.map(date => <option key={date} value={date}>{date}</option>)}
      </select></label>
      <button type="button" aria-label="Refresh" title="Load the latest verified edition saved on this Mac" disabled={checking} onClick={() => refresh.current()}>{feedback || 'Refresh'}</button>
      {edition && <span className="ls-edition-time">Edition as of {stamp(new Date(edition.asOf))}</span>}
      <span className="ls-feedback" role="status" aria-live="polite" aria-atomic="true">{feedback}</span>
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
    {linkError && <p role="alert">{linkError}</p>}
    {issue && <Gazette openDeliveries={openSlateSection && (() => openSlateSection('Deliveries'))} key={JSON.stringify([issue.revision, issue.edition.familyOwner])} edition={issue.edition} art={issue.art} open={open} />}
  </div>
}
