// Chrome-style tab strip across the top of the window. Tabs shrink as more open; pinned tabs are icons.
import { useEffect, useRef, useState } from 'react'
import { call, hostOf, type BrowserState } from '../api'
import { sfx } from '../sounds'
import { Favicon } from './Sidebar'
import { Icon } from './Icon'
import AccountMenu, { Avatar } from './AccountMenu'

interface Props {
  state: BrowserState
  renameSpace: string | null
  onRenamed: () => void
  holdOverlay: (on: boolean) => void
  onManage: () => void
}

export default function TabStrip({ state, renameSpace, onRenamed, holdOverlay, onManage }: Props) {
  const [menu, setMenu] = useState<DOMRect | null>(null)
  const [profMenu, setProfMenu] = useState<DOMRect | null>(null) // profile button: default for new tabs
  const held = useRef(false)
  const open = !!menu || !!profMenu
  useEffect(() => { if (held.current !== open) { held.current = open; holdOverlay(open) } }, [open])
  const multi = state.accounts.length > 1
  const tabs = state.tabs.filter((t) => t.spaceId === state.activeSpace)
  const space = state.spaces.find((s) => s.id === state.activeSpace)
  const profile = state.accounts.find((a) => a.id === space?.account) ?? state.accounts[0] // same rule as defaultIdentity() in main
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [name, setName] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!renameSpace) return
    setName(state.spaces.find((s) => s.id === renameSpace)?.name ?? '')
    setTimeout(() => { input.current?.focus(); input.current?.select() }, 0)
  }, [renameSpace])

  const commit = () => {
    if (renameSpace && name.trim()) call('updateSpace', renameSpace, { name: name.trim() })
    onRenamed()
  }

  const drop = (i: number) => {
    if (drag != null) call('moveTab', drag, i)
    setDrag(null)
    setOver(null)
  }

  return (
    <div className="tabstrip drag">
      {renameSpace ? (
        <input
          ref={input}
          className="space-input nodrag"
          value={name}
          placeholder="Space name"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') onRenamed() }}
          onBlur={commit}
        />
      ) : (
        <button
          className="space-btn nodrag"
          style={{ ['--c' as any]: space?.color ?? 'var(--accent)' }}
          title="Spaces — separate tabs, cookies and logins. Click to switch, right-click for options."
          onClick={() => call('spacesMenu')}
          onContextMenu={(e) => { e.preventDefault(); if (space) call('spaceMenu', space.id) }}
        >
          <span className="space-dot">{space?.name.slice(0, 1).toUpperCase()}</span>
          <span className="space-name">{space?.name}</span>
          {space?.vpn && <span className="space-vpn" />}
        </button>
      )}
      {profile && (
        <button className={'profile-btn nodrag' + (profMenu ? ' open' : '')} title={'New tabs open as ' + profile.name + '. Click to change.'}
          onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setProfMenu((m) => (m ? null : r)) }}>
          <Avatar identity={profile.id} state={state} size={20} />
          <span className="profile-name">{profile.name}</span>
          <Icon name="chevron" size={12} />
        </button>
      )}
      {profMenu && profile && <AccountMenu state={state} anchor={profMenu} current={profile.id} pickDefault onClose={() => setProfMenu(null)} onManage={onManage} />}

      <div className="strip-tabs" onDragOver={(e) => e.preventDefault()} onDrop={() => drop(tabs.length)}>
        {tabs.map((t, i) => (
          <div
            key={t.id}
            className={'ttab nodrag' + (t.id === state.activeId ? ' active' : '') + (state.split?.includes(t.id) ? ' paired' : '') + (t.pinned ? ' pinned' : '') + (t.sleeping ? ' asleep' : '') + (over === i ? ' over' : '') + (t.identity === 'incognito' || t.identity === 'guest' ? ' private ' + t.identity : '')}
            style={{ ['--acct' as any]: multi ? state.accounts.find((a) => a.id === t.identity)?.color : undefined }}
            draggable
            onDragStart={() => setDrag(t.id)}
            onDragOver={(e) => { e.preventDefault(); setOver(i) }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.stopPropagation(); drop(i) }}
            onMouseDown={(e) => { if (e.button === 0) { sfx.click(); call('activate', t.id) } }}
            onAuxClick={(e) => { if (e.button === 1) { sfx.close(); call('close', t.id) } }}
            onContextMenu={(e) => { e.preventDefault(); call('tabMenu', t.id) }}
            title={t.title + (t.sleeping ? ' — asleep' : '') + (t.identity === 'incognito' ? ' — Incognito' : t.identity === 'guest' ? ' — Guest' : multi ? ' — ' + (state.accounts.find((a) => a.id === t.identity)?.name ?? '') : '')}
          >
            {(t.identity === 'incognito' || t.identity === 'guest' || (multi && !t.pinned)) && <Avatar identity={t.identity} state={state} size={14} />}
            <Favicon tab={t} />
            {!t.pinned && <span className="tab-title">{t.title || hostOf(t.url) || 'New Tab'}</span>}
            {(t.audible || t.muted) && (
              <button className="tab-audio" title={t.muted ? 'Unmute' : 'Mute'} onMouseDown={(e) => e.stopPropagation()} onClick={() => call('toggleMute', t.id)}>
                <Icon name={t.muted ? 'muted' : 'sound'} size={13} />
              </button>
            )}
            {!t.pinned && (
              <button className="tab-close" title="Close (Ctrl+W)" onMouseDown={(e) => e.stopPropagation()} onClick={() => { sfx.close(); call('close', t.id) }}>
                <Icon name="x" size={13} />
              </button>
            )}
          </div>
        ))}
        <div className="strip-new-wrap nodrag">
          <button className="strip-new" title="New tab (Ctrl+T)" onClick={() => { sfx.open(); call('newTab') }}>
            <Icon name="plus" />
          </button>
          <button className={'strip-more' + (menu ? ' open' : '')} title="New Incognito, Guest or other-account tab" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu((m) => (m ? null : r)) }}>
            <Icon name="chevron" size={13} />
          </button>
          {menu && <AccountMenu state={state} anchor={menu} current={state.tabs.find((x) => x.id === state.activeId)?.identity ?? ''} onClose={() => setMenu(null)} onManage={onManage} />}
        </div>
      </div>
      <div className="caption-space" />
    </div>
  )
}
