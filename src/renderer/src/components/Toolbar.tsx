import { RefObject, useEffect, useRef, useState } from 'react'
import { call, on, displayUrl, hostOf, isInternal, type DownloadInfo, type Settings, type Stats, type Suggestion, type TabInfo, type VpnState } from '../api'
import type { PanelId } from '../App'
import { Icon } from './Icon'
import MainMenu from './MainMenu'
import AccountMenu, { Avatar } from './AccountMenu'
import type { BrowserState } from '../api'

interface Props {
  tab: TabInfo | null
  addressRef: RefObject<HTMLInputElement | null>
  settings: Settings
  vpn: VpnState
  stats: Stats | null
  panel: PanelId
  downloads: DownloadInfo[]
  togglePanel: (p: PanelId) => void
  holdOverlay: (on: boolean) => void
  openPalette: () => void
  update: { state: string; version?: string; percent?: number } | null
  state: BrowserState
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'browser-action-list': { partition?: string; tab?: string; alignment?: string; class?: string; key?: string }
    }
  }
}

const gb = (mb: number) => (mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB')

export default function Toolbar({ tab, addressRef, settings, vpn, stats, panel, downloads, togglePanel, holdOverlay, openPalette, update, state }: Props) {
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const [sugs, setSugs] = useState<Suggestion[]>([])
  const [sel, setSel] = useState(-1)
  const [starred, setStarred] = useState(false)
  const [menu, setMenu] = useState(false)
  const [acctMenu, setAcctMenu] = useState(false)
  const dropOpen = focused && sugs.length > 0
  const layer = dropOpen || menu || acctMenu
  const held = useRef(false)

  useEffect(() => {
    if (!focused) setText(tab ? displayUrl(tab.url) : '')
  }, [tab?.url, tab?.id, focused])

  useEffect(() => {
    if (tab && !isInternal(tab.url)) call<boolean>('isBookmarked', tab.url).then(setStarred)
    else setStarred(false)
  }, [tab?.url])
  useEffect(() => on('bookmarked', (b: boolean) => setStarred(b)), [])

  // Dropdowns draw over the page → hide the page behind a screenshot while they are open.
  useEffect(() => {
    if (layer !== held.current) {
      held.current = layer
      holdOverlay(layer)
    }
  }, [layer])
  useEffect(() => () => { if (held.current) holdOverlay(false) }, [])

  const typed = async (v: string) => {
    setText(v)
    setSel(-1)
    if (!v.trim()) return setSugs([])
    const res = await call<Suggestion[]>('suggest', v)
    setSugs([{ url: v, title: v, kind: 'search' as const }, ...res].slice(0, 8))
  }

  const go = (s?: Suggestion) => {
    const pick = s ?? (sel >= 0 ? sugs[sel] : null)
    if (pick?.kind === 'tab' && pick.tabId) call('activate', pick.tabId)
    else call('navigate', pick ? pick.url : text)
    setSugs([])
    addressRef.current?.blur()
  }

  const web = !!tab && !isInternal(tab.url)
  const secure = web && tab!.url.startsWith('https://')
  const dlActive = downloads.filter((d) => d.state === 'progressing')
  const dlPct = dlActive.length ? dlActive.reduce((a, d) => a + (d.total ? d.received / d.total : 0), 0) / dlActive.length : 0
  const host = tab ? hostOf(tab.url) : ''
  const shieldOff = !settings.adblock || settings.allowlist.includes(host)
  const vpnText = vpn.status === 'on' ? (vpn.serverLabel?.split(',')[0] ?? 'On') : vpn.status === 'connecting' ? 'Connecting…' : vpn.status === 'error' ? 'Problem' : 'Off'
  const gaming = !!stats?.game && settings.limits.gameMode

  const fxOn = !!tab?.fx && (tab.fx.gain !== 1 || !!tab.fx.bass || !!tab.fx.mid || !!tab.fx.treble)
  return (
    <header className="toolbar drag">
      <div className="nav nodrag">
        <button className="icon-btn" disabled={!tab?.canGoBack} onClick={() => call('back')} title="Back (Alt+Left)"><Icon name="back" /></button>
        <button className="icon-btn" disabled={!tab?.canGoForward} onClick={() => call('forward')} title="Forward (Alt+Right)"><Icon name="forward" /></button>
        <button className="icon-btn" onClick={() => call('reload')} title={tab?.loading ? 'Stop loading' : 'Reload (F5)'}><Icon name={tab?.loading ? 'stop' : 'reload'} /></button>
      </div>

      <div className={'omnibox nodrag' + (focused ? ' focused' : '') + (tab?.loading ? ' loading' : '')}>
        {tab && (tab.identity === 'incognito' || tab.identity === 'guest') && (
          <span className={'omni-private ' + tab.identity}><Icon name={tab.identity === 'incognito' ? 'mask' : 'user'} size={13} />{tab.identity === 'incognito' ? 'Incognito' : 'Guest'}</span>
        )}
        <span className={'omni-ico' + (secure ? ' secure' : web ? ' insecure' : '')} title={secure ? 'Connection is secure' : web ? 'Connection is not secure' : ''}>
          <Icon name={!web ? 'search' : secure ? 'lock' : 'warn'} size={14} />
        </span>
        <input
          ref={addressRef}
          value={text}
          spellCheck={false}
          placeholder="Search the web or type an address"
          onChange={(e) => typed(e.target.value)}
          onFocus={(e) => { setFocused(true); e.target.select() }}
          onBlur={() => setTimeout(() => { setFocused(false); setSugs([]) }, 120)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') go()
            else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(sugs.length - 1, i + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(-1, i - 1)) }
            else if (e.key === 'Escape') { setSugs([]); setText(tab ? displayUrl(tab.url) : ''); call('focusPage') }
          }}
        />
        {tab && tab.zoom !== 1 && (
          <button className="chip" onClick={() => call('zoom', 0)} title="Click to reset zoom">{Math.round(tab.zoom * 100)}%</button>
        )}
        {web && (
          <button
            className={'pill shield' + (shieldOff ? ' off' : '') + (panel === 'shields' ? ' open' : '')}
            title={shieldOff ? 'Shields are down on this site — click to change' : `Shields blocked ${tab!.blocked} ads & trackers on this page`}
            onClick={() => togglePanel('shields')}
          >
            <Icon name="shield" size={14} />
            {shieldOff ? 'Off' : tab!.blocked}
          </button>
        )}
        {web && (
          <button className={'icon-btn star' + (starred ? ' on' : '')} title={starred ? 'Remove bookmark' : 'Bookmark this page (Ctrl+D)'} onClick={() => call('toggleBookmark')}>
            <Icon name={starred ? 'star-on' : 'star'} size={15} />
          </button>
        )}
        <div className="load-bar" />
        {dropOpen && (
          <ul className="suggestions">
            {sugs.map((s, i) => (
              <li key={s.kind + s.url + i} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); go(s) }}>
                <span className={'sug-kind ' + s.kind}><Icon name={s.kind === 'search' ? 'search' : s.kind === 'tab' ? 'popout' : s.kind === 'bookmark' ? 'star' : 'history'} size={14} /></span>
                <span className="sug-title">{s.title}</span>
                <span className="sug-url">{s.kind === 'search' ? 'Search' : s.kind === 'tab' ? 'Switch to this tab' : hostOf(s.url)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="tools nodrag">
        {tab?.wcId && !['incognito', 'guest'].includes(tab.identity) && (
          <browser-action-list
            key={tab.identity}
            class="ext-actions"
            partition={state.accounts.find((a) => a.id === tab.identity)?.partition}
            tab={String(tab.wcId)}
            alignment="bottom left"
          />
        )}
        {update && ['available', 'downloading', 'ready'].includes(update.state) && (
          <button
            className={'pill update ' + update.state}
            title={update.state === 'ready' ? 'Restart Abyss to finish updating' : 'A new version of Abyss is available'}
            onClick={() => (update.state === 'ready' ? call('updInstall') : update.state === 'available' ? call('updDownload') : togglePanel('settings'))}
          >
            <Icon name="download" size={15} />
            <b>{update.state === 'ready' ? 'Restart to update' : update.state === 'downloading' ? `Updating ${update.percent ?? 0}%` : `Update ${update.version}`}</b>
          </button>
        )}
        {state.split && tab && state.split.includes(tab.id) && (
          <span className="split-chip">
            <button className="chip" title="Swap sides" onClick={() => call('swapSplit')}><Icon name="columns" size={14} /> Side by side</button>
            <button className="chip" title="Exit side by side" onClick={() => call('unsplit')}><Icon name="x" size={12} /></button>
          </span>
        )}
        {tab && !isInternal(tab.url) && (tab.audible || fxOn || panel === 'sound') && (
          <button className={'tool' + (panel === 'sound' ? ' open' : '') + (fxOn ? ' fx-on' : '')} title="Sound: volume boost and EQ for this tab" onClick={() => togglePanel('sound')}>
            <Icon name="sound" />
          </button>
        )}
        <button className={'pill ai' + (panel === 'ai' ? ' open' : '')} title="AI — press Ctrl+Shift+A to ask about what's on this tab" onClick={() => togglePanel('ai')}>
          <Icon name="spark" size={15} />
          <span className="ai-label">AI</span>
        </button>
        <button className={'pill vpn ' + vpn.status + (panel === 'vpn' ? ' open' : '')} title="VPN — hide your IP address in this browser" onClick={() => togglePanel('vpn')}>
          <Icon name="vpn" size={15} />
          <span>VPN</span>
          <b>{vpnText}</b>
        </button>
        <button className={'pill perf' + (panel === 'control' ? ' open' : '') + (gaming ? ' game' : '')} title={gaming ? `Game mode: ${stats!.game} is running, so tabs are held back` : 'Performance — what the browser uses, and limits'} onClick={() => togglePanel('control')}>
          <Icon name={gaming ? 'game' : 'gauge'} size={15} />
          <span>CPU</span><b>{Math.round(stats?.totalCpu ?? 0)}%</b>
          <span>RAM</span><b>{gb(stats?.totalMemMB ?? 0)}</b>
        </button>
        {(downloads.length > 0 || panel === 'downloads') && (
          <button className={'tool dl' + (panel === 'downloads' ? ' open' : '')} title="Downloads (Ctrl+J)" onClick={() => togglePanel('downloads')}>
            <Icon name="download" />
            {dlActive.length > 0 && <svg className="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" pathLength="100" strokeDasharray={`${dlPct * 100} 100`} /></svg>}
          </button>
        )}
        <div className="menu-anchor">
          <button className={'tool acct-btn' + (acctMenu ? ' open' : '')} title={'Account: ' + (tab?.identity === 'incognito' ? 'Incognito' : tab?.identity === 'guest' ? 'Guest' : state.accounts.find((a) => a.id === tab?.identity)?.name ?? '')} onClick={() => setAcctMenu((m) => !m)}>
            {tab && <Avatar identity={tab.identity} state={state} size={22} />}
          </button>
          {acctMenu && <AccountMenu state={state} current={tab?.identity ?? ''} align="right" onClose={() => setAcctMenu(false)} onManage={() => togglePanel('settings')} />}
        </div>
        <div className="menu-anchor">
          <button className={'tool' + (menu ? ' open' : '')} title="Menu" onClick={() => setMenu((m) => !m)}>
            <Icon name="dots" />
          </button>
          {menu && <MainMenu tab={tab} settings={settings} onClose={() => setMenu(false)} openPanel={(p) => { setMenu(false); togglePanel(p) }} openPalette={() => { setMenu(false); openPalette() }} />}
        </div>
      </div>
      {settings.tabLayout === 'side' && <div className="caption-space" />}
    </header>
  )
}
