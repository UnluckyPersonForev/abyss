import { call, type DownloadInfo } from '../api'
import { Icon } from '../components/Icon'

const size = (b: number) => (b > 1 << 30 ? (b / (1 << 30)).toFixed(2) + ' GB' : b > 1 << 20 ? (b / (1 << 20)).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB')

export default function DownloadsPanel({ downloads }: { downloads: DownloadInfo[] }) {
  return (
    <div className="downloads">
      <h2><Icon name="download" /> Downloads</h2>
      {!downloads.length && <p className="muted">Nothing downloaded in this session yet. Files go straight to your Downloads folder.</p>}
      <ul>
        {downloads.map((d) => (
          <li key={d.id} className={d.state}>
            <button className="dl-name" onClick={() => d.state === 'completed' && call('openDownload', d.path)} title="Open">{d.file}</button>
            <div className="dl-bar"><div style={{ width: (d.total ? (d.received / d.total) * 100 : d.state === 'completed' ? 100 : 30) + '%' }} /></div>
            <div className="dl-meta">
              <span className="muted">{d.state === 'progressing' ? `${size(d.received)} of ${d.total ? size(d.total) : '?'}` : d.state === 'completed' ? size(d.received) : d.state}</span>
              <button className="icon-btn" title="Show in folder" onClick={() => call('showDownload', d.path)}><Icon name="folder" size={14} /></button>
            </div>
          </li>
        ))}
      </ul>
      {downloads.length > 0 && <button className="btn subtle" onClick={() => call('clearDownloads')}>Clear finished</button>}
    </div>
  )
}
