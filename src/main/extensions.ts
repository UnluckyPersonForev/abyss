// Chrome extensions (beta): electron-chrome-extensions gives pages and extensions the chrome.* APIs
// (tabs, action popups, context menus…); electron-chrome-web-store makes "Add to Chrome" work on
// chromewebstore.google.com and keeps extensions updated. One shared Extensions folder: an extension
// installed while using one account is loaded into every account. Incognito/Guest get none.
import { app, dialog, nativeImage, session as electronSession, BaseWindow, Session, WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import { installChromeWebStore, uninstallExtension } from 'electron-chrome-web-store'
import { join } from 'path'

export interface ExtHost {
  win: BaseWindow
  /** The app's own dialog (main/layer.ts); resolves to the button index. */
  dialog(o: { message: string; detail?: string; buttons: string[]; defaultId?: number; cancelId?: number; icon?: string }): Promise<number>
  createTab(url: string, active: boolean, ses: Session): WebContents | null
  selectTab(wc: WebContents): void
  removeTab(wc: WebContents): void
}

const dir = () => join(app.getPath('userData'), 'Extensions')
const sessions = new Set<Session>()
let host: ExtHost | null = null
let crxReady = false

export const extensionsFor = (s: Session) => ElectronChromeExtensions.fromSession(s)

export function init(h: ExtHost): void {
  host = h
  if (!crxReady) {
    // the browser UI shows extension icons through crx:// in its own (default) session
    ElectronChromeExtensions.handleCRXProtocol(electronSession.defaultSession)
    crxReady = true
  }
}

export async function attach(s: Session): Promise<void> {
  if (sessions.has(s) || !host) return
  sessions.add(s)
  const h = host
  new ElectronChromeExtensions({
    session: s,
    createTab: async (details) => {
      const wc = h.createTab(details.url ?? 'about:blank', details.active !== false, s)
      if (!wc) throw new Error('could not create tab')
      return [wc, h.win as unknown as Electron.BrowserWindow]
    },
    selectTab: (wc) => h.selectTab(wc),
    removeTab: (wc) => h.removeTab(wc),
    createWindow: async (details) => {
      const urls = Array.isArray(details.url) ? details.url : details.url ? [details.url] : []
      for (const u of urls) h.createTab(u, true, s)
      return h.win as unknown as Electron.BrowserWindow
    }
  })
  // Same folder for every account; a new install in one account is loaded into the others right away.
  s.extensions.on('extension-loaded', (_e, ext) => {
    for (const other of sessions) {
      if (other !== s && !other.extensions.getExtension(ext.id)) other.extensions.loadExtension(ext.path).catch(() => {})
    }
  })
  await installChromeWebStore({
    session: s,
    extensionsPath: dir(),
    autoUpdate: true,
    // Ask before installing, like Chrome: name, icon and what it can access.
    beforeInstall: async (d) => {
      if (process.env.ABYSS_AUTO_ALLOW_EXT) return { action: 'allow' } // tests only
      const m = d.manifest as chrome.runtime.Manifest & { host_permissions?: string[] }
      const hosts = [...(m.host_permissions ?? []), ...((m.permissions ?? []) as string[]).filter((p) => /:\/\/|<all_urls>/.test(String(p)))]
      const all = hosts.some((h) => /<all_urls>|\*:\/\/\*\/\*/.test(h))
      const response = await h.dialog({
        icon: typeof d.icon === 'string' ? d.icon : (d.icon as Electron.NativeImage | undefined)?.toDataURL?.(),
        message: `Add “${d.localizedName}” to Abyss?`,
        detail: (all ? 'It can read and change your data on all websites.\n' : hosts.length ? `It can read and change your data on ${hosts.length} site(s).\n` : '') +
          'Extensions are a beta feature in Abyss: most work, some may not.',
        buttons: ['Add extension', 'Cancel'],
        defaultId: 0,
        cancelId: 1
      })
      return { action: response === 0 ? 'allow' : 'deny' }
    }
  }).catch((e) => console.error('[extensions]', e))
}

export function addTab(wc: WebContents): void {
  const ext = extensionsFor(wc.session)
  if (ext && host) ext.addTab(wc, host.win as unknown as Electron.BrowserWindow)
}

export function selectTab(wc: WebContents): void {
  extensionsFor(wc.session)?.selectTab(wc)
}

export function contextItems(wc: WebContents, params: Electron.ContextMenuParams): Electron.MenuItem[] {
  return extensionsFor(wc.session)?.getContextMenuItems(wc, params) ?? []
}

export interface ExtInfo { id: string; name: string; version: string; icon?: string }

export function list(): ExtInfo[] {
  const first = [...sessions][0]
  if (!first) return []
  return first.extensions.getAllExtensions().map((e) => {
    const icons = (e.manifest?.icons ?? {}) as Record<string, string>
    const best = Object.keys(icons).sort((a, b) => +b - +a)[0]
    let icon: string | undefined
    try { if (best) icon = nativeImage.createFromPath(join(e.path, icons[best])).resize({ width: 32 }).toDataURL() } catch { /* no icon */ }
    return { id: e.id, name: e.name, version: e.version, icon }
  })
}

export async function remove(id: string): Promise<void> {
  for (const s of sessions) { try { s.extensions.removeExtension(id) } catch { /* not loaded */ } }
  await uninstallExtension(id, { extensionsPath: dir(), session: [...sessions][0] }).catch(() => {})
}
