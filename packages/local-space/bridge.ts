import { invoke } from '@tauri-apps/api/core'
import { candidates, isSafeHttps, isThreadUrl, parseEdition, type Edition } from './model'

export const pacificDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' })
export const openSession = () => invoke<string>('open_edition_session')
export const closeSession = (token: string) => invoke<void>('close_edition_session', { token })

export class MeetUnavailable extends Error {
  constructor() { super('Could not open the installed Google Meet app.') }
}

export class ThreadUnavailable extends Error {
  constructor() { super('Could not open this chat in Codex.') }
}

export async function openSource(url: string) {
  if (isThreadUrl(url)) {
    try {
      return await invoke<void>('open_edition_thread', { url: url.toLowerCase() })
    } catch {
      throw new ThreadUnavailable()
    }
  }
  if (!isSafeHttps(url)) throw new Error('Unsupported source')
  const parsed = new URL(url)
  if (parsed.hostname.replace(/\.$/, '') === 'meet.google.com') {
    // Never discard an account choice or forward arbitrary parameters to the app.
    const room = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/.exec(parsed.pathname)
    const account = parsed.searchParams.get('authuser')
    const suffix = account === null ? '' : '?authuser=' + encodeURIComponent(account)
    if (account !== null && (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(account) ||
      parsed.search !== suffix)) throw new MeetUnavailable()
    if (!room || parsed.port || parsed.hash || (account === null && !/^(?:\?hs=\d+)?$/.test(parsed.search)))
      throw new MeetUnavailable()
    try {
      await invoke<void>('open_edition_meet', { url: 'https://meet.google.com/' + room[1] + suffix })
    } catch {
      throw new MeetUnavailable()
    }
    return
  }
  await invoke<void>('open_external_url', { url })
}

function optionalFile(error: unknown) {
  if (error === 'Inactive edition session') throw error
  return undefined
}

async function image(token: string, name: string, mime: string) {
  const data = await invoke<string>('read_edition_art', { token, name }).catch(optionalFile)
  return data ? 'data:image/' + mime + ';base64,' + data : undefined
}

export async function readIssue(token: string, pin: string, active: () => boolean) {
  const names = await invoke<string[]>('list_editions', { token })
  const checked = new Date()
  const { refs, conflict } = candidates(names, checked)
  const dates = [...new Set(refs.map(ref => ref.date))]
  const today = pacificDay.format(checked)
  let todayAvailable = false
  let skipped = false
  let key = ''
  let edition: Edition | undefined
  for (const ref of refs) {
    if (!active()) return
    // Verify today's availability independently, even when reading the archive.
    if (pin && ref.date !== pin && (ref.date !== today || todayAvailable)) continue
    try {
      const raw = await invoke<string>('read_edition', { token, name: ref.name })
      if (!active()) return
      const parsed = parseEdition(raw, ref)
      if (ref.date === today) todayAvailable = true
      if (pin && ref.date !== pin) continue
      edition = parsed
      key = ref.name
      break
    } catch (error) {
      if (error === 'Inactive edition session') throw error
      skipped = true
    }
  }
  if (!active()) return
  const index = { checked, dates, conflict, skipped, todayAvailable }
  if (!edition) return { ...index, issue: undefined }

  const [familyOwner, masthead, spinel] = await Promise.all([
    invoke<string>('read_edition_family', { token }).catch(optionalFile),
    image(token, 'edition-art.webp', 'webp'),
    edition.feature.image === 'spinel' ? image(token, 'blue-spinel.jpg', 'jpeg') : undefined,
  ])
  return { ...index, issue: { revision: key, edition: { ...edition, familyOwner }, art: { masthead, spinel } } }
}
