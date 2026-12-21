// The browser window: UI view (React) underneath, the active tab's view on top of the content area.
import { app, BaseWindow, WebContentsView, WebContents, Menu, MenuItem, clipboard, session, Session, shell, ipcMain, Input, nativeTheme, dialog, screen, globalShortcut, ClipboardItem } from 'electron'
import { join, parse } from 'path'
import { existsSync, writeFileSync } from 'fs'
import { Tab, NEWTAB, GAMES, AI, isInternal } from './tabs'
import * as games from './games'
import * as store from './store'
import * as adblock from './adblock'
import * as vpn from './vpn'
import * as control from './control'
import * as ai from './ai'
import * as canvas from './canvas'
import * as skills from './skills'
import * as themeAssets from './themeAssets'
import * as imageTools from './imageTools'
import { Layer } from './layer'
import * as clip from './clipboardHistory'
import * as shots from './screenshot'
import * as watches from './watches'
import { translatePage } from './translate'
import { runTool, type AgentHost } from './agent'
import * as updater from './updater'
import * as importer from './importer'
import * as defaultBrowser from './defaultbrowser'
import * as google from './google'
import * as passwords from './passwords'
import * as content from './content'
import * as ext from './extensions'
import * as audiofx from './audiofx'
import { Dock } from './dock'
import { CHROME_UA, prepareLoad, releaseIdentity } from './identity'
import { isPrivate, type Account, type AudioFx, type BrowserState, type DownloadInfo, type PermissionAsk, type Settings, type Space, CustomTheme } from '../shared/types'

const ASK = new Set(['media', 'geolocation', 'notifications', 'midi', 'midiSysex', 'display-capture', 'hid', 'serial', 'usb', 'idle-detection', 'speaker-selection', 'window-management'])
const ALWAYS = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock', 'mediaKeySystem'])

const SEARCH: Record<Settings['searchEngine'], string> = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
  brave: 'https://search.brave.com/search?q=',
  bing: 'https://www.bing.com/search?q='
}

interface SavedSession {
  spaces: Space[]
  activeSpace: string
  accounts?: Account[]
  privateVpn?: boolean
  tabs: { spaceId: string; identity?: string; url: string; title: string; pinned: boolean; favicon?: string; active?: boolean; lastActive?: number }[]
}

interface PasswordOffer { id: number; origin: string; username: string; password: string; kind: 'new' | 'update'; tabId: number }

type Rect = { x: number; y: number; width: number; height: number }

// Split view: two frames with a gap; each page sits 2 px inside its frame so the UI can outline the
// focused one. The renderer draws the frames with the same numbers.
const GAP = 8
const EDGE = 2
function splitRects(c: Rect): [Rect, Rect] {
  const lw = Math.floor((c.width - GAP) / 2)
  const f = (x: number, w: number) => ({ x: x + EDGE, y: c.y + EDGE, width: Math.max(1, w - EDGE * 2), height: Math.max(1, c.height - EDGE * 2) })
  return [f(c.x, lw), f(c.x + lw + GAP, c.width - lw - GAP)]
}
// Link peek: a card over the dimmed page, under the 44 px header the UI draws (see PeekFrame).
function peekRect(c: Rect): Rect {
  const side = Math.round(Math.min(c.width * 0.07, 120))
  return { x: c.x + side, y: c.y + 56, width: Math.max(1, c.width - side * 2), height: Math.max(1, c.height - 70) }
}

// Mini player: the page's player fills the little window (YouTube's own player keeps its controls).
function fillMini(wc: WebContents): void {
  wc.executeJavaScript(`(() => {
    const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]
    const el = document.querySelector('#movie_player') || v
    if (el && !document.fullscreenElement) el.requestFullscreen().catch(() => {})
    if (v && v.paused) v.play().catch(() => {})
  })()`, true).catch(() => {})
}

const COLORS = ['#22d3ee', '#e879f9', '#8b7cff', '#3ddc97', '#fbbf24', '#fb7185', '#60a5fa']
const PRIVATE_NAMES: Record<string, string> = { incognito: 'Incognito', guest: 'Guest' }

export class Browser {
  win: BaseWindow
  ui: WebContentsView
  layer!: Layer // the app's own menus, tooltips and dialogs, drawn above the pages
  tabs: Tab[] = []
  spaces: Space[] = []
  accounts: Account[] = []
  privateVpn = false
  activeSpace = 'main'
  activeBySpace = new Map<string, number>()
  settings: Settings
  closed: { spaceId: string; identity: string; url: string; title: string }[] = []
  content = { x: 240, y: 84, width: 800, height: 600 }
  overlay = false
  fullscreen = false
  sessions = new Map<string, Session>() // by identity (account id / incognito / guest)
  downloads = new Map<string, DownloadInfo>()
  pendingPerms = new Map<number, (ok: boolean) => void>()
  permMemory: Record<string, boolean>
  permSeq = 1
  saveTimer: NodeJS.Timeout | null = null
  googleTimers = new Map<string, NodeJS.Timeout>()
  pwOffers = new Map<number, PasswordOffer>()
  pwSeq = 1
  lastUser = new Map<number, { origin: string; username: string }>() // per webContents: username typed on an earlier step
  split: [number, number] | null = null // tab ids side by side (left, right)
  peek: { view: WebContentsView; tab: Tab } | null = null // Shift+click link preview
  mini: { win: BaseWindow; tab: Tab; through: boolean } | null = null // video over games
  dock!: Dock // side apps

  constructor() {
    this.settings = store.loadSettings()
    this.permMemory = store.readJson('permissions.json', {})
    this.win = new BaseWindow({
      width: 1440,
      height: 900,
      minWidth: 640,
      minHeight: 420,
      show: false,
      title: 'Abyss',
      backgroundColor: '#060914',
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#00000000', symbolColor: '#9fb3d9', height: 40 },
      icon: join(app.getAppPath(), 'resources', 'icon.png')
    })
    this.ui = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '../preload/ui.js'),
        sandbox: true,
        contextIsolation: true
      }
    })
    this.ui.setBackgroundColor('#060914')
    this.win.contentView.addChildView(this.ui)
    this.layoutUi()
    this.layer = new Layer(this.win)
    clip.start()
    watches.start({
      session: (identity) => this.sessionFor(this.identityExists(identity) ? identity : this.defaultIdentity(this.activeSpace)),
      judge: (condition, page) => ai.judgeWatch(condition, page),
      open: (url) => { this.newTab(url); this.win.show(); this.win.focus() }
    })
    this.win.on('resize', () => this.layoutUi())
    this.win.on('close', () => this.saveNow())
    this.ui.webContents.on('before-input-event', (e, input) => { if (this.shortcut(input, null)) e.preventDefault() })
    if (process.env.ELECTRON_RENDERER_URL) this.ui.webContents.loadURL(process.env.ELECTRON_RENDERER_URL)
    else this.ui.webContents.loadFile(join(__dirname, '../renderer/index.html'))
    this.ui.webContents.once('did-finish-load', () => {
      this.win.show()
      this.pushAll()
    })
    ext.init({
      win: this.win,
      dialog: (o) => this.layer.dialog(o),
      createTab: (url, active, ses) => {
        const identity = [...this.sessions.entries()].find(([, s]) => s === ses)?.[0]
        const t = this.newTab(url, { background: !active, identity })
        t.ensureView()
        return t.wc
      },
      selectTab: (wc) => { const t = this.tabOf(wc); if (t) this.activate(t.id) },
      removeTab: (wc) => { const t = this.tabOf(wc); if (t) this.close(t.id) }
    })
    this.dock = new Dock(
      this.win,
      () => this.sessionFor(this.dockIdentity()),
      (url) => { this.newTab(url) },
      () => this.send('dock', this.dock.state())
    )
    games.onOpen((url) => { this.newTab(url); this.win.focus() })
    games.startPriceWatch()
    ai.setAgentHost(this.agentHost())
    this.restore()
    this.registerIpc()
    this.registerPasswordIpc()
    setTimeout(() => { for (const a of this.accounts) this.refreshGoogle(a.id) }, 4000)
    setInterval(() => this.archiveOld(), 5 * 60_000)
    setTimeout(() => this.archiveOld(), 60_000)
  }

  // ---------- sessions (one per account; Incognito and Guest live in memory only) ----------
  identityExists(id: string): boolean {
    return isPrivate(id) || this.accounts.some((a) => a.id === id)
  }

  defaultIdentity(spaceId: string): string {
    const want = this.spaces.find((s) => s.id === spaceId)?.account
    return want && this.accounts.some((a) => a.id === want) ? want : this.accounts[0]?.id ?? 'main'
  }

  wantsVpn(identity: string): boolean {
    return isPrivate(identity) ? this.privateVpn : !!this.accounts.find((a) => a.id === identity)?.vpn
  }

  sessionFor(identity: string): Session {
    let s = this.sessions.get(identity)
    if (s) return s
    const acct = this.accounts.find((a) => a.id === identity)
    s = session.fromPartition(isPrivate(identity) ? 'abyss-' + identity : acct?.partition ?? 'persist:space-main')
    s.setUserAgent(CHROME_UA)
    s.registerPreloadScript({ type: 'frame', id: 'abyss-page', filePath: join(__dirname, '../preload/page.js') })
    adblock.attachSession(s)
    control.applyNet(s)
    vpn.routeSession(s, this.wantsVpn(identity))
    s.setPermissionRequestHandler((wc, permission, cb, details) => this.askPermission(wc, permission, cb, details.requestingUrl))
    s.setPermissionCheckHandler((_wc, permission, origin) => {
      if (ALWAYS.has(permission)) return true
      return this.permMemory[origin + '|' + permission] === true
    })
    s.on('will-download', (_e, item) => this.onDownload(item))
    if (!isPrivate(identity)) ext.attach(s) // Chrome extensions (beta): not in Incognito/Guest
    s.webRequest.onCompleted((d) => {
      const len = d.responseHeaders?.['content-length']?.[0] ?? d.responseHeaders?.['Content-Length']?.[0]
      if (len) control.countBytes(+len || 0)
    })
    this.sessions.set(identity, s)
    return s
  }

  // ---------- tabs ----------
  get active(): Tab | null {
    const id = this.activeBySpace.get(this.activeSpace)
    return this.tabs.find((t) => t.id === id && t.spaceId === this.activeSpace) ?? null
  }

  hooks = {
    wire: (t: Tab) => this.wire(t),
    changed: (t: Tab) => this.pushTab(t)
  }

  newTab(url = NEWTAB, opts: { background?: boolean; spaceId?: string; after?: Tab; title?: string; identity?: string } = {}): Tab {
    const spaceId = opts.spaceId ?? this.activeSpace
    const identity = opts.identity && this.identityExists(opts.identity) ? opts.identity : this.defaultIdentity(spaceId)
    const tab = new Tab(spaceId, identity, url, this.sessionFor(identity), this.hooks, opts.title)
    const idx = opts.after ? this.tabs.indexOf(opts.after) + 1 : this.tabs.length
    this.tabs.splice(idx > 0 ? idx : this.tabs.length, 0, tab)
    if (!isInternal(url) && !opts.background) tab.ensureView()
    if (!opts.background) this.activate(tab.id)
    else this.pushState()
    this.save()
    return tab
  }

  activate(id: number): void {
    const tab = this.tabs.find((t) => t.id === id)
    if (!tab) return
    if (this.peek) this.closePeek(false)
    const prev = this.active
    if (prev && prev !== tab) prev.lastActive = Date.now()
    if (tab.spaceId !== this.activeSpace) this.activeSpace = tab.spaceId
    this.activeBySpace.set(tab.spaceId, tab.id)
    tab.lastActive = Date.now()
    if (!isInternal(tab.url)) tab.ensureView()
    if (tab.wc && !isPrivate(tab.identity)) ext.selectTab(tab.wc)
    this.showActive()
    this.pushState()
    this.save()
  }

  /** Tabs on screen: the active one, or the split pair it belongs to. */
  visibleTabs(): Tab[] {
    const act = this.active
    if (!act) return []
    const pair = this.splitPair()
    return pair && pair.includes(act) && !this.fullscreen ? pair : [act]
  }

  splitPair(): [Tab, Tab] | null {
    if (!this.split) return null
    const [a, b] = this.split.map((id) => this.tabs.find((t) => t.id === id))
    if (!a || !b || a.spaceId !== b.spaceId || isInternal(a.url) || isInternal(b.url)) return null
    return [a, b]
  }

  showActive(): void {
    const cv = this.win.contentView
    const act = this.active
    const want = new Set<WebContentsView>()
    if (!this.overlay) {
      if (this.peek) want.add(this.peek.view)
      else for (const t of this.visibleTabs()) {
        if (t !== act && !t.view) t.ensureView() // a sleeping split partner wakes up
        if (t.view && !t.popped) want.add(t.view)
      }
    }
    for (const t of this.tabs) if (t.view && !want.has(t.view) && cv.children.includes(t.view)) cv.removeChildView(t.view)
    if (this.peek && !want.has(this.peek.view) && cv.children.includes(this.peek.view)) cv.removeChildView(this.peek.view)
    for (const v of want) if (!cv.children.includes(v)) cv.addChildView(v)
    this.dock?.setHidden(this.overlay || this.fullscreen)
    this.layoutTab()
    const focus = this.peek?.view ?? act?.view
    if (focus && want.has(focus) && !this.ui.webContents.isFocused()) focus.webContents.focus()
  }

  close(id: number): void {
    const i = this.tabs.findIndex((t) => t.id === id)
    if (i < 0) return
    const tab = this.tabs[i]
    if (!isInternal(tab.url) && !isPrivate(tab.identity)) this.closed.push({ spaceId: tab.spaceId, identity: tab.identity, url: tab.url, title: tab.title })
    if (this.closed.length > 25) this.closed.shift()
    const wasActive = this.active === tab
    if (this.split?.includes(id)) this.split = null
    if (this.peek?.tab === tab) this.closePeek(false)
    if (this.mini?.tab === tab) this.endMini(false)
    if (tab.view) this.win.contentView.removeChildView(tab.view)
    tab.destroyView()
    this.tabs.splice(i, 1)
    if (isPrivate(tab.identity) && !this.tabs.some((t) => t.identity === tab.identity)) this.wipePrivate(tab.identity)
    if (wasActive) {
      const same = this.tabs.filter((t) => t.spaceId === tab.spaceId)
      const next = same.sort((a, b) => b.lastActive - a.lastActive)[0]
      if (next) this.activate(next.id)
      else this.newTab(NEWTAB, { spaceId: tab.spaceId })
    } else this.pushState()
    this.save()
  }

  reopenClosed(): void {
    const c = this.closed.pop()
    if (c) this.newTab(c.url, { spaceId: this.spaces.some((s) => s.id === c.spaceId) ? c.spaceId : this.activeSpace, title: c.title, identity: c.identity })
  }

  // Ask Google who is signed in to this account's cookie jar (debounced) and show it on the account.
  refreshGoogle(id: string, delay = 0): void {
    const acct = this.accounts.find((a) => a.id === id)
    if (!acct) return
    clearTimeout(this.googleTimers.get(id))
    this.googleTimers.set(id, setTimeout(async () => {
      const info = await google.whoIsSignedIn(this.sessionFor(id))
      const before = JSON.stringify(acct.google ?? null)
      if (before === JSON.stringify(info)) return
      const autoName = /^(Google account|Account \d+|Main)$/.test(acct.name) || (acct.google && acct.name === acct.google.name)
      acct.google = info ?? undefined
      if (info && autoName) acct.name = info.name
      this.pushState(); this.save()
    }, delay))
  }

  // ---------- search everything ----------
  textTimers = new WeakMap<Tab, NodeJS.Timeout>()
  rememberText(tab: Tab): void {
    if (!this.settings.rememberPageText || isPrivate(tab.identity) || !/^https?:/.test(tab.url)) return
    clearTimeout(this.textTimers.get(tab))
    this.textTimers.set(tab, setTimeout(async () => {
      const wc = tab.wc
      if (!wc || wc.isDestroyed()) return
      try {
        const body = await wc.executeJavaScript('document.body ? document.body.innerText.slice(0, 60000) : ""', true)
        if (typeof body === 'string' && body.trim().length > 40) store.savePageText(wc.getURL(), wc.getTitle(), body)
      } catch { /* page navigated away */ }
    }, 2500))
  }

  // ---------- auto-archive ----------
  archiveOld(): void {
    const hours = this.settings.archiveAfterHours
    if (!hours) return
    const cutoff = Date.now() - hours * 3600_000
    const visible = new Set(this.activeBySpace.values())
    const old = this.tabs.filter((t) => !t.pinned && !t.audible && !visible.has(t.id) && !isPrivate(t.identity) && t.lastActive < cutoff)
    if (!old.length) return
    for (const t of old) this.archive(t, false)
    this.pushState(); this.save()
  }

  archive(t: Tab, push = true): void {
    if (!isInternal(t.url)) store.archiveTab({ url: t.url, title: t.title, favicon: t.favicon, spaceId: t.spaceId, identity: t.identity })
    const wasActive = this.active === t
    if (t.view && this.win.contentView.children.includes(t.view)) this.win.contentView.removeChildView(t.view)
    t.destroyView()
    this.tabs = this.tabs.filter((x) => x !== t)
    if (wasActive) {
      const next = this.tabs.filter((x) => x.spaceId === t.spaceId).sort((a, b) => b.lastActive - a.lastActive)[0]
      if (next) this.activate(next.id)
      else this.newTab(NEWTAB, { spaceId: t.spaceId })
    }
    if (push) { this.pushState(); this.save() }
  }

  // ---------- passwords (messages from the page helper, see preload/page.ts) ----------
  tabOf(wc: WebContents): Tab | undefined {
    return this.tabs.find((t) => t.wc === wc)
  }

  registerPasswordIpc(): void {
    const frameOrigin = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => passwords.originOf(e.senderFrame?.url ?? '')
    ipcMain.on('abyss-peek', (e, url: string) => {
      if (this.peek && e.sender === this.peek.view.webContents) { e.sender.loadURL(url).catch(() => {}); return }
      const t = this.tabOf(e.sender)
      if (t) this.openPeek(t, url)
    })
    ipcMain.on('abyss-yt-ad', (e) => {
      const t = this.tabOf(e.sender) ?? this.mini?.tab
      if (!t) return
      t.blocked++
      store.bumpStat('blocked', 1)
      this.pushTab(t)
    })
    // AI menu on selected page text: answers stream back to the page that asked.
    ipcMain.handle('abyss-ai-quick-on', (e) => !!this.tabOf(e.sender) && this.settings.aiSelectMenu !== false && ai.hasKey())
    ipcMain.handle('abyss-ai-quick', async (e, q: { reqId: string; action: string; text: string }) => {
      const t = this.tabOf(e.sender)
      if (!t || typeof q?.text !== 'string') return
      const wc = e.sender
      await ai.quick(String(q.reqId), String(q.action), q.text, { title: t.title, url: t.url }, (d) => { if (!wc.isDestroyed()) wc.send('abyss-ai-quick-delta', q.reqId, d) })
    })
    ipcMain.on('abyss-ai-quick-stop', (_e, reqId: string) => ai.quickStop(String(reqId)))
    ipcMain.on('abyss-ai-quick-ask', (e, text: string) => {
      const t = this.tabOf(e.sender)
      if (!t || typeof text !== 'string') return
      this.win.focus()
      this.send('ai-attach', { text: text.slice(0, 20000) })
    })
    ipcMain.handle('abyss-gestures-on', (e) => !!this.tabOf(e.sender) && this.settings.mouseGestures !== false)
    ipcMain.on('abyss-gesture', (e, dirs: string) => {
      const t = this.tabOf(e.sender)
      if (!t || this.settings.mouseGestures === false) return
      const wc = t.wc
      const act: Record<string, () => void> = {
        L: () => wc?.navigationHistory.goBack(),
        R: () => wc?.navigationHistory.goForward(),
        D: () => { this.newTab(NEWTAB, { after: t, identity: t.identity }); this.ui.webContents.focus(); this.send('command', 'focus-address') },
        U: () => this.reopenClosed(),
        DR: () => this.close(t.id),
        UD: () => wc?.reload()
      }
      act[String(dirs)]?.()
    })
    ipcMain.on('abyss-mini-cmd', (e, cmd: string) => { if (this.mini && e.sender === this.mini.tab.wc) this.miniCmd(cmd) })
    ipcMain.on('abyss-pw-user', (e, username: string) => {
      const origin = frameOrigin(e)
      if (origin && typeof username === 'string') this.lastUser.set(e.sender.id, { origin, username: username.slice(0, 200) })
    })
    ipcMain.on('abyss-pw-capture', (e, d: { username: string; password: string }) => {
      const tab = this.tabOf(e.sender)
      const origin = frameOrigin(e)
      if (!tab || !origin || isPrivate(tab.identity) || !this.settings.offerPasswords) return
      if (typeof d?.password !== 'string' || !d.password || d.password.length > 500) return
      if (passwords.isNever(origin)) return
      let username = String(d.username ?? '').slice(0, 200)
      const prev = this.lastUser.get(e.sender.id)
      if (!username && prev?.origin === origin) username = prev.username
      const kind = passwords.compare(origin, username, d.password)
      if (kind === 'same') return
      const offer: PasswordOffer = { id: this.pwSeq++, origin, username, password: d.password, kind, tabId: tab.id }
      this.pwOffers.set(offer.id, offer)
      this.send('pw-offer', { id: offer.id, origin, username, kind, tabId: tab.id })
    })
    ipcMain.handle('abyss-pw-list', (e) => {
      const tab = this.tabOf(e.sender)
      const origin = frameOrigin(e)
      if (!tab || !origin || tab.identity === 'guest') return []
      return passwords.forOrigin(origin).map((l) => ({ id: l.id, username: l.username }))
    })
    ipcMain.handle('abyss-pw-fill', (e, id: number) => {
      const tab = this.tabOf(e.sender)
      const origin = frameOrigin(e)
      if (!tab || !origin || tab.identity === 'guest') return null
      const cred = passwords.get(Number(id))
      if (!cred || cred.origin !== origin) return null // only the site it was saved for
      passwords.markUsed(Number(id))
      return { username: cred.username, password: cred.password }
    })
  }

  // Last Incognito/Guest tab closed → forget everything that session saw.
  wipePrivate(identity: string): void {
    const s = this.sessions.get(identity)
    if (!s) return
    s.clearStorageData().catch(() => {})
    s.clearCache().catch(() => {})
    s.clearAuthCache().catch(() => {})
  }

  cycle(dir: 1 | -1): void {
    const list = this.tabs.filter((t) => t.spaceId === this.activeSpace)
    const i = list.indexOf(this.active!)
    const next = list[(i + dir + list.length) % list.length]
    if (next) this.activate(next.id)
  }

  wire(tab: Tab): void {
    const wc = tab.view!.webContents
    if (!isPrivate(tab.identity)) ext.addTab(wc)
    wc.setWindowOpenHandler(({ url, disposition, features }) => {
      if (disposition === 'new-window' && /width|height|popup/.test(features)) {
        return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#ffffff' } }
      }
      this.newTab(url, { background: disposition === 'background-tab', after: tab, spaceId: tab.spaceId, identity: tab.identity })
      return { action: 'deny' }
    })
    wc.on('did-start-loading', () => { tab.loading = true; this.pushTab(tab) })
    wc.on('did-stop-loading', () => { tab.loading = false; this.pushTab(tab); this.rememberText(tab) })
    wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) { adblock.resetCount(wc.id); tab.blocked = 0; tab.favicon = undefined }
    })
    wc.on('did-navigate', (_e, url) => {
      tab.url = url
      if (!isPrivate(tab.identity)) store.addVisit(url, wc.getTitle())
      if (!isPrivate(tab.identity) && /^https:\/\/([a-z]+\.)*(google\.[a-z.]+|youtube\.com)\//i.test(url)) this.refreshGoogle(tab.identity, 1500)
      this.pushTab(tab)
      this.save()
    })
    wc.on('did-navigate-in-page', (_e, url, isMain) => { if (isMain) { tab.url = url; this.pushTab(tab) } })
    wc.on('page-title-updated', (_e, title) => {
      tab.title = title
      if (!isPrivate(tab.identity)) store.setTitle(tab.url, title)
      this.pushTab(tab)
    })
    wc.on('page-favicon-updated', (_e, icons) => { tab.favicon = icons[0]; this.pushTab(tab); this.save() })
    wc.on('audio-state-changed', (e) => { tab.audible = e.audible; this.pushTab(tab) })
    // in the mini player the page goes fullscreen inside its little window only
    wc.on('enter-html-full-screen', () => { if (!tab.popped) this.setFullscreen(true) })
    wc.on('leave-html-full-screen', () => { if (!tab.popped) this.setFullscreen(false) })
    // split view: clicking into the other half makes it the active tab
    wc.on('focus', () => { if (this.active !== tab && this.visibleTabs().includes(tab)) this.activate(tab.id) })
    wc.on('did-finish-load', () => {
      if (!audiofx.isFlat(tab.fx)) audiofx.apply(wc, tab.fx)
      // reloaded inside the mini player (e.g. after a stuck YouTube ad): fill the window again
      if (tab.popped) setTimeout(() => { wc.send('abyss-mini', true); fillMini(wc) }, 1500)
    })
    wc.on('found-in-page', (_e, r) => this.send('find-result', { active: r.activeMatchOrdinal, total: r.matches }))
    wc.on('zoom-changed', (_e, dir) => this.zoom(tab, dir === 'in' ? 1 : -1))
    wc.on('before-input-event', (e, input) => { if (this.shortcut(input, tab)) e.preventDefault() })
    wc.on('context-menu', (_e, p) => this.contextMenu(tab, p))
    wc.on('render-process-gone', (_e, d) => {
      if (d.reason === 'clean-exit') return
      tab.destroyView()
      tab.title = '💥 ' + tab.title
      this.pushTab(tab)
      if (this.active === tab) this.showActive()
    })
    wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return // -3 = aborted (user navigated away)
      wc.executeJavaScript(`document.documentElement.innerHTML = ${JSON.stringify(errorPage(desc, url))}`).catch(() => {})
    })
  }

  sleepTab = async (t: Tab, mem: number) => {
    if (t === this.active || t.popped || this.visibleTabs().includes(t)) return
    if (t.view && this.win.contentView.children.includes(t.view)) this.win.contentView.removeChildView(t.view)
    await t.sleep(mem)
    this.pushState()
  }

  // ---------- layout ----------
  layoutUi(): void {
    const b = this.win.getContentBounds()
    this.ui.setBounds({ x: 0, y: 0, width: b.width, height: b.height })
    this.layoutTab()
  }

  layoutTab(): void {
    const act = this.active
    if (act?.popped) return // its page lives in the mini player window, which sizes it
    if (this.fullscreen) {
      const b = this.win.getContentBounds()
      act?.view?.setBounds({ x: 0, y: 0, width: b.width, height: b.height })
      return
    }
    if (this.peek) return this.peek.view.setBounds(peekRect(this.content))
    const vis = this.visibleTabs()
    if (vis.length === 2) {
      const [l, r] = splitRects(this.content)
      vis[0].view?.setBounds(l)
      vis[1].view?.setBounds(r)
    } else act?.view?.setBounds(this.content)
  }

  setFullscreen(on: boolean): void {
    this.fullscreen = on
    this.win.setFullScreen(on)
    setTimeout(() => this.showActive(), 50)
    this.pushState()
  }

  // While a UI overlay (palette, panels) is open the page view is hidden and replaced by a
  // screenshot, so the overlay can draw over the "page".
  async setOverlay(on: boolean): Promise<string | string[] | null> {
    let shot: string | string[] | null = null
    const vis = this.peek ? [] : this.visibleTabs().filter((t) => t.view && !t.popped)
    if (on && vis.length && !this.overlay) {
      try {
        const shots = await Promise.all(vis.map(async (t) => (await t.view!.webContents.capturePage()).toDataURL()))
        shot = shots.length === 2 ? shots : shots[0]
      } catch { /* blank */ }
    }
    this.overlay = on
    this.showActive()
    if (!on) this.active?.view?.webContents.focus()
    return shot
  }

  // ---------- navigation helpers ----------
  resolveInput(text: string): string {
    const t = text.trim()
    if (!t) return NEWTAB
    if (/^(https?|file|abyss|about|chrome|view-source):/i.test(t)) return t
    if (/^localhost(:\d+)?(\/|$)/i.test(t) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(t)) return 'http://' + t
    if (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(t)) return 'https://' + t
    return SEARCH[this.settings.searchEngine] + encodeURIComponent(t)
  }

  zoom(tab: Tab, dir: number): void {
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
    const i = steps.findIndex((s) => s >= tab.zoom - 0.001)
    tab.zoom = dir === 0 ? 1 : steps[Math.max(0, Math.min(steps.length - 1, i + dir))]
    tab.wc?.setZoomFactor(tab.zoom)
    this.pushTab(tab)
  }

  // ---------- keyboard ----------
  shortcut(input: Input, tab: Tab | null): boolean {
    if (input.type !== 'keyDown') return false
    const c = input.control || input.meta
    const k = input.key.toLowerCase()
    const t = this.active
    const ui = (cmd: string) => { this.ui.webContents.focus(); this.send('command', cmd) }
    if (c && !input.shift && k === 't') { this.newTab(NEWTAB, { identity: t && isPrivate(t.identity) ? t.identity : undefined }); ui('focus-address'); return true }
    if (c && input.shift && k === 'n') { this.newTab(NEWTAB, { identity: 'incognito' }); ui('focus-address'); return true }
    if (c && input.shift && k === 't') { this.reopenClosed(); return true }
    if (c && k === 'w') { if (t) this.close(t.id); return true }
    if (c && k === 'tab') { this.cycle(input.shift ? -1 : 1); return true }
    if (c && /^[1-9]$/.test(k)) {
      const list = this.tabs.filter((x) => x.spaceId === this.activeSpace)
      const pick = k === '9' ? list[list.length - 1] : list[+k - 1]
      if (pick) this.activate(pick.id)
      return true
    }
    if ((c && k === 'l') || (input.alt && k === 'd') || k === 'f6') { ui('focus-address'); return true }
    if (c && k === 'k') { ui('palette'); return true }
    if (c && input.shift && k === 'a') { this.aiCapture(); return true }
    if (c && input.shift && k === 'v') { this.clipMenu(tab?.wc ?? this.ui.webContents); return true }
    if (c && input.shift && k === 's') { this.api.screenshot('visible'); return true }
    if (c && k === 'f') { ui('find'); return true }
    if (c && k === 'd') { this.api.toggleBookmark(); return true }
    if (c && k === 'j') { ui('downloads'); return true }
    if (c && k === 'h') { ui('history'); return true }
    if (c && input.shift && k === 'b') { ui('toggle-sidebar'); return true }
    if (c && input.shift && k === 'g') { ui('control'); return true }
    if ((c && k === 'r') || k === 'f5') { if (input.shift || (c && k === 'f5')) t?.wc?.reloadIgnoringCache(); else t?.wc?.reload(); return true }
    if (input.alt && k === 'arrowleft') { t?.wc?.navigationHistory.goBack(); return true }
    if (input.alt && k === 'arrowright') { t?.wc?.navigationHistory.goForward(); return true }
    if (c && (k === '=' || k === '+')) { if (t) this.zoom(t, 1); return true }
    if (c && k === '-') { if (t) this.zoom(t, -1); return true }
    if (c && k === '0') { if (t) this.zoom(t, 0); return true }
    if (k === 'f11') { this.win.setFullScreen(!this.win.isFullScreen()); return true }
    if (k === 'f12' || (c && input.shift && k === 'i')) { t?.wc?.toggleDevTools(); return true }
    if (c && k === 'p') { t?.wc?.print(); return true }
    return false
  }

  // ---------- context menu ----------
  contextMenu(tab: Tab, p: Electron.ContextMenuParams): void {
    const wc = tab.wc!
    const items: (Electron.MenuItemConstructorOptions | Electron.MenuItem)[] = []
    if (p.linkURL) {
      items.push(
        { label: 'Open link in new tab', click: () => this.newTab(p.linkURL, { background: true, after: tab, identity: tab.identity }) },
        { label: 'Peek link (Shift+click)', click: () => this.openPeek(tab, p.linkURL) },
        { label: 'Open link side by side', click: () => { const n = this.newTab(p.linkURL, { background: true, after: tab, identity: tab.identity }); this.splitWith(tab.id, n.id) } },
        { label: 'Open link in Incognito tab', click: () => this.newTab(p.linkURL, { after: tab, identity: 'incognito' }) },
        ...this.accounts.filter((a) => a.id !== tab.identity).map((a) => ({ label: `Open link as “${a.name}”`, click: () => this.newTab(p.linkURL, { background: true, after: tab, identity: a.id }) })),
        ...this.spaces.filter((s) => s.id !== tab.spaceId).map((s) => ({ label: `Open link in Space “${s.name}”`, click: () => this.newTab(p.linkURL, { background: true, spaceId: s.id, identity: tab.identity }) })),
        { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
        { type: 'separator' }
      )
    }
    if (p.mediaType === 'image' && p.srcURL) {
      items.push(
        { label: 'Open image in new tab', click: () => this.newTab(p.srcURL, { background: true, after: tab }) },
        { label: 'Save image as…', click: () => wc.downloadURL(p.srcURL) },
        { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) },
        { label: 'Copy image address', click: () => clipboard.writeText(p.srcURL) },
        { label: 'Ask AI about this image', click: () => this.aiImage(tab, p.srcURL) },
        { type: 'separator' }
      )
    }
    if (p.mediaType === 'video') {
      items.push({ label: 'Pop out video', click: () => this.popOutVideo(tab) }, { label: 'Play video over games', click: () => this.videoOverGames(tab) }, { type: 'separator' })
    }
    if (p.selectionText) {
      const sel = p.selectionText.trim()
      items.push(
        { label: 'Copy', role: 'copy' },
        { label: 'Ask AI about this text', click: () => this.send('ai-attach', { text: sel }) },
        { label: `Search for “${sel.length > 28 ? sel.slice(0, 28) + '…' : sel}”`, click: () => this.newTab(this.resolveInput(sel), { after: tab }) },
        { type: 'separator' }
      )
    }
    if (p.isEditable) {
      for (const s of p.dictionarySuggestions.slice(0, 4)) items.push({ label: s, click: () => wc.replaceMisspelling(s) })
      if (p.dictionarySuggestions.length) items.push({ type: 'separator' })
      items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' })
    }
    if (!p.linkURL && !p.selectionText && !p.isEditable && p.mediaType === 'none') {
      items.push(
        { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
        { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
        { label: 'Reload', click: () => wc.reload() },
        { type: 'separator' },
        { label: 'Save page as…', click: () => this.savePage(tab) },
        { label: 'Print…', click: () => wc.print() },
        { label: 'View page source', click: () => this.newTab('view-source:' + tab.url, { after: tab }) },
        { label: 'Translate page to ' + (this.settings.translateTo || 'English'), click: () => this.api.translatePage() },
        { label: 'Take screenshot', submenu: [
          { label: 'Visible part', click: () => this.api.screenshot('visible') },
          { label: 'Whole page', click: () => this.api.screenshot('full') },
          { label: 'Select an area', click: () => this.api.screenshot('area') }
        ] },
        { label: 'Ask AI about this page', accelerator: 'Ctrl+Shift+A', click: () => this.aiCapture() },
        { type: 'separator' }
      )
    }
    items.push({ label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) })
    // extension menu items (Chrome extensions beta) go just above Inspect
    const extItems = isPrivate(tab.identity) ? [] : ext.contextItems(wc, p)
    if (extItems.length) items.splice(items.length - 1, 0, ...extItems, { type: 'separator' })
    this.layer.menu(items, wc)
  }

  // Screenshot of the visible part of the active tab, downscaled for the AI (long side ≤ 1568 px).
  async aiCapture(): Promise<void> {
    const t = this.active
    const wc = t?.wc
    if (!t || !wc || isInternal(t.url)) {
      this.send('ai-attach', { error: 'Open a web page first, then press Ctrl+Shift+A.' })
      return
    }
    let img = await wc.capturePage()
    const { width, height } = img.getSize()
    const long = Math.max(width, height)
    if (long > 1568) img = img.resize(width >= height ? { width: 1568, quality: 'good' } : { height: 1568, quality: 'good' })
    const image = 'data:image/jpeg;base64,' + img.toJPEG(85).toString('base64')
    this.send('ai-attach', { image, page: { title: t.title, url: t.url } })
  }

  // ---------- agent mode: what the AI may do with the tabs (tools live in agent.ts) ----------
  private confirms = new Map<number, (ok: boolean) => void>()
  private confirmSeq = 1
  // ---------- clipboard history (Ctrl+Shift+V) ----------
  clipMenu(target: Electron.WebContents): void {
    const list = clip.list()
    const line = (t: string) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > 60 ? s.slice(0, 60) + '…' : s }
    const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? 'now' : m < 60 ? m + ' min' : Math.round(m / 60) + ' h' }
    const items: (Electron.MenuItemConstructorOptions & { img?: string })[] = list.length
      ? list.map((c) => ({
          label: c.kind === 'text' ? line(c.text ?? '') : `Picture ${c.size}`, img: c.thumb, accelerator: ago(c.at),
          click: async () => { await clip.use(c.id); if (!target.isDestroyed()) { target.focus(); target.paste() } }
        }))
      : [{ label: 'Nothing copied yet', enabled: false }]
    items.push({ type: 'separator' }, { label: 'Clear clipboard history', enabled: list.length > 0, click: () => clip.clear() })
    this.layer.menu(items, target, { title: 'Clipboard', highlightFirst: true })
  }

  // ---------- the AI's "browser" tool: the browser's own features, by action name (list in agent.ts) ----------
  private async browserAction(action: string, a: Record<string, any>, confirm: (q: string) => Promise<boolean>): Promise<string> {
    const j = (x: unknown) => JSON.stringify(x)
    const tab = () => {
      const t = this.tabs.find((x) => x.id === Number(a.tab_id))
      if (!t) throw new Error(`No tab ${a.tab_id}. Use action state to see the tabs.`)
      return t
    }
    const space = () => {
      const s = this.spaces.find((x) => x.id === a.space_id || x.name.toLowerCase() === String(a.space_id ?? '').toLowerCase())
      if (!s) throw new Error(`No Space "${a.space_id}". Use action state.`)
      return s
    }
    const profile = () => {
      const p = this.accounts.find((x) => x.id === a.profile_id || x.name.toLowerCase() === String(a.profile_id ?? '').toLowerCase())
      if (!p) throw new Error(`No profile "${a.profile_id}". Use action state.`)
      return p
    }
    const parsed = () => {
      try { return JSON.parse(String(a.json ?? '')) } catch { throw new Error('json must be a JSON object.') }
    }
    const ask = async (q: string) => { if (!(await confirm(q))) throw new Error('The user said no. Ask them what to do instead.') }
    switch (action) {
      case 'state': return j({
        current_space: this.activeSpace,
        new_tabs_open_as: this.defaultIdentity(this.activeSpace),
        spaces: this.spaces.map((s) => ({ id: s.id, name: s.name, color: s.color, profile: this.defaultIdentity(s.id) })),
        profiles: this.accounts.map((p) => ({ id: p.id, name: p.name, color: p.color, vpn: p.vpn, google: p.google?.email })),
        tabs: this.tabs.map((t) => ({ id: t.id, space: t.spaceId, profile: t.identity, title: t.title, url: t.url, active: t === this.active, pinned: t.pinned, muted: t.muted, asleep: t.sleeping }))
      })
      case 'settings': {
        const { customThemes, shortcuts, hiddenTiles, welcomed, ...rest } = this.settings
        return j({ ...rest, customThemes: (customThemes ?? []).map((t) => t.name) })
      }
      case 'set_settings': {
        const p = parsed()
        const sensitive = (['adblock', 'offerPasswords', 'rememberPageText'] as const).filter((k) => typeof p[k] === 'boolean' && p[k] !== this.settings[k])
        if (sensitive.length) await ask(`Change ${sensitive.map((k) => ({ adblock: 'ad blocking', offerPasswords: 'saving passwords', rememberPageText: 'remembering page text' })[k] + (p[k] ? ' → on' : ' → off')).join(', ')}?`)
        const ok: Partial<Settings> = {}
        const bools = ['sounds', 'adblock', 'rememberPageText', 'offerPasswords', 'appRail', 'aiSelectMenu'] as const
        for (const k of bools) if (typeof p[k] === 'boolean') (ok as any)[k] = p[k]
        if (typeof p.theme === 'string') {
          const ids = ['abyss', 'ion', 'cartridge', 'aurora', 'synthwave', 'pixel', 'chamber', 'frost', ...(this.settings.customThemes ?? []).map((t) => t.id)]
          const byName = (this.settings.customThemes ?? []).find((t) => t.name.toLowerCase() === p.theme.toLowerCase())?.id
          const id = ids.includes(p.theme) ? p.theme : byName ?? (p.theme.toLowerCase() === '8-bit' ? 'pixel' : p.theme.toLowerCase() === 'test chamber' ? 'chamber' : p.theme.toLowerCase())
          if (!ids.includes(id)) throw new Error('Unknown theme. Use action themes to list them.')
          ok.theme = id
        }
        if (p.tabLayout === 'top' || p.tabLayout === 'side') ok.tabLayout = p.tabLayout
        if (['duckduckgo', 'google', 'brave', 'bing'].includes(p.searchEngine)) ok.searchEngine = p.searchEngine
        if (Number.isFinite(p.archiveAfterHours)) ok.archiveAfterHours = Math.max(0, Math.min(720, Number(p.archiveAfterHours)))
        if (p.limits && typeof p.limits === 'object') {
          const L = { ...this.settings.limits }
          for (const [k, v] of Object.entries(p.limits)) if (k in L && typeof v === typeof (L as any)[k]) (L as any)[k] = v
          ok.limits = L
        }
        if (!Object.keys(ok).length) throw new Error('Nothing to change: unknown keys or wrong value types.')
        this.api.setSettings(ok)
        return 'Changed: ' + j(ok)
      }
      case 'open': {
        const url = this.resolveInput(String(a.query ?? ''))
        if (url === NEWTAB) throw new Error('Give an address in query.')
        const t = this.active
        if (a.on === false && t && !isInternal(t.url)) { t.navigate(url); this.pushState(); return `Loaded ${url} in tab ${t.id}.` }
        const n = this.newTab(url)
        this.send('ai-open-panel', null) // keep the chat next to the page
        return `Opened ${url} in tab ${n.id}.`
      }
      case 'google': {
        if (!String(a.query ?? '').trim()) throw new Error('Give the words to search for in query.')
        const n = this.newTab('https://www.google.com/search?q=' + encodeURIComponent(String(a.query)))
        this.send('ai-open-panel', null)
        return `Opened a Google search for "${a.query}" in tab ${n.id}.`
      }
      case 'translate_page': {
        const n = await this.api.translatePage(a.name ? String(a.name) : undefined, a.tab_id ? Number(a.tab_id) : undefined)
        return `Translating ${n} pieces of text into ${a.name || this.settings.translateTo || 'English'} (shown in the page as they arrive).`
      }
      case 'watch_page': {
        const p = parsed() as { url?: string; condition?: string; every_minutes?: number }
        const t = a.tab_id ? this.tabs.find((x) => x.id === Number(a.tab_id)) : this.active
        const url = p.url || (t && !isInternal(t.url) ? t.url : '')
        if (!url || !p.condition) throw new Error('json needs condition and either url or a tab_id.')
        await ask(`Watch ${url.replace(/^https?:\/\//, '').slice(0, 60)} and tell you when: ${p.condition}?`)
        const w = watches.add({ url, title: t?.url === url ? t.title : url, condition: p.condition, every: p.every_minutes, identity: t?.identity ?? this.defaultIdentity(this.activeSpace) })
        return `Watching it every ${w.every} min (while Abyss is open). The user gets a notification when it happens; they see it in the Watches tab on the full AI page.`
      }
      case 'watches': return j(watches.list().map((w) => ({ id: w.id, title: w.title, condition: w.condition, every: w.every, status: w.status, last: w.note })))
      case 'watch_remove': {
        const w = watches.list().find((x) => x.id === a.name || x.title.toLowerCase().includes(String(a.name ?? '').toLowerCase()))
        if (!w) throw new Error('No such watch. Use action watches.')
        await ask(`Stop watching "${w.title.slice(0, 60)}"?`)
        watches.remove(w.id)
        return 'Removed.'
      }
      case 'activate_tab': { const t = tab(); if (t.spaceId !== this.activeSpace) this.api.switchSpace(t.spaceId); this.activate(t.id); return 'Done.' }
      case 'close_tab': tab(); this.api.close(Number(a.tab_id)); return 'Closed (reopen_closed_tab brings it back).'
      case 'reopen_closed_tab': this.api.reopenClosed(); return 'Done.'
      case 'pin_tab': tab(); this.api.togglePin(Number(a.tab_id)); return 'Pin toggled.'
      case 'mute_tab': tab(); this.api.toggleMute(Number(a.tab_id)); return 'Mute toggled.'
      case 'sleep_tab': tab(); this.api.sleepTab(Number(a.tab_id)); return 'Put to sleep.'
      case 'duplicate_tab': tab(); this.api.duplicate(Number(a.tab_id)); return 'Duplicated.'
      case 'move_tab_to_space': tab(); this.api.moveTabToSpace(Number(a.tab_id), space().id); return 'Moved.'
      case 'split_with': tab(); this.api.splitWith(Number(a.tab_id)); return 'Split view on.'
      case 'unsplit': this.api.unsplit(); return 'Split view off.'
      case 'zoom': this.api.zoom(a.on === false ? -1 : 1); return 'Zoomed.'
      case 'create_space': { await ask(`Create a Space called "${a.name || 'Space'}"?`); const s = this.api.addSpace(String(a.name || 'Space'), String(a.color || '#22d3ee')); return 'Created Space ' + j({ id: s.id, name: s.name }) }
      case 'update_space': {
        const s = space()
        const p: Partial<Space> = {}
        if (a.name) p.name = String(a.name).slice(0, 40)
        if (/^#[0-9a-f]{6}$/i.test(a.color ?? '')) p.color = a.color
        if (a.profile_id) p.account = profile().id
        await this.api.updateSpace(s.id, p)
        return 'Updated.'
      }
      case 'switch_space': this.api.switchSpace(space().id); return 'Switched.'
      case 'delete_space': { const s = space(); await ask(`Delete the Space "${s.name}" and close its tabs?`); this.api.removeSpace(s.id); return 'Deleted.' }
      case 'create_profile': { await ask(`Create a profile called "${a.name || 'Profile'}"?`); const p = this.api.addAccount(String(a.name || 'Profile'), /^#[0-9a-f]{6}$/i.test(a.color ?? '') ? a.color : undefined); return 'Created profile ' + j({ id: p.id, name: p.name }) }
      case 'update_profile': {
        const p = profile()
        const patch: Record<string, unknown> = {}
        if (a.name) patch.name = String(a.name).slice(0, 40)
        if (/^#[0-9a-f]{6}$/i.test(a.color ?? '')) patch.color = a.color
        if (typeof a.on === 'boolean' && a.on !== p.vpn) { await ask(`Turn the VPN ${a.on ? 'on' : 'off'} for the profile "${p.name}"?`); patch.vpn = a.on }
        await this.api.updateAccount(p.id, patch)
        return 'Updated.'
      }
      case 'set_default_profile': { const p = profile(); await this.api.updateSpace(this.activeSpace, { account: p.id }); return `New tabs in this Space now open as ${p.name}.` }
      case 'delete_profile': {
        const p = profile()
        await ask(`Delete the profile "${p.name}"? Its logins, cookies and site data are erased.`)
        await this.api.removeAccount(p.id)
        return 'Deleted.'
      }
      case 'themes': return j({ current: this.settings.theme, built_in: ['abyss', 'ion', 'cartridge', 'aurora', 'synthwave', 'pixel (8-Bit)', 'chamber (Test Chamber)', 'frost'], yours: (this.settings.customThemes ?? []).map((t) => ({ id: t.id, name: t.name })) })
      case 'create_theme': {
        const t = parsed()
        await ask(`Add and apply the theme "${String(t?.name ?? 'new theme').slice(0, 40)}"?`)
        let note = ''
        if (t?.background?.image_url) { // keep a copy, so the theme doesn't depend on that website
          try { t.background = { ...t.background, file: await themeAssets.saveFromUrl(String(t.background.image_url), this.sessionFor(this.dockIdentity())), image_url: undefined } }
          catch (e: any) { note = ` The background picture couldn't be downloaded (${e?.message ?? e}); use another address or an svg.`; delete t.background.image_url }
        }
        this.send('ai-theme', t)
        return 'Created and applied (the user can edit it in Settings > Theme).' + note
      } 'Created and applied (the user can edit it in Settings > Theme).'
      case 'theme_background': {
        const t = (this.settings.customThemes ?? []).find((x) => x.name.toLowerCase() === String(a.name ?? '').toLowerCase() || x.id === a.name)
        if (!t) throw new Error('No theme of yours by that name (built-in themes keep their pattern; make your own with create_theme).')
        const b = parsed() as { file?: string; image_url?: string; svg?: string; css?: string; dim?: number }
        await ask(`Change the background of your theme "${t.name}"?`)
        if (b.image_url && !b.file) b.file = await themeAssets.saveFromUrl(String(b.image_url), this.sessionFor(this.dockIdentity()))
        const dim = Math.max(0, Math.min(80, Number(b.dim ?? 25) || 0))
        const bg = b.file && /^bg-[a-z0-9]+\.(jpg|png|webp|gif|avif)$/.test(b.file) && themeAssets.read(b.file) ? { kind: 'image' as const, value: b.file, dim }
          : /^<svg[\s>]/i.test(String(b.svg ?? '').trim()) ? { kind: 'svg' as const, value: String(b.svg).trim().slice(0, 400_000), dim }
          : b.css && /gradient\(/i.test(b.css) && !/url\s*\(|;|[{}]/i.test(b.css) ? { kind: 'css' as const, value: String(b.css).slice(0, 4000), dim } : null
        if (!bg) throw new Error('json needs one of: file (a saved picture), image_url, svg, or css gradients.')
        this.api.setSettings({ customThemes: (this.settings.customThemes ?? []).map((x) => (x.id === t.id ? { ...x, bg } : x)), theme: t.id })
        return `New background set on "${t.name}" and applied.`
      }
      case 'delete_theme': {
        const t = (this.settings.customThemes ?? []).find((x) => x.name.toLowerCase() === String(a.name ?? '').toLowerCase() || x.id === a.name)
        if (!t) throw new Error('No theme of yours by that name. Built-in themes cannot be deleted.')
        await ask(`Delete your theme "${t.name}"?`)
        this.api.themeDelete(t.id)
        return 'Deleted.'
      }
      case 'bookmarks': return j(store.bookmarks().slice(0, 200))
      case 'bookmark_active_tab': return this.api.toggleBookmark() ? 'Bookmarked.' : 'Bookmark removed (or no web page in front).'
      case 'history': {
        const q = String(a.query ?? '').toLowerCase()
        return j(store.recentHistory(2000).filter((h) => !q || (h.title + ' ' + h.url).toLowerCase().includes(q)).slice(0, 60).map((h) => ({ ...h, last: new Date(h.last).toLocaleString() })))
      }
      case 'search_visited_pages': return j(store.searchPages(String(a.query ?? ''), 15))
      case 'clear_history': await ask('Clear all browsing history?'); store.clearHistory(); return 'History cleared.'
      case 'clear_downloads': this.api.clearDownloads(); return 'Finished downloads removed from the list (files stay on disk).'
      case 'clear_page_text': await ask('Forget the remembered text of every page you visited (Search everything)?'); store.clearPages(); return 'Cleared.'
      case 'vpn_status': return j(vpn.vpnState())
      case 'vpn_servers': return j((await vpn.servers()).slice(0, 80))
      case 'vpn_connect': await ask('Turn the VPN on?'); return j(await vpn.connect(a.name ? String(a.name) : undefined))
      case 'vpn_disconnect': await ask('Turn the VPN off?'); return j(await vpn.disconnect())
      case 'check_updates': return j(updater.check())
      case 'extensions': return j(ext.list())
      case 'open_game_hub': this.api.openGameHub(); return 'Opened.'
    }
    throw new Error('Unknown action ' + action)
  }

  private agentHost(): AgentHost {
    // eslint-disable-next-line prefer-const
    let host: AgentHost
    const loaded = async (t: Tab) => {
      for (let i = 0; i < 50 && t.wc && t.wc.isLoading(); i++) await new Promise((r) => setTimeout(r, 200))
    }
    const find = (id: number) => {
      const t = this.tabs.find((x) => x.id === id && x.spaceId === this.activeSpace)
      if (!t || isInternal(t.url)) throw new Error(`There is no web page open in tab ${id}. Call list_tabs.`)
      return t
    }
    host = {
      tabs: () => this.tabs.filter((t) => t.spaceId === this.activeSpace && !isInternal(t.url)).map((t) => ({ id: t.id, title: t.title, url: t.url, active: t === this.active })),
      show: async (id) => {
        const t = find(id)
        if (this.active !== t) {
          this.activate(t.id)
          this.send('ai-open-panel', null) // the user keeps seeing the steps (and permission questions) next to the page
        }
        t.ensureView()
        await loaded(t)
        if (!t.wc) throw new Error('That tab could not be woken up.')
        return t.wc
      },
      open: async (url) => {
        const t = this.newTab(this.resolveInput(url))
        this.send('ai-open-panel', null)
        await new Promise((r) => setTimeout(r, 300))
        await loaded(t)
        return t.id
      },
      navigate: (id, url) => { find(id).navigate(this.resolveInput(url)); this.pushState() },
      canvas: () => this.canvasPage(),
      browser: (action, a) => this.browserAction(action, a, (q) => host.confirm(q)),
      imageSearch: async (query, count, wide) => {
        if (!query.trim()) throw new Error('Say what to search for.')
        const found = await imageTools.search(query, this.sessionFor(this.defaultIdentity(this.activeSpace)), count, wide)
        if (!found.length) return 'No pictures found. Try other words.'
        return found.map((f) => `${f.n}. ${f.url}${f.width ? ` (${f.width}x${f.height})` : ''}${f.title ? ' — ' + f.title.slice(0, 80) : ''} [${f.source}]`).join('\n')
      },
      imageView: async (src) => {
        const raw = await imageTools.load(src, this.sessionFor(this.dockIdentity()))
        return (await imageTools.process(this.ui.webContents, raw, { width: 1024 })).url
      },
      imageEdit: async (src, ops) => {
        const raw = await imageTools.load(src, this.sessionFor(this.dockIdentity()))
        const out = await imageTools.process(this.ui.webContents, raw, ops as imageTools.Ops)
        const file = themeAssets.saveDataUrl(out.url)
        const preview = (await imageTools.process(this.ui.webContents, out.url, { width: 1024 })).url
        return { file, preview, width: out.width, height: out.height }
      },
      confirm: (question) => new Promise<boolean>((resolve) => {
        const id = this.confirmSeq++
        this.confirms.set(id, resolve)
        this.send('ai-open-panel', null)
        this.send('ai-confirm', { id, question })
      })
    }
    return host
  }

  /** A Canvas tab to run API reads in: the given one, the active one, or any in this Space (woken if asleep). */
  async canvasPage(tabId?: number): Promise<Electron.WebContents> {
    const inSpace = this.tabs.filter((t) => t.spaceId === this.activeSpace && canvas.isCanvas(t.url))
    const t = inSpace.find((x) => x.id === tabId) ?? (this.active && canvas.isCanvas(this.active.url) ? this.active : inSpace[0])
    if (!t) throw new Error('Open Canvas (your school\'s instructure.com page) in a tab first.')
    if (!t.wc) { t.ensureView(); await new Promise((r) => setTimeout(r, 3000)) }
    for (let i = 0; i < 40 && t.wc?.isLoading(); i++) await new Promise((r) => setTimeout(r, 200))
    if (!t.wc) throw new Error('The Canvas tab could not be woken up.')
    return t.wc
  }

  googleExport(t: Tab, asPdf: boolean): Promise<content.GoogleExport> {
    const ses = this.sessionFor(t.identity)
    return content.googleExport((u) => ses.fetch(u, { credentials: 'include' }), t.url, t.title, asPdf)
  }

  async aiImage(tab: Tab, src: string): Promise<void> {
    try {
      const r = await this.sessionFor(tab.spaceId).fetch(src)
      const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0]
      if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) throw new Error('unsupported')
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length > 4.5e6) throw new Error('too big')
      this.send('ai-attach', { image: `data:${type};base64,` + buf.toString('base64'), page: { title: tab.title, url: tab.url } })
    } catch {
      this.aiCapture() // fall back to a screenshot of the tab
    }
  }

  async savePage(tab: Tab): Promise<void> {
    const r = await dialog.showSaveDialog({ defaultPath: (tab.title || 'page').replace(/[\\/:*?"<>|]/g, '_') + '.html' })
    if (!r.canceled && r.filePath) tab.wc?.savePage(r.filePath, 'HTMLComplete')
  }

  popOutVideo(tab: Tab): void {
    tab.wc?.executeJavaScript(`(() => {
      const v = [...document.querySelectorAll('video')].sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];
      if (!v) return false;
      v.disablePictureInPicture = false;
      return v.requestPictureInPicture().then(() => true);
    })()`, true).catch(() => {})
  }

  // ---------- split view ----------
  splitWith(a: number, b: number): void {
    const A = this.tabs.find((t) => t.id === a)
    const Bt = this.tabs.find((t) => t.id === b)
    if (!A || !Bt || A === Bt || isInternal(A.url) || isInternal(Bt.url) || A.spaceId !== Bt.spaceId) return
    this.split = [a, b]
    A.ensureView()
    Bt.ensureView()
    this.activate(a)
  }

  // ---------- link peek (Shift+click a link) ----------
  async openPeek(tab: Tab, url: string): Promise<void> {
    if (!/^https?:/i.test(url)) return
    if (this.peek) { this.peek.view.webContents.loadURL(url).catch(() => {}); return }
    const view = new WebContentsView({ webPreferences: { session: this.sessionFor(tab.identity), sandbox: true, contextIsolation: true } })
    view.setBackgroundColor('#ffffffff')
    view.setBorderRadius(12)
    const wc = view.webContents
    wc.setWindowOpenHandler(({ url: u }) => { this.newTab(u, { background: true, after: tab, identity: tab.identity }); return { action: 'deny' } })
    wc.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); this.closePeek() } })
    const info = () => { if (this.peek?.view === view) this.send('peek', { url: wc.getURL() || url, title: wc.getTitle(), loading: wc.isLoading() }) }
    wc.on('page-title-updated', info)
    wc.on('did-navigate', info)
    wc.on('did-stop-loading', info)
    let shot = ''
    try { if (tab.wc) shot = (await tab.wc.capturePage()).toDataURL() } catch { /* no backdrop */ }
    this.peek = { view, tab }
    this.send('peek', { url, title: '', loading: true, shot })
    this.showActive()
    await prepareLoad(wc)
    wc.loadURL(url).catch(() => {})
  }

  closePeek(refresh = true): void {
    const p = this.peek
    if (!p) return
    this.peek = null
    if (this.win.contentView.children.includes(p.view)) this.win.contentView.removeChildView(p.view)
    releaseIdentity(p.view.webContents)
    p.view.webContents.close({ waitForBeforeUnload: false })
    this.send('peek', null)
    if (refresh) this.showActive()
  }

  // ---------- video over games: an always-on-top mini player that can let clicks through ----------
  videoOverGames(tab: Tab): void {
    const view = tab.view
    if (!view) return
    this.endMini(false)
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const w = 512, h = 288
    const win = new BaseWindow({
      width: w, height: h, x: area.x + area.width - w - 24, y: area.y + area.height - h - 24,
      frame: false, resizable: true, minimizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: true, backgroundColor: '#000000', title: 'Abyss · video over games',
      icon: join(app.getAppPath(), 'resources', 'icon.png')
    })
    // 'screen-saver' is the highest level: stays over games in borderless/windowed mode
    // (nothing can draw over exclusive fullscreen)
    win.setAlwaysOnTop(true, 'screen-saver')
    if (this.win.contentView.children.includes(view)) this.win.contentView.removeChildView(view)
    win.contentView.addChildView(view)
    const fit = () => { const b = win.getContentBounds(); view.setBounds({ x: 0, y: 0, width: b.width, height: b.height }) }
    fit()
    win.on('resize', fit)
    win.on('closed', () => { if (this.mini?.win === win) this.endMini() })
    tab.popped = true
    this.mini = { win, tab, through: false }
    globalShortcut.register('CommandOrControl+Alt+V', () => this.miniCmd('through'))
    view.webContents.send('abyss-mini', true)
    fillMini(view.webContents)
    this.showActive()
    this.pushTab(tab)
  }

  miniCmd(cmd: string): void {
    const m = this.mini
    if (!m) return
    if (cmd === 'through') {
      m.through = !m.through
      m.win.setIgnoreMouseEvents(m.through)
      if (m.through && m.win.getOpacity() > 0.9) m.win.setOpacity(0.85)
      m.tab.wc?.send('abyss-mini-through', m.through)
    } else if (cmd === 'opacity') {
      const steps = [1, 0.85, 0.7, 0.5]
      const i = steps.findIndex((s) => Math.abs(s - m.win.getOpacity()) < 0.03)
      m.win.setOpacity(steps[(i + 1) % steps.length])
    } else if (cmd === 'back') {
      const t = m.tab
      this.endMini()
      this.activate(t.id)
      this.win.focus()
    } else if (cmd === 'close') this.endMini()
  }

  endMini(refresh = true): void {
    const m = this.mini
    if (!m) return
    this.mini = null
    globalShortcut.unregister('CommandOrControl+Alt+V')
    m.tab.popped = false
    const v = m.tab.view
    if (v && !m.win.isDestroyed() && m.win.contentView.children.includes(v)) m.win.contentView.removeChildView(v)
    if (!m.win.isDestroyed()) m.win.destroy()
    if (v && !v.webContents.isDestroyed()) {
      v.webContents.send('abyss-mini', false)
      v.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true).catch(() => {})
    }
    if (refresh) { this.showActive(); this.pushTab(m.tab) }
  }

  /** Side apps use the account of the current Space (the first account if that Space is private). */
  dockIdentity(): string {
    const id = this.defaultIdentity(this.activeSpace)
    return isPrivate(id) ? this.accounts[0]?.id ?? id : id
  }

  // ---------- downloads ----------
  onDownload(item: Electron.DownloadItem): void {
    const id = String(Date.now() + Math.random())
    const dir = app.getPath('downloads')
    const { name, ext } = parse(item.getFilename())
    let path = join(dir, name + ext)
    for (let i = 1; existsSync(path); i++) path = join(dir, `${name} (${i})${ext}`)
    item.setSavePath(path)
    const push = () => {
      const d: DownloadInfo = {
        id, file: parse(path).base, path,
        received: item.getReceivedBytes(), total: item.getTotalBytes(),
        state: item.getState()
      }
      this.downloads.set(id, d)
      this.send('downloads', [...this.downloads.values()].reverse())
    }
    item.on('updated', push)
    item.on('done', push)
    push()
    this.send('command', 'downloads-started')
  }

  // ---------- permissions ----------
  askPermission(wc: WebContents, permission: string, cb: (ok: boolean) => void, url: string): void {
    if (ALWAYS.has(permission)) return cb(true)
    if (!ASK.has(permission)) return cb(false)
    let origin = ''
    try { origin = new URL(url).origin } catch { return cb(false) }
    const key = origin + '|' + permission
    if (key in this.permMemory) return cb(this.permMemory[key])
    const tab = this.tabs.find((t) => t.wc === wc) ?? null
    const ask: PermissionAsk = { id: this.permSeq++, tabId: tab?.id ?? null, origin, permission }
    this.pendingPerms.set(ask.id, (ok) => {
      this.permMemory[key] = ok
      store.writeJson('permissions.json', this.permMemory)
      cb(ok)
    })
    this.send('permission', ask)
  }

  // ---------- persistence ----------
  restore(): void {
    const s = store.readJson<SavedSession | null>('session.json', null)
    this.spaces = s?.spaces?.length ? s.spaces : [{ id: 'main', name: 'Main', color: '#22d3ee' }]
    this.privateVpn = !!s?.privateVpn
    if (s?.accounts?.length) this.accounts = s.accounts
    else {
      // 0.2 → 0.3: logins lived in Spaces. Each Space's cookie jar becomes an account, nothing is lost.
      this.accounts = this.spaces.map((sp, i) => ({
        id: sp.id,
        name: sp.id === 'main' ? 'Main' : sp.name,
        color: sp.color || COLORS[i % COLORS.length],
        vpn: !!sp.vpn,
        partition: 'persist:space-' + sp.id
      }))
      for (const sp of this.spaces) { sp.account = sp.id; delete sp.vpn }
    }
    this.activeSpace = this.spaces.some((x) => x.id === s?.activeSpace) ? s!.activeSpace : this.spaces[0].id
    let active: Tab | null = null
    for (const t of s?.tabs ?? []) {
      if (!this.spaces.some((x) => x.id === t.spaceId)) continue
      const identity = t.identity && this.identityExists(t.identity) && !isPrivate(t.identity) ? t.identity : this.defaultIdentity(t.spaceId)
      const tab = new Tab(t.spaceId, identity, t.url, this.sessionFor(identity), this.hooks, t.title)
      tab.pinned = t.pinned
      tab.favicon = t.favicon
      if (t.lastActive) tab.lastActive = t.lastActive
      this.tabs.push(tab)
      if (t.active) this.activeBySpace.set(t.spaceId, tab.id)
      if (t.active && t.spaceId === this.activeSpace) active = tab
    }
    if (!this.tabs.some((t) => t.spaceId === this.activeSpace)) this.newTab()
    else this.activate((active ?? this.tabs.find((t) => t.spaceId === this.activeSpace)!).id)
  }

  save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 800)
  }

  saveNow(): void {
    const actives = new Set(this.activeBySpace.values())
    const data: SavedSession = {
      spaces: this.spaces,
      activeSpace: this.activeSpace,
      accounts: this.accounts,
      privateVpn: this.privateVpn,
      // Incognito and Guest tabs are never written to disk.
      tabs: this.tabs.filter((t) => !isPrivate(t.identity)).map((t) => ({ spaceId: t.spaceId, identity: t.identity, url: t.url, title: t.title, pinned: t.pinned, favicon: t.favicon, active: actives.has(t.id), lastActive: t.lastActive }))
    }
    store.writeJson('session.json', data)
  }

  saveSettings(): void {
    store.writeJson('settings.json', this.settings)
  }

  // ---------- UI messaging ----------
  send(channel: string, data?: unknown): void {
    if (!this.ui.webContents.isDestroyed()) this.ui.webContents.send(channel, data)
  }

  state(): BrowserState {
    return {
      tabs: this.tabs.map((t) => t.info()),
      activeId: this.active?.id ?? null,
      spaces: this.spaces,
      activeSpace: this.activeSpace,
      accounts: this.accounts,
      privateVpn: this.privateVpn,
      fullscreen: this.fullscreen,
      split: this.splitPair() ? this.split : null
    }
  }

  pushState(): void { this.send('state', this.state()) }
  pushTab(t: Tab): void { this.send('tab', t.info()) }
  pushAll(): void {
    this.pushState()
    this.send('settings', this.settings)
    this.send('vpn', vpn.vpnState())
    this.send('update', updater.updateState())
    this.send('dock', this.dock.state())
  }

  // ---------- API exposed to the UI ----------
  api = {
    newTab: (url?: string, identity?: string) => { this.newTab(url ? this.resolveInput(url) : NEWTAB, { identity }) },
    navigate: (text: string) => {
      const t = this.active ?? this.newTab()
      t.navigate(this.resolveInput(text))
      this.showActive()
      this.pushState()
    },
    activate: (id: number) => this.activate(id),
    reopenClosed: () => this.reopenClosed(),
    close: (id: number) => this.close(id),
    back: () => this.active?.wc?.navigationHistory.goBack(),
    forward: () => this.active?.wc?.navigationHistory.goForward(),
    reload: () => {
      const t = this.active
      if (t?.wc) t.loading ? t.wc.stop() : t.wc.reload()
      else if (t) { t.ensureView(); this.showActive() }
    },
    togglePin: (id: number) => {
      const t = this.tabs.find((x) => x.id === id)
      if (!t) return
      t.pinned = !t.pinned
      this.tabs = [...this.tabs.filter((x) => x.pinned), ...this.tabs.filter((x) => !x.pinned)]
      this.pushState(); this.save()
    },
    toggleMute: (id: number) => {
      const t = this.tabs.find((x) => x.id === id)
      if (!t) return
      t.muted = !t.muted
      t.wc?.setAudioMuted(t.muted)
      this.pushTab(t)
    },
    sleepTab: (id: number) => { const t = this.tabs.find((x) => x.id === id); if (t) this.sleepTab(t, 0) },
    duplicate: (id: number) => { const t = this.tabs.find((x) => x.id === id); if (t) this.newTab(t.url, { after: t, spaceId: t.spaceId }) },
    moveTab: (id: number, toIndex: number) => {
      const t = this.tabs.find((x) => x.id === id)
      if (!t) return
      const space = this.tabs.filter((x) => x.spaceId === t.spaceId && x !== t)
      space.splice(toIndex, 0, t)
      this.tabs = [...this.tabs.filter((x) => x.spaceId !== t.spaceId), ...space]
      this.pushState(); this.save()
    },
    moveTabToSpace: (id: number, spaceId: string) => {
      const t = this.tabs.find((x) => x.id === id)
      if (!t || t.spaceId === spaceId || !this.spaces.some((s) => s.id === spaceId)) return
      const wasActive = this.active === t
      t.spaceId = spaceId // logins belong to the account, so the tab moves as it is
      if (wasActive) {
        const next = this.tabs.filter((x) => x.spaceId === this.activeSpace).sort((a, b) => b.lastActive - a.lastActive)[0]
        if (next) this.activate(next.id)
        else this.newTab(NEWTAB)
      }
      this.pushState(); this.save()
    },
    openAs: (id: number, identity: string) => {
      const t = this.tabs.find((x) => x.id === id)
      if (!t || !this.identityExists(identity)) return
      this.newTab(isInternal(t.url) ? NEWTAB : t.url, { after: t, spaceId: t.spaceId, identity })
    },
    // accounts
    addAccount: (name: string, color?: string) => {
      const id = 'a' + Math.random().toString(36).slice(2, 8)
      const acct: Account = { id, name: name.trim() || 'Account ' + (this.accounts.length + 1), color: color || COLORS[this.accounts.length % COLORS.length], vpn: false, partition: 'persist:acct-' + id }
      this.accounts.push(acct)
      this.newTab(NEWTAB, { identity: id })
      return acct
    },
    updateAccount: async (id: string, patch: Partial<Account>) => {
      const a = this.accounts.find((x) => x.id === id)
      if (!a) return
      Object.assign(a, patch, { id, partition: a.partition })
      if ('vpn' in patch) await vpn.routeSession(this.sessionFor(id), !!a.vpn)
      for (const t of this.tabs.filter((t) => t.identity === id)) this.pushTab(t)
      this.pushState(); this.save()
    },
    removeAccount: async (id: string) => {
      if (this.accounts.length < 2) return
      const a = this.accounts.find((x) => x.id === id)
      if (!a) return
      for (const t of this.tabs.filter((t) => t.identity === id)) this.close(t.id)
      const s = this.sessionFor(id)
      await s.clearStorageData().catch(() => {})
      await s.clearCache().catch(() => {})
      this.accounts = this.accounts.filter((x) => x.id !== id)
      this.sessions.delete(id)
      for (const sp of this.spaces) if (sp.account === id) sp.account = this.accounts[0].id
      this.pushState(); this.save()
    },
    addGoogleAccount: () => {
      const id = 'a' + Math.random().toString(36).slice(2, 8)
      this.accounts.push({ id, name: 'Google account', color: COLORS[this.accounts.length % COLORS.length], vpn: false, partition: 'persist:acct-' + id })
      this.newTab(google.SIGN_IN_URL, { identity: id })
      return id
    },
    googleSignIn: (id: string) => { if (this.accounts.some((a) => a.id === id)) this.newTab(google.SIGN_IN_URL, { identity: id }) },
    googleSignOut: async (id: string) => {
      const acct = this.accounts.find((a) => a.id === id)
      if (!acct) return
      await google.signOut(this.sessionFor(id))
      acct.google = undefined
      for (const t of this.tabs.filter((t) => t.identity === id && /google\.|youtube\.com/.test(t.url))) t.wc?.reload()
      this.pushState(); this.save()
    },
    clearAccountData: async (id: string) => {
      await this.sessionFor(id).clearStorageData()
      await this.sessionFor(id).clearCache()
      const acct = this.accounts.find((a) => a.id === id)
      if (acct?.google) { acct.google = undefined; this.pushState(); this.save() }
    },
    setPrivateVpn: async (on: boolean) => {
      this.privateVpn = on
      for (const id of ['incognito', 'guest']) if (this.sessions.has(id)) await vpn.routeSession(this.sessions.get(id)!, on)
      this.pushState(); this.save()
    },
    zoom: (dir: number) => { if (this.active) this.zoom(this.active, dir) },
    setContentBounds: (b: { x: number; y: number; width: number; height: number }) => {
      this.content = { x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) }
      this.layoutTab()
    },
    setOverlay: (on: boolean) => this.setOverlay(on),
    focusPage: () => this.active?.view?.webContents.focus(),
    find: (text: string, forward = true, findNext = false) => {
      const wc = this.active?.wc
      if (!wc) return
      if (!text) wc.stopFindInPage('clearSelection')
      else wc.findInPage(text, { forward, findNext })
    },
    stopFind: () => this.active?.wc?.stopFindInPage('clearSelection'),
    suggest: (q: string) => {
      const s = store.suggest(q)
      const ql = q.toLowerCase()
      const tabs = this.tabs
        .filter((t) => t !== this.active && (t.title.toLowerCase().includes(ql) || t.url.toLowerCase().includes(ql)))
        .slice(0, 3)
        .map((t) => ({ url: t.url, title: t.title, kind: 'tab' as const, tabId: t.id }))
      return [...tabs, ...s]
    },
    topSites: () => store.topSites(8),
    history: () => store.recentHistory(),
    clearHistory: () => store.clearHistory(),
    bookmarks: () => store.bookmarks(),
    toggleBookmark: () => {
      const t = this.active
      if (!t || isInternal(t.url)) return false
      const on = store.toggleBookmark(t.url, t.title)
      this.send('bookmarked', on)
      return on
    },
    isBookmarked: (url: string) => store.isBookmarked(url),
    totals: () => ({ blocked: store.stat('blocked') }),
    // spaces
    addSpace: (name: string, color: string) => {
      const sp: Space = { id: Math.random().toString(36).slice(2, 8), name, color, account: this.defaultIdentity(this.activeSpace) }
      this.spaces.push(sp)
      this.activeSpace = sp.id
      this.newTab(NEWTAB, { spaceId: sp.id })
      return sp
    },
    updateSpace: async (id: string, patch: Partial<Space>) => {
      const sp = this.spaces.find((s) => s.id === id)
      if (!sp) return
      Object.assign(sp, patch, { id })
      this.pushState(); this.save()
    },
    removeSpace: (id: string) => {
      if (this.spaces.length < 2) return
      for (const t of this.tabs.filter((t) => t.spaceId === id)) { if (t.view) this.win.contentView.removeChildView(t.view); t.destroyView() }
      this.tabs = this.tabs.filter((t) => t.spaceId !== id)
      this.spaces = this.spaces.filter((s) => s.id !== id)
      if (this.activeSpace === id) this.api.switchSpace(this.spaces[0].id)
      this.pushState(); this.save()
    },
    switchSpace: (id: string) => {
      if (!this.spaces.some((s) => s.id === id)) return
      this.activeSpace = id
      const t = this.active ?? this.tabs.find((x) => x.spaceId === id)
      if (t) this.activate(t.id)
      else this.newTab(NEWTAB, { spaceId: id })
    },

    // settings
    setSettings: (patch: Partial<Settings>) => {
      const prev = this.settings
      this.settings = { ...prev, ...patch, limits: { ...prev.limits, ...(patch.limits || {}) } }
      if (patch.adblock !== undefined) adblock.setEnabled(patch.adblock)
      if (patch.allowlist) adblock.setAllowlist(patch.allowlist)
      if (patch.limits) control.setLimits(this.settings.limits)
      this.saveSettings()
      this.send('settings', this.settings)
      return this.settings
    },
    // the layer draws menus and tooltips in the current theme's colours
    setLayerTheme: (vars: Record<string, string>) => { this.layer.vars = Object.fromEntries(Object.entries(vars ?? {}).filter(([k, v]) => /^--[\w-]+$/.test(k) && typeof v === 'string')) },
    tip: (text: string | null, box?: { x: number; y: number; width: number; height: number }) => this.layer.tip(text, box),
    setTitleBar: (color: string, symbol: string) => {
      try { this.win.setTitleBarOverlay({ color, symbolColor: symbol, height: 40 }) } catch { /* unsupported */ }
      nativeTheme.themeSource = 'dark'
    },
    toggleSiteShield: () => {
      const t = this.active
      if (!t || isInternal(t.url)) return
      let host = ''
      try { host = new URL(t.url).hostname.replace(/^www\./, '') } catch { return }
      const list = new Set(this.settings.allowlist)
      if (list.has(host)) list.delete(host)
      else list.add(host)
      this.api.setSettings({ allowlist: [...list] })
      t.wc?.reload()
    },
    resolvePermission: (id: number, ok: boolean) => {
      this.pendingPerms.get(id)?.(ok)
      this.pendingPerms.delete(id)
    },
    openDownload: (path: string) => shell.openPath(path),
    showDownload: (path: string) => shell.showItemInFolder(path),
    clearDownloads: () => {
      for (const [k, d] of this.downloads) if (d.state !== 'progressing') this.downloads.delete(k)
      this.send('downloads', [...this.downloads.values()].reverse())
    },
    popOut: () => { if (this.active) this.popOutVideo(this.active) },
    init: () => { this.pushAll(); return true },
    // passwords
    pwOfferReply: (id: number, answer: 'save' | 'never' | 'later') => {
      const o = this.pwOffers.get(id)
      this.pwOffers.delete(id)
      if (!o) return
      if (answer === 'save') passwords.save(o.origin, o.username, o.password)
      if (answer === 'never') passwords.neverSave(o.origin)
    },
    pwList: (q?: string) => passwords.list(q ?? ''),
    pwReveal: (id: number) => passwords.get(id)?.password ?? '',
    pwCopy: (id: number, what: 'username' | 'password') => {
      const c = passwords.get(id)
      if (!c) return
      clipboard.writeText(what === 'password' ? c.password : c.username)
      if (what === 'password') setTimeout(async () => { if ((await clipboard.readText()) === c.password) clipboard.clear() }, 30_000) // wipe the copied password after 30 s
    },
    pwUpdate: (id: number, username: string, password?: string) => passwords.update(id, username, password || undefined),
    pwDelete: (id: number) => passwords.remove(id),
    pwAdd: (url: string, username: string, password: string) => {
      const origin = passwords.originOf(/^https?:/i.test(url) ? url : 'https://' + url)
      if (!origin || !password) throw new Error('Enter a site address and a password.')
      passwords.save(origin, username, password)
    },
    pwImport: (csv: string) => passwords.importCsv(csv),
    pwExport: async () => {
      const r = await dialog.showSaveDialog({ defaultPath: 'Abyss passwords.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] })
      if (r.canceled || !r.filePath) return false
      writeFileSync(r.filePath, passwords.exportCsv())
      return true
    },
    pwCount: () => passwords.count(),
    // game hub
    openGameHub: () => {
      const open = this.tabs.find((t) => t.spaceId === this.activeSpace && t.url === GAMES)
      if (open) return this.activate(open.id)
      const a = this.active
      if (a && a.url === NEWTAB) { a.navigate(GAMES); this.showActive(); this.pushState() } else this.newTab(GAMES)
    },
    gamesLibrary: (force?: boolean) => games.library(!!force),
    gamesPlay: (id: string) => games.play(String(id)),
    gamesArt: (id: string) => games.localArt(String(id)),
    gamesHide: (id: string) => games.hide(String(id)),
    gamesFree: (force?: boolean) => games.free(!!force),
    gamesDeals: (stores?: string, force?: boolean) => games.deals(stores, !!force),
    gamesSoon: (force?: boolean) => games.soon(!!force),
    gamesSearch: (q: string) => games.search(String(q)),
    wishList: () => games.wishlist(),
    wishAdd: (g: { gameID: string; title: string; thumb?: string; steamAppID?: string }) => games.wishAdd(g),
    wishRemove: (id: string) => games.wishRemove(String(id)),
    wishTarget: (id: string, target: number | null) => games.wishTarget(String(id), target),
    wishCheck: () => games.checkPrices(),
    wishAlerts: (on: boolean) => games.setAlerts(!!on),
    // split view
    splitWith: (id: number) => { if (this.active) this.splitWith(this.active.id, id) },
    splitRecent: () => {
      const a = this.active
      if (!a || isInternal(a.url)) return
      const b = this.tabs.filter((t) => t !== a && t.spaceId === a.spaceId && !isInternal(t.url)).sort((x, y) => y.lastActive - x.lastActive)[0]
      if (b) this.splitWith(a.id, b.id)
    },
    unsplit: () => { this.split = null; this.showActive(); this.pushState() },
    swapSplit: () => { if (this.split) { this.split = [this.split[1], this.split[0]]; this.showActive(); this.pushState() } },
    // link peek
    peekClose: () => this.closePeek(),
    peekOpen: (how: 'tab' | 'split') => {
      const p = this.peek
      if (!p) return
      const url = p.view.webContents.getURL()
      this.closePeek(false)
      const t = this.newTab(url, { after: p.tab, identity: p.tab.identity, spaceId: p.tab.spaceId, background: how === 'split' })
      if (how === 'split') this.splitWith(p.tab.id, t.id)
    },
    // per-tab sound
    setFx: async (fx: Partial<AudioFx>) => {
      const t = this.active
      if (!t?.wc) return null
      t.fx = { ...t.fx, ...fx }
      const r = await audiofx.apply(t.wc, t.fx)
      this.pushTab(t)
      return r
    },
    // video over games
    videoOverGames: () => { if (this.active?.view) this.videoOverGames(this.active) },
    miniBack: () => this.miniCmd('back'),
    // side apps
    dockToggle: (id: string) => this.dock.toggle(id),
    dockWide: (on: boolean) => this.dock.setWide(on),
    setDockBounds: (b: Rect) => this.dock.setBounds(b),
    dockMenu: (id: string) => {
      const running = this.dock.views.has(id)
      this.layer.menu([
        { label: 'Reload', enabled: running, click: () => this.dock.reload(id) },
        { label: this.dock.wide ? 'Narrow panel' : 'Wide panel', click: () => this.dock.setWide(!this.dock.wide) },
        { type: 'separator' },
        { label: 'Quit (stop music and notifications)', enabled: running, click: () => this.dock.quit(id) }
      ])
    },
    // extensions (beta)
    extList: () => ext.list(),
    extRemove: (id: string) => ext.remove(id),
    openWebStore: () => { this.newTab('https://chromewebstore.google.com/', { identity: this.active && !isPrivate(this.active.identity) ? this.active.identity : undefined }) },
    // archive
    archiveList: (q?: string) => store.listArchive(q ?? ''),
    archiveRestore: (id: number) => {
      const a = store.takeArchived(id)
      if (!a) return
      this.newTab(a.url, {
        spaceId: this.spaces.some((s) => s.id === a.spaceId) ? a.spaceId : this.activeSpace,
        identity: this.identityExists(a.identity) && !isPrivate(a.identity) ? a.identity : undefined,
        title: a.title
      })
    },
    archiveDelete: (id: number) => { store.takeArchived(id) },
    archiveClear: () => store.clearArchive(),
    archiveTab: (id: number) => { const t = this.tabs.find((x) => x.id === id); if (t) this.archive(t) },
    // search everything
    searchPages: (q: string) => store.searchPages(q, 12),
    pagesInfo: () => ({ count: store.pagesCount() }),
    clearPages: () => store.clearPages(),
    importSources: () => importer.sources(),
    importRun: (id: string, what: { bookmarks: boolean; history: boolean }) => importer.importFrom(id, what),
    defaultState: async () => ({ packaged: app.isPackaged, isDefault: await defaultBrowser.isDefault() }),
    makeDefault: () => defaultBrowser.makeDefault(),
    updState: () => updater.updateState(),
    updCheck: () => updater.check(),
    updDownload: () => updater.download(),
    updInstall: async () => {
      this.saveNow()
      await this.setOverlay(true) // hide the pages so the "Updating…" screen covers the whole window
      updater.install()
    },
    // content for AI / read aloud
    pageContent: async (tabId?: number) => {
      const t = tabId ? this.tabs.find((x) => x.id === tabId) : this.active
      if (!t?.wc || isInternal(t.url)) throw new Error('Open a web page first.')
      if (content.googleFile(t.url)) { // the whole Doc / deck, not just what is on screen
        const g = await this.googleExport(t, false).catch(() => null)
        if (g?.text) return { title: g.title, url: t.url, text: g.text, kind: 'page' as const }
      }
      return content.readable(t.wc)
    },
    // A Google Docs / Slides / Sheets tab, downloaded whole for the AI.
    aiGoogleFile: (tabId: number, asPdf?: boolean) => {
      const t = this.tabs.find((x) => x.id === tabId)
      if (!t) throw new Error('That tab is closed.')
      return this.googleExport(t, !!asPdf)
    },
    videoContent: async () => {
      const t = this.active
      if (!t?.wc || !content.isVideo(t.url)) throw new Error('Open a YouTube video first.')
      return content.videoTranscript(t.wc)
    },
    tabsForCompare: () => this.tabs.filter((t) => !isInternal(t.url) && t.spaceId === this.activeSpace).map((t) => ({ id: t.id, title: t.title, url: t.url, sleeping: t.sleeping })),
    compareContent: async (ids: number[]) => {
      const out: content.PageContent[] = []
      for (const id of ids.slice(0, 5)) {
        const t = this.tabs.find((x) => x.id === id)
        if (!t) continue
        if (!t.wc) { t.ensureView(); await new Promise((r) => setTimeout(r, 4000)) } // wake sleeping tabs
        if (t.wc) { const c = await content.readable(t.wc); out.push({ ...c, text: c.text.slice(0, 15000) }) }
      }
      return out
    },
    aiState: () => ai.aiState(),
    aiSetProvider: (p: ai.Provider) => ai.setProvider(p),
    aiSetKey: (p: ai.Provider, key: string) => ai.setKey(p, key),
    aiRemoveKey: (p: ai.Provider) => ai.removeKey(p),
    aiReset: () => ai.reset(),
    aiNote: (text: string) => ai.addNote(String(text)),
    aiStop: () => {
      ai.stop()
      for (const r of this.confirms.values()) r(false) // a pending permission question counts as "no"
      this.confirms.clear()
    },
    // dev builds only: show a layer dialog (tests)
    devDialog: (o: { message: string; detail?: string; buttons: string[] }) => { if (app.isPackaged) throw new Error('Not available.'); return this.layer.dialog(o) },
    // dev builds only: run one agent tool directly (tools/test_agent.py)
    aiAgentTool: (name: string, args: Record<string, unknown>) => {
      if (app.isPackaged) throw new Error('Not available.')
      return runTool(this.agentHost(), String(name), args ?? {})
    },
    aiConfirm: (id: number, ok: boolean) => {
      this.confirms.get(Number(id))?.(!!ok)
      this.confirms.delete(Number(id))
    },
    aiCapture: () => this.aiCapture(),
    aiSetModel: (m: string) => ai.setClaudeModel(String(m)),
    // screenshots: captured here, edited in the UI (ScreenshotEditor)
    screenshot: async (mode: 'visible' | 'full' | 'area' = 'visible') => {
      const t = this.active
      if (!t?.wc || isInternal(t.url)) { this.send('shot-edit', { error: 'Open a web page first.' }); return }
      const full = mode === 'full' ? await shots.fullPage(t.wc) : null
      const image = full ? full.url : await shots.visible(t.wc)
      this.send('shot-edit', { image, title: t.title, url: t.url, mode, cut: !!full?.cut })
    },
    screenshotSave: async (dataUrl: string, name: string) => {
      const r = await dialog.showSaveDialog({ defaultPath: String(name || 'Screenshot').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) + '.png', filters: [{ name: 'PNG picture', extensions: ['png'] }] })
      if (r.canceled || !r.filePath) return false
      writeFileSync(r.filePath, Buffer.from(String(dataUrl).replace(/^data:image\/\w+;base64,/, ''), 'base64'))
      return true
    },
    screenshotCopy: async (dataUrl: string) => {
      const png = Buffer.from(String(dataUrl).replace(/^data:image\/\w+;base64,/, ''), 'base64')
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
      return true
    },
    translatePage: async (lang?: string, tabId?: number) => {
      const t = tabId ? this.tabs.find((x) => x.id === tabId) : this.active
      if (!t?.wc || isInternal(t.url)) throw new Error('Open a web page first.')
      return translatePage(t.wc, String(lang || this.settings.translateTo || 'English'), (texts, l) => ai.translateTexts(texts, l))
    },
    clipboardMenu: () => this.clipMenu(this.active?.wc ?? this.ui.webContents),
    watchList: () => watches.list(),
    watchRemove: (id: string) => watches.remove(String(id)),
    watchPause: (id: string, paused: boolean) => watches.setPaused(String(id), !!paused),
    watchCheck: (id: string) => watches.check(String(id)),
    aiSetEffort: (e: string) => ai.setEffort(String(e)),
    aiSpend: () => ai.spendSummary(),
    aiTheme: (description: string) => ai.makeTheme(String(description)),
    aiBackground: (description: string) => ai.makeBackground(String(description)),
    themeAsset: (name: string) => themeAssets.read(String(name)),
    themeAssetSave: (dataUrl: string) => themeAssets.saveDataUrl(String(dataUrl)),
    themeAssetFromUrl: (url: string) => themeAssets.saveFromUrl(String(url), this.sessionFor(this.dockIdentity())),
    skillsList: () => skills.list(),
    skillSave: (name: string, description: string, instructions: string) => skills.save(name, description, instructions),
    skillDelete: (name: string) => skills.remove(String(name)),
    // custom themes (validated again in the UI by themes.fromSpec before they are built)
    themeSave: (t: CustomTheme, apply = true) => {
      if (!t || typeof t.id !== 'string' || !t.id.startsWith('custom-') || typeof t.vars !== 'object') throw new Error('Not a theme.')
      const vars = Object.fromEntries(Object.entries(t.vars).filter(([k, v]) => /^--[\w-]+$/.test(k) && typeof v === 'string' && v.length < 300))
      const bg = t.bg && ['image', 'svg', 'css'].includes(t.bg.kind) && typeof t.bg.value === 'string' && t.bg.value.length < 400_000
        && (t.bg.kind !== 'image' || /^bg-[a-z0-9]+\.(jpg|png|webp|gif|avif)$/.test(t.bg.value))
        ? { kind: t.bg.kind, value: t.bg.value, dim: Math.max(0, Math.min(80, Number(t.bg.dim) || 0)) } : undefined
      const clean: CustomTheme = { id: t.id.slice(0, 60), name: String(t.name).slice(0, 40), tagline: String(t.tagline ?? '').slice(0, 60), light: !!t.light, wallpaper: String(t.wallpaper), vars, ...(bg ? { bg } : {}) }
      const list = [...(this.settings.customThemes ?? []).filter((x) => x.id !== clean.id), clean].slice(-50)
      this.api.setSettings({ customThemes: list, ...(apply ? { theme: clean.id } : {}) })
      return clean.id
    },
    themeDelete: (id: string) => {
      const list = (this.settings.customThemes ?? []).filter((x) => x.id !== id)
      this.api.setSettings({ customThemes: list, ...(this.settings.theme === id ? { theme: 'abyss' } : {}) })
    },
    canvasDue: async (tabId?: number) => canvas.due(await this.canvasPage(tabId)),
    canvasGrades: async (tabId?: number) => canvas.grades(await this.canvasPage(tabId)),
    canvasAssignment: async (tabId: number) => {
      const t = this.tabs.find((x) => x.id === tabId)
      const m = t && canvas.assignmentIn(t.url)
      if (!t || !m) throw new Error('Open an assignment in Canvas first.')
      return canvas.assignment(await this.canvasPage(tabId), m[1], m[2])
    },
    aiSaveChat: (msgs: Parameters<typeof ai.saveChat>[0]) => ai.saveChat(msgs),
    aiChats: (q?: string) => ai.listChats(String(q ?? '')),
    aiOpenChat: (id: string) => ai.openChat(String(id)),
    aiDeleteChat: (id: string) => ai.deleteChat(String(id)),
    openAiPage: () => {
      const open = this.tabs.find((t) => t.spaceId === this.activeSpace && t.url === AI)
      if (open) return this.activate(open.id)
      const a = this.active
      if (a && a.url === NEWTAB) { a.navigate(AI); this.showActive(); this.pushState() } else this.newTab(AI)
    },
    // An image dragged in from a web page arrives as its address: fetch it with that Space's cookies.
    aiFetchImage: async (src: string) => {
      const t = this.active
      const r = await this.sessionFor(t && !isInternal(t.url) ? t.identity : this.dockIdentity()).fetch(String(src))
      const type = (r.headers.get('content-type') || '').split(';')[0]
      if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) throw new Error('That is not an image the AI can read.')
      return `data:${type};base64,` + Buffer.from(await r.arrayBuffer()).toString('base64')
    },
    aiAsk: async (q: ai.Ask) => {
      this.send('ai-busy', true)
      try { await ai.ask(q, (t) => this.send('ai-delta', t)) } finally { this.send('ai-busy', false) }
    },
    spacesMenu: () => {
      this.layer.menu([
        ...this.spaces.map((s) => ({
          label: s.name,
          type: 'radio' as const,
          checked: s.id === this.activeSpace,
          click: () => this.api.switchSpace(s.id)
        })),
        { type: 'separator' },
        {
          label: 'New Space',
          click: () => {
            const colors = ['#22d3ee', '#e879f9', '#8b7cff', '#3ddc97', '#fbbf24', '#fb7185', '#60a5fa']
            const sp = this.api.addSpace('Space ' + (this.spaces.length + 1), colors[this.spaces.length % colors.length])
            this.send('command', 'rename-space:' + sp.id)
          }
        },
        { label: 'Options for this Space…', click: () => this.api.spaceMenu(this.activeSpace) }
      ])
    },
    tabMenu: (id: number) => {
      const t = this.tabs.find((x) => x.id === id)
      if (!t) return
      this.layer.menu([
        { label: 'New tab below', click: () => this.newTab(NEWTAB, { after: t, spaceId: t.spaceId }) },
        { label: 'Duplicate', click: () => this.api.duplicate(id) },
        { label: t.pinned ? 'Unpin' : 'Pin', click: () => this.api.togglePin(id) },
        { label: t.muted ? 'Unmute' : 'Mute', click: () => this.api.toggleMute(id) },
        { label: 'Sleep now', enabled: !!t.wc && t !== this.active, click: () => this.api.sleepTab(id) },
        { label: 'Archive (close, find it later in Archived tabs)', enabled: !isPrivate(t.identity), click: () => this.archive(t) },
        { label: 'Copy address', click: () => clipboard.writeText(t.url) },
        { type: 'separator' },
        this.split?.includes(id) && this.splitPair()
          ? { label: 'Exit side by side', click: () => this.api.unsplit() }
          : {
              label: 'Show side by side with current tab',
              enabled: !!this.active && this.active !== t && !isInternal(t.url) && !isInternal(this.active.url) && t.spaceId === this.active.spaceId,
              click: () => this.api.splitWith(id)
            },
        { label: 'Sound: volume boost and EQ…', enabled: !isInternal(t.url), click: () => { this.activate(id); this.send('command', 'sound') } },
        { label: 'Play video over games', enabled: !isInternal(t.url), click: () => { if (!t.wc) t.ensureView(); this.videoOverGames(t) } },
        { type: 'separator' },
        {
          label: 'Open as',
          submenu: [
            ...this.accounts.filter((a) => a.id !== t.identity).map((a) => ({ label: a.name, click: () => this.api.openAs(id, a.id) })),
            { type: 'separator' as const },
            { label: 'Incognito', enabled: t.identity !== 'incognito', click: () => this.api.openAs(id, 'incognito') },
            { label: 'Guest', enabled: t.identity !== 'guest', click: () => this.api.openAs(id, 'guest') }
          ]
        },
        {
          label: 'Move to Space',
          submenu: this.spaces.filter((s) => s.id !== t.spaceId).map((s) => ({ label: s.name, click: () => this.api.moveTabToSpace(id, s.id) })),
          enabled: this.spaces.length > 1
        },
        { type: 'separator' },
        { label: 'Close', click: () => this.close(id) },
        {
          label: 'Close other tabs',
          click: () => { for (const o of this.tabs.filter((x) => x.spaceId === t.spaceId && x !== t && !x.pinned)) this.close(o.id) }
        }
      ])
    },
    spaceMenu: (id: string) => {
      const sp = this.spaces.find((s) => s.id === id)
      if (!sp) return
      const colors: [string, string][] = [['Cyan', '#22d3ee'], ['Magenta', '#e879f9'], ['Violet', '#8b7cff'], ['Mint', '#3ddc97'], ['Amber', '#fbbf24'], ['Coral', '#fb7185'], ['Sky', '#60a5fa']]
      this.layer.menu([
        { label: 'Rename…', click: () => this.send('command', 'rename-space:' + id) },
        { label: 'Colour', submenu: colors.map(([n, c]) => ({ label: n, type: 'radio', checked: sp.color === c, click: () => this.api.updateSpace(id, { color: c }) })) },
        {
          label: 'New tabs open as',
          submenu: this.accounts.map((a) => ({ label: a.name, type: 'radio' as const, checked: this.defaultIdentity(id) === a.id, click: () => this.api.updateSpace(id, { account: a.id }) }))
        },
        { type: 'separator' },
        { label: 'Delete Space', enabled: this.spaces.length > 1, click: () => this.api.removeSpace(id) }
      ])
    },
    // vpn
    vpnLink: (account: string) => vpn.linkMullvad(account),
    vpnImport: (conf: string) => vpn.importConf(conf),
    vpnUnlink: () => vpn.unlink(),
    vpnServers: () => vpn.servers(),
    vpnConnect: (serverId?: string) => vpn.connect(serverId),
    vpnDisconnect: () => vpn.disconnect(),
    vpnState: () => vpn.vpnState(),
    version: () => ({ app: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome })
  }

  registerIpc(): void {
    ipcMain.handle('abyss', async (e, method: string, ...args: unknown[]) => {
      if (e.sender !== this.ui.webContents) throw new Error('forbidden')
      const fn = (this.api as Record<string, (...a: unknown[]) => unknown>)[method]
      if (!fn) throw new Error('unknown method ' + method)
      return await fn(...args)
    })
  }
}

function errorPage(desc: string, url: string): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  return `<head><title>Can't reach this page</title><style>
    body{margin:0;height:100vh;display:grid;place-items:center;background:#060914;color:#cfe3ff;font:15px system-ui}
    .b{max-width:520px;padding:32px}h1{font-size:22px;margin:0 0 8px;color:#7ee8ff}code{color:#ff7ad9;word-break:break-all}
    button{margin-top:18px;background:#0e1a33;color:#7ee8ff;border:1px solid #1f3a66;border-radius:8px;padding:8px 16px;cursor:pointer}
  </style></head><body><div class="b"><h1>Can't reach this page</h1><p><code>${esc(url)}</code></p>
  <p>${esc(desc.replace(/^ERR_/, '').replace(/_/g, ' ').toLowerCase())}</p><button onclick="location.reload()">Try again</button></div></body>`
}
