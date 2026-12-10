// Shields: built-in ad & tracker blocker (Ghostery engine, uBlock-compatible lists).
// Runs in the main process, so it is unaffected by Chrome's Manifest V3 limits.
import { app, ipcMain, Session } from 'electron'
import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { promises as fs, statSync } from 'fs'
import { join } from 'path'
import { bumpStat } from './store'

const CACHE_MAX_AGE = 12 * 3600 * 1000 // re-download filter lists twice a day

let blocker: ElectronBlocker | null = null
const sessions = new Set<Session>()
let enabled = true
let allowed = new Set<string>()
const counts = new Map<number, number>() // webContentsId -> blocked on current page
let onBlocked: (wcId: number, count: number) => void = () => {}

// Ghostery registers its cosmetic-filter IPC handlers globally on every enable(), which throws for the
// second session. The handlers only use the shared engine, so drop the old pair and let it re-register.
const IPC = ['@ghostery/adblocker/inject-cosmetic-filters', '@ghostery/adblocker/is-mutation-observer-enabled']
function enable(s: Session) {
  if (!blocker || blocker.isBlockingEnabled(s)) return
  for (const ch of IPC) ipcMain.removeHandler(ch)
  blocker.enableBlockingInSession(s)
}

const rule = (host: string) => `@@||${host}^$document`

export async function initAdblock(allowlist: string[], cb: typeof onBlocked): Promise<void> {
  onBlocked = cb
  const cache = join(app.getPath('userData'), 'adblock-engine-full.bin')
  try {
    if (Date.now() - statSync(cache).mtimeMs > CACHE_MAX_AGE) await fs.unlink(cache)
  } catch { /* no cache yet */ }
  try {
    blocker = await ElectronBlocker.fromPrebuiltFull(fetch, {
      path: cache,
      read: fs.readFile,
      write: fs.writeFile
    })
  } catch (e) {
    console.error('[shields] could not load filter lists:', e)
    return
  }
  setAllowlist(allowlist)
  blocker.on('request-blocked', (req) => count(req.tabId))
  blocker.on('request-redirected', (req) => count(req.tabId))
  for (const s of sessions) if (enabled) enable(s)
}

function count(wcId: number) {
  const n = (counts.get(wcId) || 0) + 1
  counts.set(wcId, n)
  bumpStat('blocked', 1)
  onBlocked(wcId, n)
}

export function attachSession(s: Session): void {
  sessions.add(s)
  if (enabled) enable(s)
}

export function setEnabled(on: boolean): void {
  enabled = on
  if (!blocker) return
  for (const s of sessions) {
    if (!on && blocker.isBlockingEnabled(s)) blocker.disableBlockingInSession(s)
  }
  for (const s of sessions) {
    if (on) enable(s)
  }
}

export function setAllowlist(list: string[]): void {
  const next = new Set(list)
  if (blocker) {
    blocker.updateFromDiff({
      added: [...next].filter((h) => !allowed.has(h)).map(rule),
      removed: [...allowed].filter((h) => !next.has(h)).map(rule)
    })
  }
  allowed = next
}

export function resetCount(wcId: number): void {
  counts.set(wcId, 0)
}

export function blockedOn(wcId: number): number {
  return counts.get(wcId) || 0
}

export const adblockReady = () => !!blocker
