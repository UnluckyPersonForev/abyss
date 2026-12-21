// A tab owns at most one WebContentsView. Sleeping tabs have no view at all (0 MB) and keep
// their back/forward history + scroll position so they wake up where they were.
import { WebContentsView, Session, NavigationEntry } from 'electron'
import type { AudioFx, TabInfo } from '../shared/types'
import { prepareLoad, releaseIdentity } from './identity'

export const NEWTAB = 'abyss://newtab'
export const isInternal = (url: string) => url.startsWith('abyss://')
export const GAMES = 'abyss://games'
export const AI = 'abyss://ai'
export const internalTitle = (url: string) => (url.startsWith(GAMES) ? 'Game Hub' : url.startsWith(AI) ? 'AI' : 'New Tab')

let nextId = 1

export interface TabHooks {
  wire(tab: Tab): void // attach event listeners to a fresh view
  changed(tab: Tab): void
}

export class Tab {
  id = nextId++
  view: WebContentsView | null = null
  url: string
  title: string
  favicon?: string
  pinned = false
  muted = false
  audible = false
  loading = false
  blocked = 0
  zoom = 1
  fx: AudioFx = { gain: 1, bass: 0, mid: 0, treble: 0 }
  popped = false // in the video-over-games window
  lastActive = Date.now()
  private saved: { entries: NavigationEntry[]; index: number; scroll: [number, number] } | null = null

  constructor(
    public spaceId: string,
    public identity: string,
    url: string,
    private session: Session,
    private hooks: TabHooks,
    title = ''
  ) {
    this.url = url
    this.title = title || (isInternal(url) ? internalTitle(url) : url)
  }

  get sleeping(): boolean {
    return !this.view && !isInternal(this.url)
  }

  get wc() {
    return this.view?.webContents ?? null
  }

  /** Create the view if needed. Restores saved history when waking from sleep. */
  ensureView(): WebContentsView {
    if (this.view) return this.view
    const view = new WebContentsView({
      webPreferences: {
        session: this.session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: true
      }
    })
    view.setBackgroundColor('#ffffffff')
    this.view = view
    this.hooks.wire(this)
    const wc = view.webContents
    wc.setAudioMuted(this.muted)
    if (this.saved?.entries.length) {
      const { entries, index, scroll } = this.saved
      this.saved = null
      wc.navigationHistory.restore({ entries, index }).then(() => {
        if (scroll[0] || scroll[1]) wc.executeJavaScript(`window.scrollTo(${scroll[0]}, ${scroll[1]})`).catch(() => {})
      }).catch(() => this.load(this.url))
    } else if (!isInternal(this.url)) {
      this.load(this.url)
    }
    return view
  }

  navigate(url: string): void {
    this.url = url
    if (isInternal(url)) {
      this.title = internalTitle(url)
      this.destroyView()
    } else {
      this.ensureView()
      this.load(url)
    }
    this.hooks.changed(this)
  }

  /** Load a URL with the right browser identity already in place (see identity.ts). */
  load(url: string): void {
    const wc = this.wc
    if (!wc) return
    ;(async () => {
      // A brand-new page applies the browser identity too late for its first request:
      // let it settle on a blank page first (a few ms), then load the real address.
      const fresh = !wc.getURL()
      if (fresh) await wc.loadURL('about:blank').catch(() => {})
      await prepareLoad(wc)
      if (wc.isDestroyed()) return
      await wc.loadURL(url).catch(() => {})
      if (fresh && !wc.isDestroyed()) wc.navigationHistory.clear() // drop the blank step from Back
    })()
  }

  /** Free the renderer. Returns MB freed (approx, 0 if nothing). */
  async sleep(memMB = 0): Promise<number> {
    const wc = this.wc
    if (!wc || this.audible) return 0
    let scroll: [number, number] = [0, 0]
    try {
      scroll = await wc.executeJavaScript('[scrollX, scrollY]', true)
    } catch { /* page busy */ }
    this.saved = {
      entries: wc.navigationHistory.getAllEntries(),
      index: wc.navigationHistory.getActiveIndex(),
      scroll
    }
    this.destroyView()
    this.loading = false
    this.hooks.changed(this)
    return memMB
  }

  destroyView(): void {
    const v = this.view
    this.view = null
    if (v) {
      const wc = v.webContents
      releaseIdentity(wc) // detach the identity debugger first; closing with it attached crashed Electron
      wc.removeAllListeners()
      wc.close({ waitForBeforeUnload: false })
    }
  }

  info(): TabInfo {
    const wc = this.wc
    return {
      id: this.id,
      spaceId: this.spaceId,
      identity: this.identity,
      wcId: wc?.id,
      url: this.url,
      title: this.title,
      favicon: this.favicon,
      loading: this.loading,
      canGoBack: wc ? wc.navigationHistory.canGoBack() : !!this.saved && this.saved.index > 0,
      canGoForward: wc ? wc.navigationHistory.canGoForward() : false,
      audible: this.audible,
      muted: this.muted,
      sleeping: this.sleeping,
      pinned: this.pinned,
      blocked: this.blocked,
      zoom: this.zoom,
      fx: this.fx,
      popped: this.popped
    }
  }
}
