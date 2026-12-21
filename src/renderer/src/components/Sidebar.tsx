import { useEffect, useRef, useState } from 'react'
import { call, hostOf, isInternal, type BrowserState, type Stats, type TabInfo, type VpnState } from '../api'
import { sfx } from '../sounds'
import type { PanelId } from '../App'
import { Icon } from './Icon'

interface Props {
  state: BrowserState
  collapsed: boolean
  stats: Stats | null
  vpn: VpnState
  renameSpace: string | null
  onRenamed: () => void
  openPanel: (p: PanelId) => void
}

const SPACE_COLORS = ['#22d3ee', '#e879f9', '#8b7cff', '#3ddc97', '#fbbf24', '#fb7185', '#60a5fa']

export default function Sidebar({ state, collapsed, stats, vpn, renameSpace, onRenamed, openPanel }: Props) {
  const tabs = state.tabs.filter((t) => t.spaceId === state.activeSpace)
  const pinned = tabs.filter((t) => t.pinned)
  const normal = tabs.filter((t) => !t.pinned)
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const space = state.spaces.find((s) => s.id === state.activeSpace)

  const drop = (targetIdx: number) => {
    if (drag != null) call('moveTab', drag, targetIdx)
    setDrag(null)
    setOver(null)
  }

  return (
    <nav className="sidebar" style={{ ['--space' as any]: space?.color ?? 'var(--accent)' }}>
      <div className="side-top drag">
        <div className="brand" title="Abyss">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden>
            <defs>
              <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="var(--accent)" />
                <stop offset="1" stopColor="var(--accent-2)" />
              </linearGradient>
            </defs>
            <path d="M16 3 L29 27 H3 Z" fill="none" stroke="url(#lg)" strokeWidth="2.6" strokeLinejoin="round" />
            <circle cx="16" cy="19" r="3.2" fill="url(#lg)" />
          </svg>
          {!collapsed && <span>ABYSS</span>}
        </div>
        <button className="icon-btn nodrag" title="Collapse sidebar (Ctrl+Shift+B)" onClick={() => call('setSettings', { sidebarCollapsed: !collapsed })}>
          <Icon name={collapsed ? 'expand' : 'collapse'} />
        </button>
      </div>

      <SpaceBar state={state} collapsed={collapsed} renameSpace={renameSpace} onRenamed={onRenamed} />

      {pinned.length > 0 && (
        <div className="pinned">
          {pinned.map((t) => (
            <button
              key={t.id}
              className={'pin' + (t.id === state.activeId ? ' active' : '')}
              title={t.title}
              onClick={() => { sfx.click(); call('activate', t.id) }}
              onContextMenu={(e) => { e.preventDefault(); call('tabMenu', t.id) }}
            >
              <Favicon tab={t} />
              {t.audible && <span className="pin-audio" />}
            </button>
          ))}
        </div>
      )}

      <button className="new-tab" onClick={() => { sfx.open(); call('newTab') }} title="New tab (Ctrl+T)">
        <Icon name="plus" />
        {!collapsed && <span>New tab</span>}
      </button>

      <div className="tab-list" onDragOver={(e) => e.preventDefault()} onDrop={() => drop(pinned.length + normal.length)}>
        {normal.map((t, i) => (
          <div
            key={t.id}
            className={'tab' + (t.id === state.activeId ? ' active' : '') + (state.split?.includes(t.id) ? ' paired' : '') + (t.sleeping ? ' asleep' : '') + (over === i ? ' over' : '')}
            draggable
            onDragStart={() => setDrag(t.id)}
            onDragOver={(e) => { e.preventDefault(); setOver(i) }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.stopPropagation(); drop(pinned.length + i) }}
            onClick={() => { sfx.click(); call('activate', t.id) }}
            onAuxClick={(e) => { if (e.button === 1) { sfx.close(); call('close', t.id) } }}
            onContextMenu={(e) => { e.preventDefault(); call('tabMenu', t.id) }}
            title={t.title + (t.sleeping ? ' — asleep' : '')}
          >
            <Favicon tab={t} />
            {!collapsed && <span className="tab-title">{t.title || hostOf(t.url) || 'New Tab'}</span>}
            {!collapsed && (t.audible || t.muted) && (
              <button className="tab-audio" title={t.muted ? 'Unmute' : 'Mute'} onClick={(e) => { e.stopPropagation(); call('toggleMute', t.id) }}>
                <Icon name={t.muted ? 'muted' : 'sound'} />
              </button>
            )}
            {!collapsed && t.sleeping && <span className="tab-zz">zz</span>}
            {!collapsed && (
              <button className="tab-close" title="Close (Ctrl+W)" onClick={(e) => { e.stopPropagation(); sfx.close(); call('close', t.id) }}>
                <Icon name="x" />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="side-bottom">
        <button className="mini-stats" onClick={() => openPanel('control')} title="Abyss Control (Ctrl+Shift+G)">
          <Meter label="CPU" value={stats?.totalCpu ?? 0} max={100} unit="%" collapsed={collapsed} />
          <Meter label="RAM" value={stats?.totalMemMB ?? 0} max={Math.max(4096, stats?.totalMemMB ?? 0)} unit="MB" collapsed={collapsed} />
          {stats?.game && !collapsed && <div className="game-chip">🎮 Game mode · {stats.game}</div>}
        </button>
        <div className="side-actions">
          <button className={'icon-btn vpn-dot ' + vpn.status} title={'VPN: ' + vpn.status} onClick={() => openPanel('vpn')}>
            <Icon name="vpn" />
          </button>
          <button className="icon-btn" title="History (Ctrl+H)" onClick={() => openPanel('history')}>
            <Icon name="history" />
          </button>
          <button className="icon-btn" title="Settings & themes" onClick={() => openPanel('settings')}>
            <Icon name="gear" />
          </button>
        </div>
      </div>
    </nav>
  )
}

function SpaceBar({ state, collapsed, renameSpace, onRenamed }: Pick<Props, 'state' | 'collapsed' | 'renameSpace' | 'onRenamed'>) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const editing = adding || !!renameSpace
  useEffect(() => {
    if (renameSpace) setName(state.spaces.find((s) => s.id === renameSpace)?.name ?? '')
  }, [renameSpace])
  useEffect(() => { if (editing) ref.current?.focus() }, [editing])

  const commit = () => {
    const n = name.trim()
    if (n) {
      if (renameSpace) call('updateSpace', renameSpace, { name: n })
      else call('addSpace', n, SPACE_COLORS[state.spaces.length % SPACE_COLORS.length])
    }
    setAdding(false)
    setName('')
    onRenamed()
  }

  return (
    <div className="spaces">
      {state.spaces.map((s) => (
        <button
          key={s.id}
          className={'space' + (s.id === state.activeSpace ? ' active' : '')}
          style={{ ['--c' as any]: s.color }}
          title={s.name + (s.vpn ? ' (VPN)' : '') + ' — right-click for options'}
          onClick={() => { sfx.click(); call('switchSpace', s.id) }}
          onContextMenu={(e) => { e.preventDefault(); call('spaceMenu', s.id) }}
        >
          <span className="space-dot">{s.name.slice(0, 1).toUpperCase()}</span>
          {!collapsed && s.id === state.activeSpace && <span className="space-name">{s.name}</span>}
          {s.vpn && <span className="space-vpn" />}
        </button>
      ))}
      {editing ? (
        <input
          ref={ref}
          className="space-input"
          placeholder={renameSpace ? 'Rename Space' : 'Space name'}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setAdding(false); onRenamed() } }}
          onBlur={commit}
        />
      ) : (
        <button className="space add" title="New Space (separate logins & cookies)" onClick={() => setAdding(true)}>
          <Icon name="plus" />
        </button>
      )}
    </div>
  )
}

export function Favicon({ tab }: { tab: TabInfo }) {
  const [err, setErr] = useState(false)
  useEffect(() => setErr(false), [tab.favicon])
  if (tab.loading) return <span className="fav spin" />
  if (tab.url.startsWith('abyss://games')) return <span className="fav home"><Icon name="game" /></span>
  if (tab.url.startsWith('abyss://ai')) return <span className="fav home"><Icon name="spark" /></span>
  if (isInternal(tab.url)) return <span className="fav home"><Icon name="home" /></span>
  if (tab.favicon && !err) return <img className="fav" src={tab.favicon} onError={() => setErr(true)} alt="" />
  return <span className="fav letter">{(hostOf(tab.url)[0] || '•').toUpperCase()}</span>
}

function Meter({ label, value, max, unit, collapsed }: { label: string; value: number; max: number; unit: string; collapsed: boolean }) {
  const pct = Math.min(100, (value / max) * 100)
  return (
    <div className="meter">
      <span className="meter-label">{label}</span>
      {!collapsed && <span className="meter-val">{unit === 'MB' && value > 1024 ? (value / 1024).toFixed(1) + ' GB' : Math.round(value) + ' ' + unit}</span>}
      <div className="meter-bar"><div style={{ width: pct + '%' }} /></div>
    </div>
  )
}
