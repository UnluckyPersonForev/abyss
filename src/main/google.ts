// Google identity for an Abyss account: who is signed in to Google in that account's cookie jar.
// Uses the same ListAccounts endpoint Chromium uses for its profile button. No sync — Google
// only allows Chrome Sync in Google Chrome itself.
import { Session } from 'electron'

export interface GoogleInfo { email: string; name: string; photo?: string }

export const SIGN_IN_URL = 'https://accounts.google.com/ServiceLogin?continue=' + encodeURIComponent('https://myaccount.google.com/')

export async function whoIsSignedIn(s: Session): Promise<GoogleInfo | null> {
  try {
    const r = await s.fetch('https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
      signal: AbortSignal.timeout(8000)
    } as RequestInit)
    if (!r.ok) return null
    const text = (await r.text()).replace(/^\)\]\}'\s*/, '')
    const data = JSON.parse(text)
    const list: unknown[][] = Array.isArray(data?.[1]) ? data[1] : []
    for (const entry of list) {
      if (!Array.isArray(entry)) continue
      const strings = entry.filter((x): x is string => typeof x === 'string')
      const email = strings.find((x) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(x))
      if (!email) continue
      const photo = strings.find((x) => /^https:\/\/lh\d\.googleusercontent\.com\//.test(x))
      const name = typeof entry[2] === 'string' && entry[2] && entry[2] !== email ? entry[2] : email.split('@')[0]
      return { email, name, photo }
    }
    return null
  } catch {
    return null
  }
}

// Sign out of Google only (other sites in the account stay signed in).
export async function signOut(s: Session): Promise<void> {
  const all = await s.cookies.get({})
  await Promise.all(
    all
      .filter((c) => /(^|\.)(google\.[a-z.]+|youtube\.com|googleusercontent\.com|gmail\.com)$/i.test((c.domain ?? '').replace(/^\./, '')))
      .map((c) => s.cookies.remove(`http${c.secure ? 's' : ''}://${(c.domain ?? '').replace(/^\./, '')}${c.path ?? '/'}`, c.name).catch(() => {}))
  )
}
