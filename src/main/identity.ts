// What sites see as "the browser": one consistent Google Chrome, everywhere.
// Electron by default reports bare Chromium and lacks some page-visible Chrome features, which
// Google sign-in rejects with "This browser or app may not be secure". Two layers fix it:
//  1. User-Agent header + Sec-CH-UA client hints + navigator.userAgentData = Google Chrome
//  2. PAGE_SHIM fills in what real Chrome exposes to pages and Electron doesn't
// Verified 10-Dec-2026 with tools/google_probe.py (6/6 sign-in attempts accepted) and
// tools/fingerprint.py (no differences left vs real Chrome except window sizes).
// Don't rewrite headers for accounts.google.com in webRequest — Google rejects those requests.
import type { WebContents } from 'electron'

const full = process.versions.chrome // e.g. 156.0.8078.129
const major = full.split('.')[0]

export const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`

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

// What real Chrome exposes to pages but Electron does not (measured with tools/fingerprint.py against
// Chrome): window.chrome.{app,csi,loadTimes}, a real outer window size, Notification.permission
// "default" before a site asked, navigator.share. Runs in every frame before the page's own scripts.
const PAGE_SHIM = `(() => {
  const native = new WeakSet();
  const fnToString = Function.prototype.toString;
  const nat = (f, name) => { native.add(f); Object.defineProperty(f, 'name', { value: name }); return f; };
  Function.prototype.toString = nat(function toString() {
    return native.has(this) ? 'function ' + this.name + '() { [native code] }' : fnToString.call(this);
  }, 'toString');
  if (!window.chrome || !window.chrome.app) {
    const t0 = performance.timeOrigin;
    const chrome = window.chrome || {};
    chrome.app = {
      isInstalled: false,
      InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
      RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
      getDetails: nat(function getDetails() { return null; }, 'getDetails'),
      getIsInstalled: nat(function getIsInstalled() { return false; }, 'getIsInstalled'),
      runningState: nat(function runningState() { return 'cannot_run'; }, 'runningState')
    };
    chrome.csi = nat(function csi() { return { startE: t0, onloadT: t0 + 300, pageT: performance.now(), tran: 15 }; }, 'csi');
    chrome.loadTimes = nat(function loadTimes() {
      const s = t0 / 1000;
      return { requestTime: s, startLoadTime: s, commitLoadTime: s + 0.1, finishDocumentLoadTime: s + 0.3, finishLoadTime: s + 0.4,
        firstPaintTime: s + 0.2, firstPaintAfterLoadTime: 0, navigationType: 'Other', wasFetchedViaSpdy: true,
        wasNpnNegotiated: true, npnNegotiatedProtocol: 'h2', wasAlternateProtocolAvailable: false, connectionInfo: 'h2' };
    }, 'loadTimes');
    try { Object.defineProperty(window, 'chrome', { value: chrome, writable: true, configurable: true }); } catch (e) {}
  }
  const size = (prop, extra) => {
    const real = Object.getOwnPropertyDescriptor(window, prop);
    Object.defineProperty(window, prop, { configurable: true, enumerable: true,
      get: nat(function () { const v = real && real.get ? real.get.call(window) : 0; return v || (prop === 'outerWidth' ? innerWidth : innerHeight) + extra; }, 'get ' + prop) });
  };
  size('outerWidth', 16); size('outerHeight', 88);
  if (typeof Notification !== 'undefined') {
    const realPerm = Object.getOwnPropertyDescriptor(Notification, 'permission');
    Object.defineProperty(Notification, 'permission', { configurable: true, enumerable: true,
      get: nat(function () { const p = realPerm.get.call(Notification); return p === 'denied' ? 'default' : p; }, 'get permission') });
    if (navigator.permissions) {
      const q = navigator.permissions.query.bind(navigator.permissions);
      navigator.permissions.query = nat(function query(d) {
        return q(d).then(r => (d && d.name === 'notifications' && r.state === 'denied') ? Object.create(r, { state: { get: () => 'prompt' } }) : r);
      }, 'query');
    }
  }
  if (!navigator.share) {
    Navigator.prototype.share = nat(function share() { return Promise.reject(new DOMException('Share canceled', 'AbortError')); }, 'share');
    Navigator.prototype.canShare = nat(function canShare() { return false; }, 'canShare');
  }
})();`

const released = new WeakSet<WebContents>()
const ready = new WeakMap<WebContents, Promise<unknown>>()

/** Call before closing a page: stops re-attaching and detaches cleanly (closing with it attached crashed). */
export function releaseIdentity(wc: WebContents): void {
  released.add(wc)
  try { if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach() } catch { /* gone */ }
}

/** Wait (briefly) until the identity is in place before a page's first load. */
export async function prepareLoad(wc: WebContents): Promise<void> {
  // A page that has never loaded anything only answers once it starts loading: don't wait forever.
  await Promise.race([ready.get(wc), new Promise((r) => setTimeout(r, 250))])
}

/** Attach the identity to a page (tab or popup) as soon as it exists. */
export function applyChromeIdentity(wc: WebContents): void {
  if (released.has(wc)) return
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  } catch {
    return // DevTools owns the page; the session-level User-Agent still applies
  }
  const send = (m: string, p?: object) => wc.debugger.sendCommand(m, p).catch(() => {})
  ready.set(wc, Promise.all([
    send('Page.enable'),
    send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_SHIM, runImmediately: true }),
    send('Emulation.setUserAgentOverride', { userAgent: CHROME_UA, acceptLanguage: 'en-US,en', platform: 'Win32', userAgentMetadata: metadata })
  ]))
  // Opening DevTools (F12) detaches us; re-apply when it closes.
  wc.debugger.once('detach', () => {
    if (!released.has(wc) && !wc.isDestroyed()) setTimeout(() => { if (!released.has(wc) && !wc.isDestroyed()) applyChromeIdentity(wc) }, 800)
  })
}
