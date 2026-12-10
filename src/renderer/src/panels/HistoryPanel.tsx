import { useEffect, useState } from 'react'
import { call, hostOf, type Suggestion } from '../api'
import { Icon } from '../components/Icon'

interface Row { url: string; title: string; last?: number }

export default function HistoryPanel() {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [n, setN] = useState(0)
  const [pages, setPages] = useState<{ url: string; title: string; snippet: string }[]>([])

  useEffect(() => {
    if (q.trim()) {
      call<Suggestion[]>('suggest', q).then((r) => setRows(r.filter((s) => s.kind !== 'tab')))
      call<typeof pages>('searchPages', q).then(setPages)
    } else { call<Row[]>('history').then(setRows); setPages([]) }
  }, [q, n])

  const day = (t?: number) => (t ? new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) : '')
  let lastDay = ''

  return (
    <div className="history">
      <h2><Icon name="history" /> History</h2>
      <input className="search" placeholder="Search history — titles and page text" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul>
        {rows.map((r) => {
          const d = day(r.last)
          const head = d && d !== lastDay ? ((lastDay = d), <li className="day" key={'d' + d}>{d}</li>) : null
          return [
            head,
            <li key={r.url} className="h-row" onClick={() => call('navigate', r.url)} title={r.url}>
              <img src={`https://icons.duckduckgo.com/ip3/${hostOf(r.url)}.ico`} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
              <span className="h-title">{r.title || r.url}</span>
              <span className="muted">{hostOf(r.url)}</span>
            </li>
          ]
        })}
        {pages.filter((p) => !rows.some((r) => r.url === p.url)).length > 0 && <li className="day">Found in page text</li>}
        {pages.filter((p) => !rows.some((r) => r.url === p.url)).map((p) => (
          <li key={'p' + p.url} className="h-row text-hit" onClick={() => call('navigate', p.url)} title={p.url}>
            <img src={`https://icons.duckduckgo.com/ip3/${hostOf(p.url)}.ico`} alt="" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />
            <span className="h-title">{p.title || p.url}<small>{p.snippet.split(/(\[\[.*?\]\])/).map((part, i) => part.startsWith('[[') ? <mark key={i}>{part.slice(2, -2)}</mark> : part)}</small></span>
          </li>
        ))}
        {!rows.length && !pages.length && <li className="muted">Nothing here.</li>}
      </ul>
      <button className="btn subtle" onClick={async () => { await call('clearHistory'); setN((x) => x + 1) }}>Clear all history</button>
    </div>
  )
}
