// Screenshot editor: crop (or pick an area), draw arrows, boxes and lines, add text, blur parts,
// then copy, save or send to the AI. Every edit is baked into the picture; Undo steps back.
import { useEffect, useRef, useState } from 'react'
import { call } from '../api'
import { sfx } from '../sounds'
import { Icon } from './Icon'

type Tool = 'crop' | 'pen' | 'arrow' | 'box' | 'text' | 'blur'
export interface Shot { image?: string; title?: string; url?: string; mode?: string; cut?: boolean; error?: string }
const TOOLS: [Tool, string, string][] = [['crop', 'Crop / area', 'columns'], ['pen', 'Pen', 'edit'], ['arrow', 'Arrow', 'forward'], ['box', 'Box', 'columns'], ['text', 'Text', 'doc'], ['blur', 'Blur', 'eye']]
const COLORS = ['#ff4d6d', '#ffd166', '#06d6a0', '#22d3ee', '#ffffff', '#111111']

export default function ScreenshotEditor({ shot, onClose, onAi }: { shot: Shot; onClose: () => void; onAi: (image: string, page: { title: string; url: string }) => void }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [tool, setTool] = useState<Tool>(shot.mode === 'area' ? 'crop' : 'arrow')
  const [color, setColor] = useState(COLORS[0])
  const [history, setHistory] = useState<string[]>([])
  const [drag, setDrag] = useState<{ x0: number; y0: number; x: number; y: number; pts: [number, number][] } | null>(null)
  const [note, setNote] = useState(shot.cut ? 'The page was very long, so the picture stops at 16,000 px.' : '')
  const [typing, setTyping] = useState<{ x: number; y: number; value: string } | null>(null)
  const [scale, setScale] = useState(1)

  // load the picture into the canvas
  useEffect(() => {
    if (!shot.image) return
    const img = new Image()
    img.onload = () => { const c = cv.current!; c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d')!.drawImage(img, 0, 0); fit() }
    img.src = shot.image
  }, [shot.image])
  const fit = () => { const c = cv.current, w = wrap.current; if (c && w) setScale(Math.min(1, (w.clientWidth - 32) / c.width)) }
  useEffect(() => { window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit) }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing) return
      if (e.key === 'Escape') onClose()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); copy() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [history, typing])

  const ctx = () => cv.current!.getContext('2d')!
  const snap = () => setHistory((h) => [...h.slice(-19), cv.current!.toDataURL()])
  const undo = () => {
    const last = history[history.length - 1]
    if (!last) return
    setHistory((h) => h.slice(0, -1))
    const img = new Image()
    img.onload = () => { const c = cv.current!; c.width = img.naturalWidth; c.height = img.naturalHeight; ctx().drawImage(img, 0, 0); fit() }
    img.src = last
  }
  const pos = (e: React.MouseEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale] }
  const stroke = (g: CanvasRenderingContext2D) => { g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(3, 4 / scale); g.lineCap = 'round'; g.lineJoin = 'round' }

  const down = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    const [x, y] = pos(e)
    if (tool === 'text') { setTyping({ x, y, value: '' }); return }
    setDrag({ x0: x, y0: y, x, y, pts: [[x, y]] })
  }
  const move = (e: React.MouseEvent) => {
    if (!drag) return
    const [x, y] = pos(e)
    setDrag({ ...drag, x, y, pts: tool === 'pen' ? [...drag.pts, [x, y]] : drag.pts })
  }
  const up = () => {
    if (!drag) return
    const { x0, y0, x, y, pts } = drag
    setDrag(null)
    const bx = Math.min(x0, x), by = Math.min(y0, y), bw = Math.abs(x - x0), bh = Math.abs(y - y0)
    if (tool !== 'pen' && bw < 4 && bh < 4) return
    snap()
    const g = ctx()
    stroke(g)
    if (tool === 'pen') { g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke() }
    if (tool === 'box') g.strokeRect(bx, by, bw, bh)
    if (tool === 'arrow') {
      const a = Math.atan2(y - y0, x - x0), head = Math.max(14, 18 / scale)
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); g.stroke()
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - head * Math.cos(a - 0.45), y - head * Math.sin(a - 0.45)); g.lineTo(x - head * Math.cos(a + 0.45), y - head * Math.sin(a + 0.45)); g.closePath(); g.fill()
    }
    if (tool === 'blur') { // pixelate: shrink the area and draw it back up without smoothing
      const c = document.createElement('canvas'), f = Math.max(6, Math.round(Math.min(bw, bh) / 12))
      c.width = Math.max(1, Math.round(bw / f)); c.height = Math.max(1, Math.round(bh / f))
      c.getContext('2d')!.drawImage(cv.current!, bx, by, bw, bh, 0, 0, c.width, c.height)
      g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, c.width, c.height, bx, by, bw, bh); g.imageSmoothingEnabled = true
    }
    if (tool === 'crop') {
      const data = g.getImageData(Math.round(bx), Math.round(by), Math.round(bw), Math.round(bh))
      const c = cv.current!
      c.width = data.width; c.height = data.height
      g.putImageData(data, 0, 0)
      fit()
      setTool('arrow')
    }
  }
  const placeText = () => {
    if (!typing) return
    if (typing.value.trim()) {
      snap()
      const g = ctx(), size = Math.max(18, Math.round(20 / scale))
      g.font = `600 ${size}px ${getComputedStyle(document.documentElement).getPropertyValue('--font') || 'sans-serif'}`
      g.lineWidth = Math.max(3, size / 6); g.strokeStyle = color === '#111111' ? '#ffffff' : '#000000'; g.fillStyle = color
      typing.value.split('\n').forEach((line, i) => { g.strokeText(line, typing.x, typing.y + size * (i + 1)); g.fillText(line, typing.x, typing.y + size * (i + 1)) })
    }
    setTyping(null)
  }

  const png = () => cv.current!.toDataURL('image/png')
  const copy = async () => { sfx.click(); await call('screenshotCopy', png()); setNote('Copied to the clipboard.') }
  const save = async () => { if (await call<boolean>('screenshotSave', png(), shot.title || 'Screenshot')) setNote('Saved.') }
  const toAi = () => {
    // the AI takes pictures up to about 8,000 px on the long side
    const c = cv.current!, k = Math.min(1, 7900 / Math.max(c.width, c.height))
    let url = png()
    if (k < 1 || url.length > 4.5e6) {
      const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k)
      o.getContext('2d')!.drawImage(c, 0, 0, o.width, o.height)
      url = o.toDataURL('image/jpeg', 0.85)
    }
    onAi(url, { title: shot.title ?? '', url: shot.url ?? '' })
    onClose()
  }

  const preview = drag && tool !== 'pen' ? { left: Math.min(drag.x0, drag.x) * scale, top: Math.min(drag.y0, drag.y) * scale, width: Math.abs(drag.x - drag.x0) * scale, height: Math.abs(drag.y - drag.y0) * scale } : null

  return (
    <div className="shot-ed">
      <div className="shot-bar">
        {TOOLS.map(([id, label, icon]) => (
          <button key={id} className={'shot-tool' + (tool === id ? ' on' : '')} title={label} onClick={() => setTool(id)}><Icon name={icon} size={15} /><span>{label}</span></button>
        ))}
        <span className="shot-sep" />
        {COLORS.map((c) => <button key={c} className={'shot-color' + (color === c ? ' on' : '')} style={{ background: c }} title={c} onClick={() => setColor(c)} />)}
        <span className="shot-sep" />
        <button className="shot-tool" title="Undo (Ctrl+Z)" disabled={!history.length} onClick={undo}><Icon name="back" size={15} /><span>Undo</span></button>
        <span className="shot-grow">{note}</span>
        <button className="btn" onClick={copy}><Icon name="doc" size={14} /> Copy</button>
        <button className="btn" onClick={save}><Icon name="download" size={14} /> Save</button>
        <button className="btn primary" onClick={toAi}><Icon name="spark" size={14} /> Send to AI</button>
        <button className="icon-btn" title="Close (Esc)" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="shot-stage" ref={wrap}>
        {shot.error ? <p className="error">{shot.error}</p> : (
          <div className="shot-canvas" style={{ width: (cv.current?.width ?? 0) * scale || undefined }}>
            <canvas ref={cv} style={{ width: '100%', cursor: tool === 'text' ? 'text' : 'crosshair' }} onMouseDown={down} onMouseMove={move} onMouseUp={up} onMouseLeave={up} />
            {preview && <div className={'shot-sel ' + tool} style={{ ...preview, borderColor: tool === 'crop' || tool === 'blur' ? undefined : color }} />}
            {drag && tool === 'pen' && <svg className="shot-pen"><polyline points={drag.pts.map(([x, y]) => `${x * scale},${y * scale}`).join(' ')} stroke={color} /></svg>}
            {typing && (
              <textarea className="shot-text" autoFocus value={typing.value} style={{ left: typing.x * scale, top: typing.y * scale, color }}
                onChange={(e) => setTyping({ ...typing, value: e.target.value })} onBlur={placeText}
                onKeyDown={(e) => { if (e.key === 'Escape') setTyping(null); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); placeText() } }} placeholder="Type, then Enter" />
            )}
          </div>
        )}
        {tool === 'crop' && !shot.error && <p className="shot-hint">Drag over the part you want to keep.</p>}
      </div>
    </div>
  )
}
