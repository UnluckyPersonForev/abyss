// What sites see as "the browser".
// Everywhere: one consistent Google Chrome identity (User-Agent header, Sec-CH-UA client hints and
// navigator.userAgentData) — Electron otherwise reports itself as bare Chromium.
// Google sign-in (accounts.google.com) rejects that as "This browser or app may not be secure" but
// accepts Firefox, so pages on that host get a Firefox identity. The switch must happen BEFORE the
// request leaves: a Firefox User-Agent with Chrome client hints on the same request is rejected too.
// Don't rewrite request headers for that host in webRequest: Google rejects those requests too.
// Check with tools/google_probe.py against a test instance (made-up email → "Couldn't find this account").
import type { WebContents } from 'electron'

const full = process.versions.chrome // e.g. 156.0.8078.129
const major = full.split('.')[0]

export const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0'
export const isSignIn = (url: string) => /^https:\/\/accounts\.google\.com\//i.test(url)

const metadata = {
  brands: [
    { brand: 'Google Chrome', version: major },
    { brand: 'Chromium', version: major },
    { brand: 'Not_A Brand', version: '24' }
  ],
  fullVersionList: [
    { brand: 'Google Chrome', version: full },
    { brand: 'Chromium', version: full },
    { brand: 'Not_A Brand', version: '24.0.0.0' }
  ],
  fullVersion: full,
  platform: 'Windows',
  platformVersion: '19.0.0',
  architecture: 'x86',
  model: '',
  mobile: false,
  bitness: '64',
  wow64: false
}

const firefoxMode = new WeakMap<WebContents, boolean>()
const released = new WeakSet<WebContents>()

/** Call before closing a page: stops re-attaching and detaches cleanly. */
export function releaseIdentity(wc: WebContents): void {
  released.add(wc)
  try { if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach() } catch { /* gone */ }
}

async function setMode(wc: WebContents, firefox: boolean): Promise<void> {
  if (wc.isDestroyed() || !wc.debugger.isAttached()) return
  if (firefoxMode.get(wc) === firefox) return
  firefoxMode.set(wc, firefox)
  const sent = wc.debugger.sendCommand('Emulation.setUserAgentOverride', firefox
    ? { userAgent: FIREFOX_UA, acceptLanguage: 'en-US,en', platform: 'Win32' }
    : { userAgent: CHROME_UA, acceptLanguage: 'en-US,en', platform: 'Win32', userAgentMetadata: metadata }
  ).catch(() => {})
  // A page that has never loaded anything only answers once it starts loading: don't wait forever.
  await Promise.race([sent, new Promise((r) => setTimeout(r, 250))])
}

/** Call before wc.loadURL(url) so the very first request already carries the right identity. */
export async function prepareLoad(wc: WebContents, url: string): Promise<void> {
  await setMode(wc, isSignIn(url))
}

/** Attach the identity to a page (tab or popup) as soon as it exists. */
export function applyChromeIdentity(wc: WebContents): void {
  if (released.has(wc)) return
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  } catch {
    return // DevTools owns the page; the session-level User-Agent still applies
  }
  setMode(wc, false)
  // Link clicks / redirects that cross into or out of the sign-in host: hold the navigation,
  // switch identity, then load it again (sign-in pages are reached by GET, nothing is lost).
  const cross = (e: Electron.Event, url: string, isMainFrame = true) => {
    if (!isMainFrame) return
    const want = isSignIn(url)
    if ((firefoxMode.get(wc) ?? false) === want) return
    e.preventDefault()
    setMode(wc, want).then(() => { if (!wc.isDestroyed()) wc.loadURL(url) })
  }
  const onNav = (e: Electron.Event<Electron.WebContentsWillNavigateEventParams>) => cross(e, e.url, e.isMainFrame)
  const onRedirect = (e: Electron.Event<Electron.WebContentsWillRedirectEventParams>) => cross(e, e.url, e.isMainFrame)
  wc.on('will-navigate', onNav)
  wc.on('will-redirect', onRedirect)
  // Opening DevTools (F12) detaches us; re-apply when it closes.
  wc.debugger.once('detach', () => {
    wc.removeListener('will-navigate', onNav)
    wc.removeListener('will-redirect', onRedirect)
    firefoxMode.delete(wc)
    if (!released.has(wc) && !wc.isDestroyed()) setTimeout(() => { if (!released.has(wc) && !wc.isDestroyed()) applyChromeIdentity(wc) }, 800)
  })
}
