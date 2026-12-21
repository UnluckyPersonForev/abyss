// Background pictures for custom themes: stored as files in userData/theme-assets, referenced by name
// from the theme (so settings.json stays small). Only real images get in.
import { app, type Session } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

const MAX = 12e6
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }
const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]))
const dir = () => { const d = join(app.getPath('userData'), 'theme-assets'); mkdirSync(d, { recursive: true }); return d }
const NAME = /^bg-[a-z0-9]+\.(jpg|png|webp|gif|avif)$/

function save(buf: Buffer, mime: string): string {
  const ext = EXT[mime]
  if (!ext) throw new Error('That is not a picture Abyss can use (JPEG, PNG, WebP, GIF or AVIF).')
  if (buf.length > MAX) throw new Error('That picture is over 12 MB.')
  const name = `bg-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`
  writeFileSync(join(dir(), name), buf)
  return name
}

/** A picture the user picked (already a data: URL in the renderer). */
export function saveDataUrl(dataUrl: string): string {
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(String(dataUrl))
  if (!m) throw new Error('Not a picture.')
  return save(Buffer.from(m[2], 'base64'), m[1])
}

/** A picture from the web (the AI found it, or the user pasted its address). */
export async function saveFromUrl(url: string, ses: Session): Promise<string> {
  if (!/^https?:\/\//i.test(url)) throw new Error('Picture addresses start with https://')
  const r = await ses.fetch(url, { credentials: 'omit' })
  if (!r.ok) throw new Error(`Couldn't download that picture (${r.status}).`)
  const mime = (r.headers.get('content-type') || '').split(';')[0].trim()
  return save(Buffer.from(await r.arrayBuffer()), mime)
}

export function read(name: string): string | null {
  if (!NAME.test(name)) return null
  const p = join(dir(), name)
  if (!existsSync(p)) return null
  return `data:${MIME[name.split('.').pop()!]};base64,` + readFileSync(p).toString('base64')
}
