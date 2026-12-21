// Clipboard history (Ctrl+Shift+V): the last 20 things copied anywhere while Abyss runs.
// Kept in memory only. Copies that password managers mark "don't record" are skipped.
// (Electron 45's clipboard is the async, web-style one: read()/readText()/has()/write().)
import { clipboard, ClipboardItem, nativeImage, type NativeImage } from 'electron'
import { createHash } from 'crypto'

export interface Clip { id: number; kind: 'text' | 'image'; text?: string; png?: Buffer; thumb?: string; size?: string; at: number }
const MAX = 20
let items: Clip[] = []
let seq = 1
let lastText = ''
let lastImg = ''
let timer: NodeJS.Timeout | null = null
let polling = false

const raw = (format: string) => `electron application/osclipboard;format="${format}"`
// Windows' own rule: an app that puts one of these on the clipboard asks history tools not to keep it
async function excluded(): Promise<boolean> {
  try {
    if (await clipboard.has(raw('ExcludeClipboardContentFromMonitorProcessing'))) return true
    if (await clipboard.has(raw('CanIncludeInClipboardHistory'))) {
      const [item] = await clipboard.read()
      const t = raw('CanIncludeInClipboardHistory')
      if (item?.types.includes(t)) {
        const b = Buffer.from(await ((await item.getType(t)) as Blob).arrayBuffer())
        if (b.length >= 4 && b.readUInt32LE(0) === 0) return true
      }
    }
  } catch { /* not readable: treat as allowed */ }
  return false
}

function add(c: Omit<Clip, 'id' | 'at'>) {
  items = [{ ...c, id: seq++, at: Date.now() }, ...items].slice(0, MAX)
}

async function poll() {
  if (polling) return
  polling = true
  try {
    if (await clipboard.has('image/png')) {
      const [item] = await clipboard.read()
      if (!item?.types.includes('image/png')) return
      const png = Buffer.from(await ((await item.getType('image/png')) as Blob).arrayBuffer())
      const key = createHash('sha1').update(png).digest('hex')
      if (key === lastImg) return
      lastImg = key
      if (await excluded()) return
      const img: NativeImage = nativeImage.createFromBuffer(png)
      const { width, height } = img.getSize()
      add({ kind: 'image', png, thumb: img.resize({ height: 40 }).toDataURL(), size: `${width}×${height}` })
      return
    }
    const text = await clipboard.readText()
    if (!text || text === lastText) return
    lastText = text
    if (!text.trim() || (await excluded())) return
    items = items.filter((x) => x.text !== text) // the same text again moves to the top
    add({ kind: 'text', text: text.slice(0, 100_000) })
  } catch { /* clipboard busy */ } finally {
    polling = false
  }
}

export async function start(): Promise<void> {
  if (timer) return
  lastText = await clipboard.readText().catch(() => '') // what was there before Abyss started isn't "copied in Abyss"
  timer = setInterval(() => { poll() }, 800)
}

export const list = () => items

/** Puts a remembered item back on the clipboard (the caller then pastes it). */
export async function use(id: number): Promise<boolean> {
  const c = items.find((x) => x.id === id)
  if (!c) return false
  if (c.kind === 'text' && c.text != null) { lastText = c.text; await clipboard.writeText(c.text) }
  else if (c.png) {
    lastImg = createHash('sha1').update(c.png).digest('hex')
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(c.png)], { type: 'image/png' }) })])
  }
  items = [c, ...items.filter((x) => x.id !== id)]
  return true
}

export function clear(): void { items = [] }
