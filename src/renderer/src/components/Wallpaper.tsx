// Animated new-tab backgrounds drawn on a canvas. Colours come from the theme tokens.
// Stops when hidden, draws a single still frame when the OS asks for reduced motion.
import { useEffect, useRef, useState } from 'react'
import { call } from '../api'
import type { Theme } from '../themes'

type Kind = 'ripple' | 'aurora' | 'grid' | 'sun' | 'calm' | 'snow' | 'pixel' | 'chamber'

function rgba(hex: string, a: number) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export default function Wallpaper({ kind, vars }: { kind: Kind; vars: Record<string, string> }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = ref.current!
    const g = cv.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0, h = 0, raf = 0
    const dpr = Math.min(2, devicePixelRatio || 1)
    const resize = () => {
      w = cv.clientWidth; h = cv.clientHeight
      cv.width = w * dpr; cv.height = h * dpr
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(cv)

    // Colours come from the theme itself: CSS variables are not updated yet when this mounts.
    const A = vars['--accent'] || '#22d3ee'
    const B = vars['--accent-2'] || '#e879f9'
    const BG = vars['--bg'] || '#060914'
    const parts = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.6 + 0.4, v: Math.random() * 0.4 + 0.1 }))
    const rings: { x: number; y: number; t: number; c: string }[] = []
    let last = 0

    const draw = (ms: number) => {
      const t = ms / 1000
      g.fillStyle = BG
      g.fillRect(0, 0, w, h)
      if (kind === 'ripple') {
        // deep-water glow + slow sonar rings + drifting plankton
        const grd = g.createRadialGradient(w * 0.5, h * 1.1, 0, w * 0.5, h * 1.1, h * 1.2)
        grd.addColorStop(0, rgba(A, 0.18)); grd.addColorStop(0.5, rgba(B, 0.06)); grd.addColorStop(1, 'transparent')
        g.fillStyle = grd; g.fillRect(0, 0, w, h)
        if (t - last > 2.4) { rings.push({ x: Math.random() * w, y: h * (0.35 + Math.random() * 0.5), t, c: Math.random() > 0.5 ? A : B }); last = t }
        for (let i = rings.length - 1; i >= 0; i--) {
          const r = rings[i]; const age = t - r.t
          if (age > 9) { rings.splice(i, 1); continue }
          for (let k = 0; k < 3; k++) {
            const rad = (age - k * 0.5) * 60
            if (rad <= 0) continue
            g.strokeStyle = rgba(r.c, Math.max(0, 0.32 * (1 - age / 9)) / (k + 1))
            g.lineWidth = 1.4
            g.beginPath(); g.ellipse(r.x, r.y, rad, rad * 0.38, 0, 0, Math.PI * 2); g.stroke()
          }
        }
        for (const p of parts) {
          p.y -= p.v * 0.0006; if (p.y < -0.02) p.y = 1.02
          const x = (p.x + Math.sin(t * 0.3 + p.y * 9) * 0.01) * w
          g.fillStyle = rgba(p.s > 1.4 ? B : A, 0.5); g.beginPath(); g.arc(x, p.y * h, p.s, 0, 7); g.fill()
        }
      } else if (kind === 'aurora') {
        for (let k = 0; k < 4; k++) {
          g.beginPath()
          for (let x = 0; x <= w; x += 12) {
            const y = h * (0.28 + k * 0.07) + Math.sin(x * 0.004 + t * 0.4 + k) * 40 + Math.sin(x * 0.011 - t * 0.25) * 18
            x === 0 ? g.moveTo(x, y) : g.lineTo(x, y)
          }
          g.lineTo(w, h); g.lineTo(0, h); g.closePath()
          const grd = g.createLinearGradient(0, h * 0.2, 0, h * 0.8)
          grd.addColorStop(0, rgba(k % 2 ? B : A, 0.16)); grd.addColorStop(1, 'transparent')
          g.fillStyle = grd; g.fill()
        }
        for (const p of parts.slice(0, 50)) { g.fillStyle = rgba('#ffffff', 0.35 * p.s / 2); g.fillRect(p.x * w, p.y * h * 0.6, 1, 1) }
      } else if (kind === 'sun') {
        const cx = w / 2, hy = h * 0.58
        const sun = g.createLinearGradient(0, hy - 220, 0, hy)
        sun.addColorStop(0, B); sun.addColorStop(1, A)
        g.save(); g.beginPath(); g.arc(cx, hy, 180, Math.PI, 0); g.clip()
        g.fillStyle = sun; g.globalAlpha = 0.55; g.fillRect(cx - 180, hy - 180, 360, 180)
        g.globalAlpha = 1; g.fillStyle = BG
        for (let i = 0; i < 7; i++) g.fillRect(cx - 180, hy - 10 - i * 22, 360, 3 + i * 0.6)
        g.restore()
        g.strokeStyle = rgba(A, 0.45); g.lineWidth = 1
        const off = (t * 40) % 40
        for (let i = 0; i < 16; i++) { const y = hy + Math.pow((i * 40 + off) / 640, 2) * (h - hy); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() }
        for (let i = -20; i <= 20; i++) { g.beginPath(); g.moveTo(cx + i * 14, hy); g.lineTo(cx + i * 160, h); g.stroke() }
      } else if (kind === 'pixel') {
        // chunky 8-bit night: twinkling star pixels, scrolling hills, a pixel moon
        const P = 8
        g.imageSmoothingEnabled = false
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i]
          if (Math.sin(t * 2 + i) > 0.6) continue
          g.fillStyle = i % 5 ? '#f8f8f8' : B
          g.fillRect(Math.floor((p.x * w) / P) * P, Math.floor((p.y * h * 0.55) / P) * P, P / 2, P / 2)
        }
        g.fillStyle = '#fcd000'
        const mx = Math.floor((w * 0.78) / P) * P, my = Math.floor((h * 0.18) / P) * P
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (dx * dx + dy * dy <= 10 && (dx + 1.5) ** 2 + (dy + 0.5) ** 2 > 5) g.fillRect(mx + dx * P, my + dy * P, P, P)
        const layer = (base: number, amp: number, speed: number, col: string) => {
          g.fillStyle = col
          const off = (t * speed) % (P * 64)
          for (let x = -P * 64; x < w + P; x += P) {
            const xx = x + off
            const y = Math.floor((h * base + Math.sin((x / P) * 0.18) * amp + Math.sin((x / P) * 0.05) * amp * 1.6) / P) * P
            g.fillRect(xx, y, P, h - y)
          }
        }
        layer(0.68, 18, 6, '#29296b')
        layer(0.78, 14, 14, '#1d6b1d')
        layer(0.88, 8, 28, A)
      } else if (kind === 'chamber') {
        // test chamber: off-white wall tiles, a floor grid, two softly breathing portals
        const S = 64
        g.fillStyle = '#07080a'
        g.fillRect(0, 0, w, h)
        for (let x = 0; x < w; x += S) for (let y = 0; y < h * 0.72; y += S) {
          const shade = 24 + (((x / S) * 7 + (y / S) * 3) % 5) * 3
          g.fillStyle = `rgb(${shade},${shade + 3},${shade + 6})`
          g.fillRect(x + 2, y + 2, S - 4, S - 4)
          g.fillStyle = 'rgba(255,255,255,.035)'
          g.fillRect(x + 2, y + 2, S - 4, 2)
        }
        const floor = g.createLinearGradient(0, h * 0.72, 0, h)
        floor.addColorStop(0, '#15191e'); floor.addColorStop(1, '#0a0c0f')
        g.fillStyle = floor
        g.fillRect(0, h * 0.72, w, h)
        // portal light spilling onto the floor
        for (const [px, c] of [[w * 0.12, A], [w * 0.88, B]] as const) {
          const spill = g.createRadialGradient(px, h * 0.74, 0, px, h * 0.74, 260)
          spill.addColorStop(0, rgba(c, 0.28)); spill.addColorStop(1, 'transparent')
          g.fillStyle = spill; g.fillRect(px - 260, h * 0.72, 520, 260)
        }
        g.strokeStyle = 'rgba(255,255,255,.06)'
        for (let x = 0; x < w; x += S) { g.beginPath(); g.moveTo(x, h * 0.72); g.lineTo(x, h); g.stroke() }
        for (let y = h * 0.72; y < h; y += S / 2) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() }
        const portal = (x: number, c: string, phase: number) => {
          const pulse = 1 + Math.sin(t * 1.6 + phase) * 0.04
          const rx = 46 * pulse, ry = 92 * pulse, y = h * 0.72 - ry - 6
          const glow = g.createRadialGradient(x, y, 10, x, y, ry * 1.6)
          glow.addColorStop(0, rgba(c, 0.5)); glow.addColorStop(1, 'transparent')
          g.fillStyle = glow; g.fillRect(x - ry * 2, y - ry * 2, ry * 4, ry * 4)
          g.fillStyle = rgba(c, 0.3); g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill()
          g.lineWidth = 6; g.strokeStyle = c; g.shadowColor = c; g.shadowBlur = 18
          g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.stroke()
          g.shadowBlur = 0; g.lineWidth = 2; g.strokeStyle = rgba('#ffffff', 0.7)
          g.beginPath(); g.ellipse(x, y, rx - 6, ry - 6, 0, t * 0.8 + phase, t * 0.8 + phase + 1.4); g.stroke()
        }
        portal(w * 0.12, A, 0)
        portal(w * 0.88, B, 1.5)
      } else if (kind === 'grid') {
        g.fillStyle = rgba(vars['--text'] || '#000000', 0.12)
        for (let x = 12; x < w; x += 24) for (let y = 12; y < h; y += 24) g.fillRect(x, y, 2, 2)
        g.fillStyle = rgba(B, 0.9); g.fillRect(0, h - 8, w, 8)
        g.fillStyle = rgba(A, 0.9); g.fillRect(0, h - 14, w, 4)
      } else if (kind === 'calm' || kind === 'snow') {
        const blobs = [[0.25, 0.3, A], [0.75, 0.65, B]] as const
        for (const [bx, by, c] of blobs) {
          const x = (bx + Math.sin(t * 0.05 + by * 4) * 0.05) * w, y = (by + Math.cos(t * 0.04 + bx * 4) * 0.05) * h
          const grd = g.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.45)
          grd.addColorStop(0, rgba(c, kind === 'snow' ? 0.14 : 0.12)); grd.addColorStop(1, 'transparent')
          g.fillStyle = grd; g.fillRect(0, 0, w, h)
        }
        if (kind === 'snow') for (const p of parts) {
          p.y += p.v * 0.0008; if (p.y > 1.02) p.y = -0.02
          g.fillStyle = rgba(A, 0.35); g.beginPath(); g.arc((p.x + Math.sin(t * 0.5 + p.y * 6) * 0.01) * w, p.y * h, p.s * 1.2, 0, 7); g.fill()
        }
      }
      if (!still) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden && !still) raf = requestAnimationFrame(draw) }
    document.addEventListener('visibilitychange', vis)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis) }
  }, [kind, vars])

  return <canvas ref={ref} className="wallpaper" />
}

// A theme's own background (picture, SVG artwork or gradients) with a dimming layer; the animated pattern otherwise.
const assetCache = new Map<string, string>()
export function ThemeBackground({ theme, className = 'wallpaper' }: { theme: Theme; className?: string }) {
  const bg = theme.bg
  const [img, setImg] = useState<string | null>(bg?.kind === 'image' ? assetCache.get(bg.value) ?? null : null)
  useEffect(() => {
    if (bg?.kind !== 'image') return
    const hit = assetCache.get(bg.value)
    if (hit) { setImg(hit); return }
    setImg(null)
    call<string | null>('themeAsset', bg.value).then((d) => { if (d) { assetCache.set(bg.value, d); setImg(d) } })
  }, [bg?.kind, bg?.value])
  if (!bg) return className === 'wallpaper' ? <Wallpaper key={theme.id} kind={theme.wallpaper} vars={theme.vars} /> : <div className={className} style={{ background: theme.vars['--grad'] }} />
  const src = bg.kind === 'image' ? img : bg.kind === 'svg' ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(bg.value) : null
  const style = bg.kind === 'css' ? { background: bg.value } : src ? { backgroundImage: `url("${src}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: theme.vars['--bg'] }
  return (
    <div className={className + ' custom-bg'} style={style}>
      <div className="bg-dim" style={{ background: rgba(theme.vars['--bg'], (bg.dim ?? 25) / 100) }} />
    </div>
  )
}
