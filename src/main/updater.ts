// Updates from GitHub Releases (UnluckyPersonForev/abyss) via electron-updater.
// Checks shortly after start and every 6 hours; downloads only when the user clicks Update.
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'

export interface UpdateState {
  state: 'dev' | 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  current: string
  version?: string
  notes?: string
  percent?: number
  error?: string
}

let st: UpdateState = { state: app.isPackaged ? 'idle' : 'dev', current: app.getVersion() }
let push: (s: UpdateState) => void = () => {}

const set = (p: Partial<UpdateState>) => {
  st = { ...st, ...p }
  push(st)
}

export const updateState = () => st

export function initUpdater(cb: (s: UpdateState) => void): void {
  push = cb
  if (!app.isPackaged) return
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => set({ state: 'checking', error: undefined }))
  autoUpdater.on('update-not-available', () => set({ state: 'none' }))
  autoUpdater.on('update-available', (i) =>
    set({ state: 'available', version: i.version, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes.replace(/<[^>]+>/g, '').trim() : undefined })
  )
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version, percent: 100 }))
  autoUpdater.on('error', (e) =>
    set({ state: 'error', error: /net::|ENOTFOUND|ETIMEDOUT|ECONN/i.test(String(e)) ? "Couldn't reach GitHub. Check your internet and try again." : String(e?.message ?? e).split('\n')[0] })
  )
  setTimeout(check, 15_000)
  setInterval(check, 6 * 3600_000)
}

export function check(): UpdateState {
  if (app.isPackaged && st.state !== 'downloading' && st.state !== 'ready') autoUpdater.checkForUpdates().catch(() => {})
  return st
}

export function download(): UpdateState {
  if (st.state === 'available' || st.state === 'error') {
    set({ state: 'downloading', percent: 0 })
    autoUpdater.downloadUpdate().catch(() => {})
  }
  return st
}

/** Shows the "Updating…" screen first, then quits; the installer shows its own progress and reopens Abyss. */
export function install(): void {
  if (st.state !== 'ready') return
  set({ state: 'installing' })
  setTimeout(() => autoUpdater.quitAndInstall(false, true), 900) // time for the screen to paint before the window goes
}
