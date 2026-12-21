// Pictures for the AI: find them (Google Images, then Bing, then Openverse), look at them, and edit them.
// Decoding and editing run in the UI renderer's canvas (window.__abyssImageOps), which reads every web format.
import { BrowserWindow, type Session, type WebContents } from 'electron'
import * as themeAssets from './themeAssets'

export interface Found { n: number; url: string; width?: number; height?: number; title?: string; page?: string; source: string }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'")
const jsonUnesc = (s: string) => { try { return JSON.parse('"' + s + '"') as string } catch { return s } }

/** Google Images in a hidden window signed in like the user; null when Google asks for a captcha or shows nothing. */
async function google(q: string, ses: Session): Promise<Omit<Found, 'n'>[] | null> {
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: ses, javascript: true } })
  try {
    w.webContents.setUserAgent(UA)
    await w.loadURL('https://www.google.com/search?udm=2&hl=en&q=' + encodeURIComponent(q)).catch(() => {}) // a redirect reports ERR_ABORTED
    for (let i = 0; i < 30 && w.webContents.isLoading(); i++) await new Promise((r) => setTimeout(r, 200))
    await new Promise((r) => setTimeout(r, 1200))
    if (/\/sorry\//.test(w.webContents.getURL())) return null
    const html = String(await w.webContents.executeJavaScript('document.documentElement.innerHTML', true).catch(() => ''))
    // the page's data holds the full-size pictures as ["https://…",height,width]
    const out: Omit<Found, 'n'>[] = []
    const seen = new Set<string>()
    for (const m of html.matchAll(/\["(https?:\/\/[^"]+?)",(\d+),(\d+)\]/g)) {
      const url = jsonUnesc(m[1])
      if (/gstatic\.com|encrypted-tbn|google\.com/.test(url) || seen.has(url)) continue
      seen.add(url)
      out.push({ url, height: +m[2], width: +m[3], source: 'Google Images' })
    }
    return out.length ? out : null
  } finally {
    w.destroy()
  }
}

async function bing(q: string, ses: Session, wide: boolean): Promise<Omit<Found, 'n'>[]> {
  const r = await ses.fetch('https://www.bing.com/images/search?form=IRFLTR&q=' + encodeURIComponent(q) + (wide ? '&qft=+filterui:imagesize-wallpaper' : ''), { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' } })
  const html = await r.text()
  const out: Omit<Found, 'n'>[] = []
  for (const m of html.matchAll(/\sm="(\{[^"]*?murl[^"]*?\})"/g)) {
    try {
      const j = JSON.parse(unesc(m[1]))
      if (j.murl) out.push({ url: j.murl, title: j.t, page: j.purl, source: 'Bing Images' })
    } catch { /* skip */ }
  }
  return out
}

async function openverse(q: string, ses: Session, wide: boolean): Promise<Omit<Found, 'n'>[]> {
  const r = await ses.fetch(`https://api.openverse.org/v1/images/?page_size=20&q=${encodeURIComponent(q)}${wide ? '&aspect_ratio=wide&size=large' : ''}`)
  const j = (await r.json()) as { results?: { url: string; width?: number; height?: number; title?: string; foreign_landing_url?: string; license?: string }[] }
  return (j.results ?? []).map((x) => ({ url: x.url, width: x.width, height: x.height, title: x.title, page: x.foreign_landing_url, source: 'Openverse (' + (x.license ?? 'CC') + ')' }))
}

export async function search(q: string, ses: Session, count = 10, wide = true): Promise<Found[]> {
  const n = Math.max(1, Math.min(20, count))
  let list = await google(q, ses).catch(() => null)
  if (!list?.length) list = await bing(q, ses, wide).catch(() => [])
  if (!list.length) list = await openverse(q, ses, wide).catch(() => [])
  // stock sites stamp a watermark on what they serve: those go last
  const marked = (u: string) => /freepik|shutterstock|istockphoto|gettyimages|dreamstime|123rf|alamy|depositphotos|stock\.adobe|adobestock|vecteezy|canstockphoto/i.test(u)
  list = [...list.filter((x) => !marked(x.url)), ...list.filter((x) => marked(x.url))]
  return list.slice(0, n).map((x, i) => ({ n: i + 1, ...x }))
}

/** The picture's bytes as a data: URL — from the web, or a picture saved before (bg-….jpg). */
export async function load(src: { url?: string; file?: string }, ses: Session): Promise<string> {
  if (src.file) {
    const d = themeAssets.read(String(src.file))
    if (!d) throw new Error(`No saved picture called ${src.file}.`)
    return d
  }
  const url = String(src.url ?? '')
  if (!/^https?:\/\//i.test(url)) throw new Error('Give a picture address (https://…) or a saved picture name (bg-….jpg).')
  const r = await ses.fetch(url, { headers: { 'User-Agent': UA }, credentials: 'omit' })
  if (!r.ok) throw new Error(`Couldn't download that picture (${r.status}). Try another one.`)
  const mime = (r.headers.get('content-type') || '').split(';')[0].trim()
  if (!/^image\//.test(mime)) throw new Error('That address is a web page, not a picture. Use the picture address itself.')
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > 15e6) throw new Error('That picture is over 15 MB.')
  return `data:${mime};base64,` + buf.toString('base64')
}

export interface Ops {
  crop?: string // "16:9", "4:3", "1:1", or "x,y,w,h" as fractions 0–1
  width?: number // long side in px
  blur?: number; brightness?: number; contrast?: number; saturate?: number; hue?: number; grayscale?: number; sepia?: number
  tint?: string; tint_opacity?: number; flip?: 'h' | 'v'; vignette?: number
}

/** Runs the picture through the canvas pipeline in the UI and returns { url, width, height } (JPEG/PNG data URL). */
export async function process(ui: WebContents, dataUrl: string, ops: Ops, out: 'jpeg' | 'png' = 'jpeg'): Promise<{ url: string; width: number; height: number }> {
  return ui.executeJavaScript(`window.__abyssImageOps(${JSON.stringify({ src: dataUrl, ops, out })})`, true)
}
