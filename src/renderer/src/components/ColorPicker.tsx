// Colour picker in the app's style (the native one opens Windows' plain picker): a swatch button that
// opens a popover with a shade square, a hue strip, a hex box and quick picks.
import { useEffect, useRef, useState } from 'react'

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
function hexToHsv(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(h * 60 + 360) % 360, max ? d / max : 0, max]
}
function hsvToHex(h: number, s: number, v: number): string {
  const f = (k: number) => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)) }
  return '#' + [f(5), f(3), f(1)].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
}

export default function ColorPicker({ value, onChange, label, swatches = [] }: { value: string; onChange: (hex: string) => void; label: string; swatches?: string[] }) {
  const [open, setOpen] = useState(false)
  const [hsv, setHsv] = useState(() => hexToHsv(value))
  const [hex, setHex] = useState(value)
  const root = useRef<HTMLDivElement>(null)
  const sq = useRef<HTMLDivElement>(null)
  const hue = useRef<HTMLDivElement>(null)

  useEffect(() => { if (value.toLowerCase() !== hsvToHex(...hsv)) setHsv(hexToHsv(value)); setHex(value) }, [value])
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])

  const set = (h: number, s: number, v: number) => { setHsv([h, s, v]); const x = hsvToHex(h, s, v); setHex(x); onChange(x) }
  // drag on the square (saturation × brightness) or the strip (hue)
  const drag = (ref: React.RefObject<HTMLDivElement | null>, fn: (fx: number, fy: number) => void) => (e: React.MouseEvent) => {
    const el = ref.current
    if (!el) return
    e.preventDefault()
    const move = (ev: MouseEvent) => { const r = el.getBoundingClientRect(); fn(clamp((ev.clientX - r.left) / r.width), clamp((ev.clientY - r.top) / r.height)) }
    move(e.nativeEvent)
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }
  const [h, s, v] = hsv

  return (
    <div ref={root} className={'cp' + (open ? ' open' : '')}>
      <button type="button" className="studio-color" onClick={() => setOpen((o) => !o)}>
        <span className="cp-swatch" style={{ background: value }} />
        <span>{label}</span>
      </button>
      {open && (
        <div className="cp-pop">
          <div ref={sq} className="cp-sq" style={{ background: `hsl(${h} 100% 50%)` }} onMouseDown={drag(sq, (fx, fy) => set(h, fx, 1 - fy))}>
            <div className="cp-sq-w" /><div className="cp-sq-b" />
            <i style={{ left: s * 100 + '%', top: (1 - v) * 100 + '%', background: value }} />
          </div>
          <div ref={hue} className="cp-hue" onMouseDown={drag(hue, (fx) => set(fx * 360, s, v))}>
            <i style={{ left: (h / 360) * 100 + '%' }} />
          </div>
          <div className="cp-row">
            <span className="cp-now" style={{ background: value }} />
            <input value={hex} spellCheck={false} maxLength={7} onChange={(e) => {
              const t = e.target.value.startsWith('#') ? e.target.value : '#' + e.target.value
              setHex(t)
              if (/^#[0-9a-f]{6}$/i.test(t)) { setHsv(hexToHsv(t)); onChange(t.toLowerCase()) }
            }} />
          </div>
          {swatches.length > 0 && (
            <div className="cp-sw">
              {[...new Set(swatches.map((x) => x.toLowerCase()))].slice(0, 12).map((c) => <button key={c} type="button" title={c} style={{ background: c }} onClick={() => { setHsv(hexToHsv(c)); setHex(c); onChange(c) }} />)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
