// Screenshots of a tab: what is visible, or the whole scrolling page (rendered in one go through the
// page's DevTools connection, which tabs already keep open for their browser identity).
import type { WebContents } from 'electron'

const MAX_H = 16000 // taller pages are cut here (a picture this tall is already ~100 MB uncompressed)

export async function visible(wc: WebContents): Promise<string> {
  return (await wc.capturePage()).toDataURL()
}

export async function fullPage(wc: WebContents): Promise<{ url: string; cut: boolean }> {
  const dbg = wc.debugger
  const mine = !dbg.isAttached()
  if (mine) dbg.attach('1.3')
  try {
    const m = (await dbg.sendCommand('Page.getLayoutMetrics')) as { cssContentSize: { width: number; height: number } }
    const width = Math.ceil(m.cssContentSize.width)
    const height = Math.min(MAX_H, Math.ceil(m.cssContentSize.height))
    const r = (await dbg.sendCommand('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, fromSurface: true,
      clip: { x: 0, y: 0, width, height, scale: 1 }
    })) as { data: string }
    return { url: 'data:image/png;base64,' + r.data, cut: m.cssContentSize.height > MAX_H }
  } finally {
    if (mine) try { dbg.detach() } catch { /* already gone */ }
  }
}
