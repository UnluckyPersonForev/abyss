// Theme Studio: make or edit a theme. Every change is applied to the whole browser at once (the
// browser itself is the preview); Cancel puts the saved theme back. The AI can fill it from a description.
import { useEffect, useRef, useState } from 'react'
import { call } from '../api'
import { sfx } from '../sounds'
import { Icon } from './Icon'
import { COLOR_FIELDS, FONTS, WALLPAPERS, applyTheme, fromSpec, isCustom, resolveSpecBg, themeById, toSpec, type ThemeSpec } from '../themes'
import { ThemeBackground } from './Wallpaper'
import ColorPicker from './ColorPicker'
import Dropdown from './Dropdown'

const errMsg = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export default function ThemeStudio({ start, current, onClose }: { start: { id?: string; spec?: ThemeSpec }; current: string; onClose: () => void }) {
  // Editing one of your own themes keeps its id; anything else becomes a new theme.
  const editing = start.id && isCustom(start.id) ? start.id : null
  const [spec, setSpec] = useState<ThemeSpec>(() => {
    if (start.spec) return { ...fromSpecSafe(start.spec) }
    const t = themeById(start.id ?? current)
    return editing ? toSpec(t) : { ...toSpec(t), name: t.name + ' (my version)', tagline: 'Made by you' }
  })
  // An AI spec may name a picture by address: download it once so the preview and the saved theme use the copy.
  useEffect(() => { if (spec.background?.image_url) resolveSpecBg(spec).then(setSpec) }, [spec.background?.image_url])
  const [draw, setDraw] = useState('')
  const [bgBusy, setBgBusy] = useState('')
  const [picUrl, setPicUrl] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const setBg = (b: ThemeSpec['background']) => setSpec((s) => ({ ...s, background: b }))
  const bgTask = async (what: string, fn: () => Promise<ThemeSpec['background']>) => {
    setErr(''); setBgBusy(what)
    try { setBg({ dim: spec.background?.dim ?? 25, ...(await fn()) }) } catch (e) { setErr(errMsg(e)) }
    setBgBusy('')
  }
  const upload = (f: File) => bgTask('upload', async () => ({ file: await call<string>('themeAssetSave', await shrinkPicture(f)) }))
  const fromUrl = () => picUrl.trim() && bgTask('url', async () => ({ file: await call<string>('themeAssetFromUrl', picUrl.trim()) }))
  const drawIt = () => draw.trim() && bgTask('draw', async () => ({ svg: await call<string>('aiBackground', draw.trim()) }))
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
    try { setSpec(fromSpecSafe(await resolveSpecBg(await call<ThemeSpec>('aiTheme', ask.trim())))) } catch (e) { setErr(errMsg(e)) }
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
            <ColorPicker key={k} label={label} value={spec.colors[k] ?? '#000000'} onChange={(v) => setColor(k, v)}
              swatches={Object.values(spec.colors).filter((c): c is string => !!c)} />
          ))}
        </div>

        <div className="studio-grid">
          {/* div, not label: a label would click the dropdown's button again after a pick */}
          <div className="field"><span>Font</span>
            <Dropdown value={spec.font ?? FONTS[0].id} onChange={(v) => set({ font: v })}
              choices={FONTS.map((f) => ({ value: f.id, label: f.id, style: { fontFamily: f.css } }))} />
          </div>
          <div className="field"><span>Animated pattern{spec.background ? ' (when no picture)' : ''}</span>
            <Dropdown value={spec.wallpaper ?? 'ripple'} onChange={(v) => set({ wallpaper: v })}
              choices={WALLPAPERS.map((w) => ({ value: w.id, label: w.label }))} />
          </div>
          <label className="field"><span>Corners: {spec.radius ?? 10}px</span>
            <input type="range" min={0} max={20} value={spec.radius ?? 10} onChange={(e) => set({ radius: Number(e.target.value) })} />
          </label>
          <label className="field studio-light"><span>Light theme</span>
            <input type="checkbox" checked={!!spec.light} onChange={(e) => set({ light: e.target.checked })} />
          </label>
        </div>

        <div className="studio-bg">
          <ThemeBackground theme={fromSpec(spec, 'preview')} className="studio-bg-preview" />
          <div className="studio-bg-tools">
            <b>New tab background</b>
            <div className="studio-bg-row">
              <button className="btn" disabled={!!bgBusy} onClick={() => picker.current?.click()}>{bgBusy === 'upload' ? 'Saving…' : 'Upload picture'}</button>
              <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
              {spec.background && <button className="btn" onClick={() => setBg(undefined)}>Use the pattern</button>}
            </div>
            <div className="studio-bg-row">
              <input value={picUrl} onChange={(e) => setPicUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && fromUrl()} placeholder="…or paste a picture address" />
              <button className="btn" disabled={!!bgBusy || !picUrl.trim()} onClick={fromUrl}>{bgBusy === 'url' ? 'Getting…' : 'Use'}</button>
            </div>
            <div className="studio-bg-row">
              <input value={draw} onChange={(e) => setDraw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && drawIt()} placeholder="…or describe one for the AI to draw" />
              <button className="btn" disabled={!!bgBusy || !draw.trim()} onClick={drawIt}>{bgBusy === 'draw' ? 'Drawing…' : 'Draw'}</button>
            </div>
            {spec.background && (
              <label className="studio-dim"><span>Dim: {spec.background.dim ?? 25}%</span>
                <input type="range" min={0} max={80} value={spec.background.dim ?? 25} onChange={(e) => setBg({ ...spec.background, dim: Number(e.target.value) })} />
              </label>
            )}
          </div>
        </div>

        <p className="muted small">The whole browser shows your changes as you make them; the background shows on new tabs.</p>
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

/** Big photos are shrunk to 2560 px on the long side (JPEG) before they are stored; GIFs stay as they are. */
async function shrinkPicture(f: File): Promise<string> {
  const url = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(f) })
  if (f.type === 'image/gif') return url
  const img = new Image()
  img.src = url
  await img.decode()
  const k = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight))
  if (k === 1 && url.length < 4e6 && /^data:image\/(jpeg|png|webp)/.test(url)) return url
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.88)
}

/** Runs an AI or pasted spec through fromSpec so every colour is a valid #rrggbb before it reaches the pickers. */
function fromSpecSafe(raw: Partial<ThemeSpec>): ThemeSpec {
  return toSpec(fromSpec(raw ?? {}))
}
