// Archived tabs: tabs Abyss filed away after they sat unused. Click to reopen where they were.
import { useEffect, useState } from 'react'
import { call, hostOf, type Settings } from '../api'
import { Icon } from '../components/Icon'
import Dropdown from '../components/Dropdown'

interface Archived { id: number; url: string; title: string; favicon?: string; archived: number }

export const ARCHIVE_CHOICES: [number, string][] = [[0, 'Never'], [6, '6 hours'], [12, '12 hours'], [24, '1 day'], [72, '3 days'], [168, '1 week']]

export default function ArchivePanel({ settings }: { settings: Settings }) {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Archived[]>([])
  const load = () => call<Archived[]>('archiveList', q).then(setRows)
  useEffect(() => { load() }, [q])

  let lastDay = ''
  return (
    <div className="history archive">
      <h2><Icon name="archive" /> Archived tabs</h2>
      <div className="ctl-row" style={{ paddingTop: 0 }}>
        <div><b>Archive tabs unused for</b><p className="muted">Pinned and playing tabs stay open.</p></div>
        <Dropdown className="inline" value={String(settings.archiveAfterHours)} onChange={(v) => call('setSettings', { archiveAfterHours: +v })}
          choices={ARCHIVE_CHOICES.map(([h, l]) => ({ value: String(h), label: String(l) }))} />
      </div>
      <input className="search" placeholder="Search archived tabs" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul>
        {rows.map((r) => {
          const d = new Date(r.archived).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
          const head = d !== lastDay ? ((lastDay = d), <li className="day" key={'d' + r.id}>{d}</li>) : null
          return [
            head,
            <li key={r.id} className="h-row" title={r.url} onClick={() => call('archiveRestore', r.id).then(load)}>
              <img src={r.favicon || `https://icons.duckduckgo.com/ip3/${hostOf(r.url)}.ico`} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
              <span className="h-title">{r.title || r.url}</span>
              <button className="icon-btn" title="Delete from archive" onClick={(e) => { e.stopPropagation(); call('archiveDelete', r.id).then(load) }}><Icon name="x" size={13} /></button>
            </li>
          ]
        })}
        {!rows.length && <li className="muted">{q ? 'No matches.' : 'Nothing archived yet. Tabs you don’t use for a while end up here instead of piling up.'}</li>}
      </ul>
      {rows.length > 0 && <button className="btn subtle" onClick={() => call('archiveClear').then(load)}>Clear archive</button>}
    </div>
  )
}
