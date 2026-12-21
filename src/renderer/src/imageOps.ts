// Picture editing for the AI's image tools (main calls window.__abyssImageOps through executeJavaScript).
// Decodes any web format, then crop → resize → filters → tint → vignette → flip, and returns a data: URL.
interface Ops {
  crop?: string; width?: number
  blur?: number; brightness?: number; contrast?: number; saturate?: number; hue?: number; grayscale?: number; sepia?: number
  tint?: string; tint_opacity?: number; flip?: 'h' | 'v'; vignette?: number
}
const clamp = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d }

async function run({ src, ops = {}, out = 'jpeg' }: { src: string; ops?: Ops; out?: 'jpeg' | 'png' }) {
  const img = new Image()
  img.src = src
  await img.decode()
  let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight
  // crop: an aspect ratio (centred) or a box in fractions of the picture
  const ratio = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(ops.crop ?? '').trim())
  const box = String(ops.crop ?? '').split(',').map(Number)
  if (ratio) {
    const want = Number(ratio[1]) / Number(ratio[2])
    if (sw / sh > want) { const w = sh * want; sx = (sw - w) / 2; sw = w } else { const h = sw / want; sy = (sh - h) / 2; sh = h }
  } else if (box.length === 4 && box.every((v) => Number.isFinite(v))) {
    const [x, y, w, h] = box.map((v) => Math.max(0, Math.min(1, v)))
    sx = x * img.naturalWidth; sy = y * img.naturalHeight; sw = Math.max(8, w * img.naturalWidth); sh = Math.max(8, h * img.naturalHeight)
  }
  const long = clamp(ops.width, 64, 3840, Math.min(3840, Math.max(sw, sh)))
  const k = long / Math.max(sw, sh)
  const c = document.createElement('canvas')
  c.width = Math.round(sw * k); c.height = Math.round(sh * k)
  const g = c.getContext('2d')!
  const f: string[] = []
  if (ops.blur) f.push(`blur(${clamp(ops.blur, 0, 60, 0)}px)`)
  if (ops.brightness != null) f.push(`brightness(${clamp(ops.brightness, 0, 300, 100)}%)`)
  if (ops.contrast != null) f.push(`contrast(${clamp(ops.contrast, 0, 300, 100)}%)`)
  if (ops.saturate != null) f.push(`saturate(${clamp(ops.saturate, 0, 300, 100)}%)`)
  if (ops.hue) f.push(`hue-rotate(${clamp(ops.hue, -360, 360, 0)}deg)`)
  if (ops.grayscale) f.push(`grayscale(${clamp(ops.grayscale, 0, 100, 0)}%)`)
  if (ops.sepia) f.push(`sepia(${clamp(ops.sepia, 0, 100, 0)}%)`)
  if (ops.flip) { g.translate(ops.flip === 'h' ? c.width : 0, ops.flip === 'v' ? c.height : 0); g.scale(ops.flip === 'h' ? -1 : 1, ops.flip === 'v' ? -1 : 1) }
  g.filter = f.join(' ') || 'none'
  // a blur would pull in transparent edges: draw a little larger so the borders stay solid
  const pad = ops.blur ? clamp(ops.blur, 0, 60, 0) * 2 : 0
  g.drawImage(img, sx, sy, sw, sh, -pad, -pad, c.width + pad * 2, c.height + pad * 2)
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.filter = 'none'
  if (ops.tint && /^#[0-9a-f]{6}$/i.test(ops.tint)) {
    g.globalAlpha = clamp(ops.tint_opacity, 0, 100, 30) / 100
    g.fillStyle = ops.tint
    g.fillRect(0, 0, c.width, c.height)
    g.globalAlpha = 1
  }
  if (ops.vignette) {
    const v = clamp(ops.vignette, 0, 100, 0) / 100
    const r = g.createRadialGradient(c.width / 2, c.height / 2, Math.min(c.width, c.height) * 0.3, c.width / 2, c.height / 2, Math.hypot(c.width, c.height) / 2)
    r.addColorStop(0, 'rgba(0,0,0,0)')
    r.addColorStop(1, `rgba(0,0,0,${v})`)
    g.fillStyle = r
    g.fillRect(0, 0, c.width, c.height)
  }
  return { url: c.toDataURL(out === 'png' ? 'image/png' : 'image/jpeg', 0.9), width: c.width, height: c.height }
}

;(window as unknown as { __abyssImageOps: typeof run }).__abyssImageOps = run
