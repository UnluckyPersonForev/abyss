// Theme Studio: make or edit a theme. Every change is applied to the whole browser at once (the
// browser itself is the preview); Cancel puts the saved theme back. The AI can fill it from a description.
import { useEffect, useState } from 'react'
import { call } from '../api'
import { sfx } from '../sounds'
import { Icon } from './Icon'
import { COLOR_FIELDS, FONTS, WALLPAPERS, applyTheme, fromSpec, isCustom, themeById, toSpec, type ThemeSpec } from '../themes'

const errMsg = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export default function ThemeStudio({ start, current, onClose }: { start: { id?: string; spec?: ThemeSpec }; current: string; onClose: () => void }) {
  // Editing one of your own themes keeps its id; anything else becomes a new theme.
  const editing = start.id && isCustom(start.id) ? start.id : null
  const [spec, setSpec] = useState<ThemeSpec>(() => {
    if (start.spec) return { ...fromSpecSafe(start.spec) }
    const t = themeById(start.id ?? current)
    return editing ? toSpec(t) : { ...toSpec(t), name: t.name + ' (my version)', tagline: 'Made by you' }
  })
  const [ask, setAsk] = useState('')
  const [asking, setAsking] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { applyTheme(fromSpec(spec, editing ?? 'preview')) }, [spec])
  const cancel = () => { applyTheme(themeById(current)); onClose() }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && cancel()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [current])

  const set = (p: Partial<ThemeSpec>) => setSpec((s) => ({ ...s, ...p }))
  const setColor = (k: keyof ThemeSpec['colors'], v: string) => setSpec((s) => ({ ...s, colors: { ...s.colors, [k]: v } }))

  const save = async () => {
    sfx.click()
    await call('themeSave', fromSpec(spec, editing ?? undefined), true)
    onClose()
  }
  const remove = async () => {
    if (!editing) return
    await call('themeDelete', editing)
    onClose()
  }
  const askAi = async () => {
    if (!ask.trim() || asking) return
    setErr(''); setAsking(true)
    try { setSpec(fromSpecSafe(await call<ThemeSpec>('aiTheme', ask.trim()))) } catch (e) { setErr(errMsg(e)) }
    setAsking(false)
  }

  return (
    <div className="studio-scrim" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div className="studio">
        <div className="studio-head">
          <Icon name="palette" />
          <h2>{editing ? 'Edit theme' : 'New theme'}</h2>
          <button className="icon-btn" title="Close (Esc)" onClick={cancel}><Icon name="x" /></button>
        </div>

        <div className="studio-ai">
          <Icon name="spark" size={15} />
          <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && askAi()}
            placeholder="Describe a theme for the AI, e.g. “cozy autumn forest at night”" />
          <button className="btn primary" disabled={asking || !ask.trim()} onClick={askAi}>{asking ? 'Making…' : 'Make it'}</button>
        </div>
        {err && <p className="error">{err}</p>}

        <div className="studio-grid">
          <label className="field"><span>Name</span><input value={spec.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} /></label>
          <label className="field"><span>Short description</span><input value={spec.tagline ?? ''} maxLength={60} onChange={(e) => set({ tagline: e.target.value })} /></label>
        </div>

        <div className="studio-colors">
          {COLOR_FIELDS.map(([k, label]) => (
            <label key={k} className="studio-color" title={label}>
              <input type="color" value={spec.colors[k] ?? '#000000'} onChange={(e) => setColor(k, e.target.value)} />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <div className="studio-grid">
          <label className="field"><span>Font</span>
            <select value={spec.font} onChange={(e) => set({ font: e.target.value })}>
              {FONTS.map((f) => <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>{f.id}</option>)}
            </select>
          </label>
          <label className="field"><span>New tab background</span>
            <select value={spec.wallpaper} onChange={(e) => set({ wallpaper: e.target.value })}>
              {WALLPAPERS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Corners: {spec.radius ?? 10}px</span>
            <input type="range" min={0} max={20} value={spec.radius ?? 10} onChange={(e) => set({ radius: Number(e.target.value) })} />
          </label>
          <label className="field studio-light"><span>Light theme</span>
            <input type="checkbox" checked={!!spec.light} onChange={(e) => set({ light: e.target.checked })} />
          </label>
        </div>

        <p className="muted small">The whole browser shows your changes as you make them.</p>
        <div className="studio-actions">
          {editing && <button className="btn danger" onClick={remove}><Icon name="trash" size={14} /> Delete</button>}
          <span />
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn primary" onClick={save}>{editing ? 'Save' : 'Save theme'}</button>
        </div>
      </div>
    </div>
  )
}

/** Runs an AI or pasted spec through fromSpec so every colour is a valid #rrggbb before it reaches the pickers. */
function fromSpecSafe(raw: Partial<ThemeSpec>): ThemeSpec {
  return toSpec(fromSpec(raw ?? {}))
}
