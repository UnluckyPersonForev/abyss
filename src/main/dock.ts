// Side apps (WhatsApp, Discord, Spotify…) docked between the page and the app rail. An app keeps
// running after its panel closes, so music keeps playing and chats keep notifying; "Quit" stops it.
import { BaseWindow, Session, WebContentsView } from 'electron'
import { SIDE_APPS } from '../shared/apps'
import { releaseIdentity } from './identity'
import type { DockState } from '../shared/types'

export class Dock {
  views = new Map<string, WebContentsView>()
  audible = new Set<string>()
  open: string | null = null
  wide = false
  bounds = { x: 0, y: 0, width: 0, height: 0 }
  hidden = false // while an overlay or fullscreen covers everything

  constructor(
    private win: BaseWindow,
    private sessionFor: () => Session,
    private openTab: (url: string) => void,
    private changed: () => void
  ) {}

  state(): DockState {
    return { open: this.open, wide: this.wide, running: [...this.views.keys()], audible: [...this.audible] }
  }

  toggle(id: string): void {
    this.open = this.open === id ? null : id
    if (this.open) this.ensure(this.open)
    this.show()
    this.changed()
  }

  setWide(on: boolean): void { this.wide = on; this.changed() }

  quit(id: string): void {
    const v = this.views.get(id)
    if (!v) return
    if (this.win.contentView.children.includes(v)) this.win.contentView.removeChildView(v)
    releaseIdentity(v.webContents)
    v.webContents.close({ waitForBeforeUnload: false })
    this.views.delete(id)
    this.audible.delete(id)
    if (this.open === id) this.open = null
    this.changed()
  }

  reload(id: string): void { this.views.get(id)?.webContents.reload() }

  private ensure(id: string): WebContentsView {
    let v = this.views.get(id)
    if (v) return v
    const app = SIDE_APPS.find((a) => a.id === id)!
    v = new WebContentsView({ webPreferences: { session: this.sessionFor(), sandbox: true, contextIsolation: true, backgroundThrottling: false } })
    v.setBackgroundColor('#0b1020')
    const wc = v.webContents
    wc.setWindowOpenHandler(({ url }) => { this.openTab(url); return { action: 'deny' } })
    wc.on('audio-state-changed', (e) => { if (e.audible) this.audible.add(id); else this.audible.delete(id); this.changed() })
    wc.loadURL(app.url).catch(() => {})
    this.views.set(id, v)
    return v
  }

  setBounds(b: { x: number; y: number; width: number; height: number }): void {
    this.bounds = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
    this.show()
  }

  setHidden(on: boolean): void { this.hidden = on; this.show() }

  /** Put the open app's view on screen (on top of everything else) and take the others off. */
  show(): void {
    const cv = this.win.contentView
    for (const [id, v] of this.views) {
      const visible = id === this.open && !this.hidden && this.bounds.width > 20
      if (visible) {
        if (!cv.children.includes(v)) cv.addChildView(v)
        v.setBounds(this.bounds)
      } else if (cv.children.includes(v)) cv.removeChildView(v)
    }
  }

  owns(wc: Electron.WebContents): boolean {
    for (const v of this.views.values()) if (v.webContents === wc) return true
    return false
  }
}
