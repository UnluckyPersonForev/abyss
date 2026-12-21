// Page watches: "tell me when this drops under $500". Abyss reloads the page in the background on a timer
// (signed in as the profile it was made from), and only when its text has changed asks the AI — on the
// cheapest model — whether the condition is now true. Then it sends a Windows notification.
// Runs while Abyss is open.
import { BrowserWindow, Notification, type Session } from 'electron'
import { createHash } from 'crypto'
import { readJson, writeJson } from './store'

export interface Watch {
  id: string; url: string; title: string; condition: string; every: number /* minutes */; identity: string
  created: number; lastCheck: number; lastHash: string; status: 'watching' | 'done' | 'paused' | 'error'; note?: string
}
interface Host {
  session(identity: string): Session
  judge(condition: string, page: { title: string; url: string; text: string }): Promise<{ met: boolean; detail: string }>
  open(url: string): void
}
const FILE = 'ai-watches.json'
let host: Host | null = null
let busy = false
const all = () => readJson<Watch[]>(FILE, [])
const save = (list: Watch[]) => writeJson(FILE, list)
const update = (id: string, patch: Partial<Watch>) => save(all().map((w) => (w.id === id ? { ...w, ...patch } : w)))

export function start(h: Host): void {
  host = h
  setInterval(() => { tick().catch(() => {}) }, 60_000)
  setTimeout(() => { tick().catch(() => {}) }, 20_000)
}

export const list = () => all()

export function add(w: { url: string; title?: string; condition: string; every?: number; identity: string }): Watch {
  const watch: Watch = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    url: w.url, title: (w.title || w.url).slice(0, 120), condition: String(w.condition).slice(0, 500),
    every: Math.max(10, Math.min(24 * 60, Math.round(Number(w.every) || 60))), identity: w.identity,
    created: Date.now(), lastCheck: 0, lastHash: '', status: 'watching'
  }
  save([...all(), watch])
  setTimeout(() => { check(watch.id).catch(() => {}) }, 1000) // first look right away
  return watch
}
export function remove(id: string): void { save(all().filter((w) => w.id !== id)) }
export function setPaused(id: string, paused: boolean): void { update(id, { status: paused ? 'paused' : 'watching', lastCheck: 0 }) }

async function tick() {
  if (busy || !host) return
  const due = all().filter((w) => w.status === 'watching' && Date.now() - w.lastCheck >= w.every * 60_000)
  for (const w of due) await check(w.id)
}

async function pageText(url: string, ses: Session): Promise<{ title: string; text: string }> {
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: ses, sandbox: true } })
  win.webContents.setAudioMuted(true)
  try {
    await win.loadURL(url).catch(() => {}) // redirects report as aborted loads
    for (let i = 0; i < 40 && win.webContents.isLoading(); i++) await new Promise((r) => setTimeout(r, 250))
    await new Promise((r) => setTimeout(r, 2500)) // pages that fill in prices with scripts
    const r = (await win.webContents.executeJavaScript('({ title: document.title, text: (document.body ? document.body.innerText : "").slice(0, 30000) })', true)) as { title: string; text: string }
    return r
  } finally {
    win.destroy()
  }
}

export async function check(id: string): Promise<void> {
  const w = all().find((x) => x.id === id)
  if (!w || !host || w.status !== 'watching') return
  busy = true
  try {
    const page = await pageText(w.url, host.session(w.identity))
    const hash = createHash('sha1').update(page.text.replace(/\s+/g, ' ')).digest('hex')
    if (hash === w.lastHash) { update(id, { lastCheck: Date.now() }); return } // nothing changed: no AI call, no cost
    const r = await host.judge(w.condition, { ...page, url: w.url })
    update(id, { lastCheck: Date.now(), lastHash: hash, note: r.detail.slice(0, 300), ...(r.met ? { status: 'done' as const } : {}) })
    if (r.met) {
      const n = new Notification({ title: 'Abyss: ' + (page.title || w.title).slice(0, 60), body: r.detail.slice(0, 200) || w.condition, silent: false })
      n.on('click', () => host?.open(w.url))
      n.show()
    }
  } catch (e: any) {
    update(id, { lastCheck: Date.now(), note: "Couldn't check: " + String(e?.message ?? e).slice(0, 200) })
  } finally {
    busy = false
  }
}
