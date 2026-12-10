// Password manager: search, show/copy, edit, delete, add, import from Chrome CSV, export.
import { useEffect, useState } from 'react'
import { call } from '../api'
import { Icon } from '../components/Icon'
import { Toggle } from './ControlPanel'
import type { Settings } from '../api'

interface Login { id: number; origin: string; username: string; updated: number }

const host = (o: string) => o.replace(/^https?:\/\//, '')
const errText = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export default function PasswordsPanel({ settings }: { settings: Settings }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Login[]>([])
  const [shown, setShown] = useState<Record<number, string>>({})
  const [edit, setEdit] = useState<{ id: number | null; site: string; username: string; password: string } | null>(null)
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState('')

  const load = () => call<Login[]>('pwList', q).then(setRows)
  useEffect(() => { load() }, [q])

  const reveal = async (id: number) => {
    if (shown[id] !== undefined) return setShown(({ [id]: _, ...rest }) => rest)
    const p = await call<string>('pwReveal', id)
    setShown((s) => ({ ...s, [id]: p }))
  }
  const copy = (id: number, what: 'username' | 'password') => {
    call('pwCopy', id, what)
    setCopied(id + what)
    setTimeout(() => setCopied(''), 1500)
  }
  const saveEdit = async () => {
    if (!edit) return
    try {
      if (edit.id == null) await call('pwAdd', edit.site, edit.username, edit.password)
      else await call('pwUpdate', edit.id, edit.username, edit.password)
      setEdit(null); setShown({}); load()
    } catch (e) { setMsg(errText(e)) }
  }

  return (
    <div className="passwords">
      <h2><Icon name="key" /> Passwords</h2>
      <div className="ctl-row" style={{ paddingTop: 0 }}>
        <div><b>Offer to save passwords</b><p className="muted">When you log in, Abyss asks once. Click a login field to fill it.</p></div>
        <Toggle on={settings.offerPasswords} onChange={(v) => call('setSettings', { offerPasswords: v })} />
      </div>
      <input className="search" placeholder="Search sites or usernames" value={q} onChange={(e) => setQ(e.target.value)} />

      {edit && (
        <div className="pw-edit">
          {edit.id == null && <label className="field"><span>Site</span><input value={edit.site} placeholder="example.com" onChange={(e) => setEdit({ ...edit, site: e.target.value })} /></label>}
          <label className="field"><span>Username</span><input value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></label>
          <label className="field"><span>{edit.id == null ? 'Password' : 'New password (leave empty to keep)'}</span><input type="password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></label>
          <div className="sc-actions"><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" onClick={saveEdit}>Save</button></div>
        </div>
      )}

      <ul className="pw-list">
        {rows.map((r) => (
          <li key={r.id}>
            <img src={`https://icons.duckduckgo.com/ip3/${host(r.origin)}.ico`} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
            <div className="pw-main">
              <b>{host(r.origin)}</b>
              <span className="muted">{r.username || '(no username)'}</span>
              <span className="mono pw-secret">{shown[r.id] ?? '••••••••••'}</span>
            </div>
            <div className="pw-actions">
              <button className="icon-btn" title={shown[r.id] !== undefined ? 'Hide' : 'Show password'} onClick={() => reveal(r.id)}><Icon name={shown[r.id] !== undefined ? 'eye-off' : 'eye'} size={14} /></button>
              <button className="icon-btn" title="Copy username" onClick={() => copy(r.id, 'username')}><Icon name={copied === r.id + 'username' ? 'check' : 'user'} size={14} /></button>
              <button className="icon-btn" title="Copy password (cleared from clipboard after 30 s)" onClick={() => copy(r.id, 'password')}><Icon name={copied === r.id + 'password' ? 'check' : 'key'} size={14} /></button>
              <button className="icon-btn" title="Edit" onClick={() => setEdit({ id: r.id, site: r.origin, username: r.username, password: '' })}><Icon name="edit" size={14} /></button>
              <button className="icon-btn" title="Delete" onClick={() => call('pwDelete', r.id).then(load)}><Icon name="trash" size={14} /></button>
            </div>
          </li>
        ))}
        {!rows.length && <li className="muted">{q ? 'No matches.' : 'No saved passwords yet.'}</li>}
      </ul>

      <div className="pw-tools">
        <button className="btn" onClick={() => setEdit({ id: null, site: '', username: '', password: '' })}><Icon name="plus" size={14} /> Add</button>
        <label className="btn file">
          <Icon name="import" size={14} /> Import CSV
          <input type="file" accept=".csv" hidden onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              const r = await call<{ added: number; skipped: number }>('pwImport', await f.text())
              setMsg(`Imported ${r.added} passwords` + (r.skipped ? ` (${r.skipped} rows skipped)` : '') + '. You can now delete the CSV file — it is not encrypted.')
              load()
            } catch (err) { setMsg(errText(err)) }
          }} />
        </label>
        <button className="btn" onClick={async () => { if (await call('pwExport')) setMsg('Exported. Keep that file safe — it is not encrypted.') }}><Icon name="download" size={14} /> Export</button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
      <p className="muted small">From Chrome: Settings → Passwords → ⚙ → Export passwords, then Import CSV here. Edge, Brave and Opera have the same option.</p>
    </div>
  )
}
