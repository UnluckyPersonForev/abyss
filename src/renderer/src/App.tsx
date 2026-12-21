import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { call, on, isInternal, type DockState, type PeekInfo, type BrowserState, type DownloadInfo, type PermissionAsk, type Settings, type Stats, type TabInfo, type VpnState } from './api'
import { applyTheme, fromSpec, setCustomThemes, themeById, type Theme, type ThemeSpec } from './themes'
import ThemeStudio from './components/ThemeStudio'
import ScreenshotEditor, { type Shot } from './components/ScreenshotEditor'
import { setSounds, sfx } from './sounds'
import Sidebar from './components/Sidebar'
import Toolbar from './components/Toolbar'
import TabStrip from './components/TabStrip'
import NewTab from './components/NewTab'
import Palette from './components/Palette'
import FindBar from './components/FindBar'
import PermissionBar from './components/PermissionBar'
import PasswordBar, { type PwOffer } from './components/PasswordBar'
import ReadAloudBar from './components/ReadAloudBar'
import { readActiveTab } from './readAloud'
import PasswordsPanel from './panels/PasswordsPanel'
import ArchivePanel from './panels/ArchivePanel'
import ControlPanel from './panels/ControlPanel'
import ShieldsPanel from './panels/ShieldsPanel'
import VpnPanel from './panels/VpnPanel'
import DownloadsPanel from './panels/DownloadsPanel'
import HistoryPanel from './panels/HistoryPanel'
import SettingsPanel from './panels/SettingsPanel'
import AiPanel, { type AiAttach, type AiMsg } from './panels/AiPanel'
import type { UpdateState } from './panels/SettingsPanel'
import SoundPanel from './panels/SoundPanel'
import AppRail, { DockSlot } from './components/AppRail'
import PeekFrame from './components/PeekFrame'
import GameHub from './components/GameHub'
import { Icon } from './components/Icon'

export type PanelId = 'control' | 'shields' | 'vpn' | 'downloads' | 'history' | 'settings' | 'ai' | 'passwords' | 'archive' | 'sound' | null

export default function App() {
  const [state, setState] = useState<BrowserState>({ tabs: [], activeId: null, spaces: [], activeSpace: 'main', accounts: [], privateVpn: false, fullscreen: false, split: null })
  const [settings, setSettings] = useState<Settings | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [vpn, setVpn] = useState<VpnState>({ provider: 'none', linked: false, status: 'off' })
  const [downloads, setDownloads] = useState<DownloadInfo[]>([])
  const [perms, setPerms] = useState<PermissionAsk[]>([])
  const [panel, setPanel] = useState<PanelId>(null)
  const [palette, setPalette] = useState(false)
  const [find, setFind] = useState(false)
  const [shot, setShot] = useState<string | string[] | null>(null)
  const [dock, setDock] = useState<DockState>({ open: null, wide: false, running: [], audible: [] })
  const [peek, setPeek] = useState<PeekInfo | null>(null)
  const [contentW, setContentW] = useState(800)
  const [overlayReq, setOverlayReq] = useState(0) // number of UI layers that need the page hidden
  const [renameSpace, setRenameSpace] = useState<string | null>(null)
  const [aiMsgs, setAiMsgs] = useState<AiMsg[]>([])
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [pwOffer, setPwOffer] = useState<PwOffer | null>(null)
  const [aiAttach, setAiAttach] = useState<AiAttach | null>(null)
  // Agent permission question: kept here because the panel may only open as it arrives
  const [aiConfirm, setAiConfirm] = useState<{ id: number; question: string } | null>(null)
  const answerAiConfirm = (ok: boolean) => { if (aiConfirm) call('aiConfirm', aiConfirm.id, ok); setAiConfirm(null) }
  const contentRef = useRef<HTMLDivElement>(null)
  const addressRef = useRef<HTMLInputElement>(null)

  // ---- subscriptions ----
  useEffect(() => {
    const offs = [
      on('state', (s: BrowserState) => setState(s)),
      on('tab', (t: TabInfo) => setState((s) => ({ ...s, tabs: s.tabs.map((x) => (x.id === t.id ? t : x)) }))),
      on('settings', (s: Settings) => setSettings(s)),
      on('stats', setStats),
      on('vpn', setVpn),
      on('update', setUpdate),
      on('pw-offer', (o: PwOffer) => setPwOffer(o)),
      on('downloads', setDownloads),
      on('dock', setDock),
      on('peek', (p: PeekInfo | null) => setPeek((prev) => (p ? { ...p, shot: p.shot ?? prev?.shot } : null))),
      on('permission', (p: PermissionAsk) => setPerms((l) => [...l, p])),
      on('ai-attach', (a: AiAttach) => { sfx.sonar(); setAiAttach(a); setPanel('ai') }),
      on('ai-open-panel', () => setPanel('ai')),
      on('shot-edit', (s: Shot) => setShotEd(s)),
      on('ai-theme', (spec: ThemeSpec) => call('themeSave', fromSpec(spec), true)), // the AI's create_theme
      on('ai-confirm', (c: { id: number; question: string }) => { setAiConfirm(c); setPanel('ai') }),
      on('ai-busy', (b: boolean) => { if (!b) setAiConfirm(null) }),
      on('command', (cmd: string) => {
        if (cmd === 'focus-address') { addressRef.current?.focus(); addressRef.current?.select() }
        else if (cmd === 'palette') setPalette((p) => !p)
        else if (cmd === 'find') setFind(true)
        else if (cmd === 'downloads') setPanel((p) => (p === 'downloads' ? null : 'downloads'))
        else if (cmd === 'history') setPanel((p) => (p === 'history' ? null : 'history'))
        else if (cmd === 'passwords') setPanel('passwords')
        else if (cmd === 'read-aloud') readActiveTab().catch(() => {})
        else if (cmd === 'archive') setPanel('archive')
        else if (cmd === 'sound') setPanel('sound')
        else if (cmd === 'control') setPanel((p) => (p === 'control' ? null : 'control'))
        else if (cmd === 'toggle-sidebar') call('setSettings', { sidebarCollapsed: !settingsRef.current?.sidebarCollapsed })
        else if (cmd === 'downloads-started') sfx.on()
        else if (cmd.startsWith('rename-space:')) setRenameSpace(cmd.slice(13))
      })
    ]
    call('init')
    const f = () => setFind(true)
    const openP = (e: Event) => setPanel((e as CustomEvent).detail)
    window.addEventListener('abyss-panel', openP)
    offs.push(() => window.removeEventListener('abyss-panel', openP))
    window.addEventListener('abyss-find', f)
    offs.push(() => window.removeEventListener('abyss-find', f))
    return () => offs.forEach((o) => o())
  }, [])

  const settingsRef = useRef(settings)
  settingsRef.current = settings
  setCustomThemes(settings?.customThemes as Theme[] | undefined) // before anything below reads the theme list

  // ---- the page view follows the content box ----
  useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return
    const push = () => {
      const r = el.getBoundingClientRect()
      call('setContentBounds', { x: r.left, y: r.top, width: r.width, height: r.height })
      setContentW(r.width)
    }
    const ro = new ResizeObserver(push)
    ro.observe(el)
    window.addEventListener('resize', push)
    push()
    return () => { ro.disconnect(); window.removeEventListener('resize', push) }
  }, [!!settings])

  // ---- overlays hide the page and show a screenshot instead ----
  const needOverlay = palette || overlayReq > 0
  useEffect(() => {
    let live = true
    call<string | string[] | null>('setOverlay', needOverlay).then((s) => { if (live && needOverlay) setShot(s) })
    if (!needOverlay) setShot(null)
    return () => { live = false }
  }, [needOverlay])
  const holdOverlay = useCallback((on: boolean) => setOverlayReq((n) => Math.max(0, n + (on ? 1 : -1))), [])
  const [studio, setStudio] = useState<{ id?: string; spec?: ThemeSpec } | null>(null)
  const [shotEd, setShotEd] = useState<Shot | null>(null) // screenshot being marked up
  useEffect(() => { if (!shotEd) return; holdOverlay(true); return () => holdOverlay(false) }, [!!shotEd])
  useEffect(() => {
    const f = (e: Event) => setStudio((e as CustomEvent).detail ?? {})
    window.addEventListener('abyss-theme-studio', f)
    return () => window.removeEventListener('abyss-theme-studio', f)
  }, [])
  useEffect(() => { if (!studio) return; holdOverlay(true); return () => holdOverlay(false) }, [!!studio])
  useEffect(() => {
    if (!settings || studio) return // the studio previews its own theme
    applyTheme(themeById(settings.theme))
    setSounds(settings.sounds)
  }, [settings?.theme, settings?.sounds, settings?.customThemes, !!studio])

  const active = state.tabs.find((t) => t.id === state.activeId) ?? null
  const isGoogleFile = (u: string) => /^https:\/\/docs\.google\.com\/(document|presentation|spreadsheets)\//.test(u)
  const gTabs = state.tabs.filter((t) => isGoogleFile(t.url) && t.spaceId === state.activeSpace)
  const isCanvas = (u: string) => /^https:\/\/[^/]+\.instructure\.com\//i.test(u)
  const canvasTabs = state.tabs.filter((t) => isCanvas(t.url) && t.spaceId === state.activeSpace)
  const splitPair = state.split && active && state.split.includes(active.id) && !state.fullscreen ? state.split : null
  const togglePanel = (p: PanelId) => { sfx.click(); setPanel((cur) => (cur === p ? null : p)) }

  if (!settings) return <div className="boot" />

  return (
    <div className={'app ' + settings.tabLayout + (active && (active.identity === 'incognito' || active.identity === 'guest') ? ' private ' + active.identity : '') + (settings.sidebarCollapsed ? ' collapsed' : '') + (state.fullscreen ? ' fs' : '')}>
      {settings.tabLayout === 'top' && <TabStrip state={state} renameSpace={renameSpace} onRenamed={() => setRenameSpace(null)} holdOverlay={holdOverlay} onManage={() => setPanel('settings')} />}
      {settings.tabLayout === 'side' && <Sidebar
        state={state}
        collapsed={settings.sidebarCollapsed}
        stats={stats}
        vpn={vpn}
        renameSpace={renameSpace}
        onRenamed={() => setRenameSpace(null)}
        openPanel={togglePanel}
      />}
      <main className="main">
        <Toolbar
          tab={active}
          addressRef={addressRef}
          settings={settings}
          vpn={vpn}
          stats={stats}
          panel={panel}
          downloads={downloads}
          togglePanel={togglePanel}
          holdOverlay={holdOverlay}
          openPalette={() => setPalette(true)}
          state={state}
          update={update}
        />
        {shotEd && <ScreenshotEditor shot={shotEd} onClose={() => setShotEd(null)} onAi={(image, page) => { setAiAttach({ image, page }); setPanel('ai') }} />}
        {studio && settings && <ThemeStudio start={studio} current={settings.theme} onClose={() => setStudio(null)} />}
        {update?.state === 'installing' && (
          <div className="update-screen" role="alertdialog" aria-live="assertive">
            <div className="update-card">
              <div className="update-spin" />
              <h2>Updating Abyss{update.version ? ' to ' + update.version : ''}</h2>
              <p>Abyss will close for a moment and reopen by itself.</p>
              <p className="muted">Your tabs will be right where you left them.</p>
            </div>
          </div>
        )}
        {find && <FindBar onClose={() => { setFind(false); call('stopFind') }} />}
        <ReadAloudBar />
        {pwOffer && <PasswordBar offer={pwOffer} onDone={() => setPwOffer(null)} />}
        {perms.length > 0 && (
          <PermissionBar ask={perms[0]} onDone={(ok) => { call('resolvePermission', perms[0].id, ok); setPerms((l) => l.slice(1)) }} />
        )}
        <div className="workspace">
          <div className="content" ref={contentRef}>
            {active && isInternal(active.url) && (active.url.startsWith('abyss://games') ? <GameHub />
              : active.url.startsWith('abyss://ai') ? <div className="ai-page"><AiPanel full msgs={aiMsgs} setMsgs={setAiMsgs} attach={aiAttach} setAttach={setAiAttach} gTabs={gTabs} confirm={aiConfirm} onConfirm={answerAiConfirm} canvasTab={canvasTabs[0]} /></div>
              : <NewTab settings={settings} stats={stats} />)}
            {active?.sleeping && (
              <div className="sleeping">
                <div className="zz">z<span>z</span><span>z</span></div>
                <p>This tab is asleep to save memory.</p>
                <button className="btn primary" onClick={() => call('reload')}>Wake up</button>
              </div>
            )}
            {splitPair && !peek && (
              <div className="split-frames">
                {splitPair.map((id) => <div key={id} className={'split-frame' + (id === active?.id ? ' on' : '')} />)}
              </div>
            )}
            {active?.popped && (
              <div className="sleeping">
                <Icon name="game" size={30} />
                <p>This video is playing over your games.</p>
                <button className="btn primary" onClick={() => call('miniBack')}>Bring it back</button>
              </div>
            )}
            {shot && (Array.isArray(shot)
              ? <div className="shots2">{shot.map((s, i) => <img key={i} className="shot" src={s} alt="" />)}</div>
              : <img className="shot" src={shot} alt="" />)}
            {peek && <PeekFrame peek={peek} width={contentW} />}
          </div>
          {panel && (
            <aside className="panel">
              {panel === 'control' && settings && <ControlPanel stats={stats} settings={settings} />}
              {panel === 'shields' && <ShieldsPanel tab={active} settings={settings} />}
              {panel === 'vpn' && <VpnPanel vpn={vpn} state={state} />}
              {panel === 'downloads' && <DownloadsPanel downloads={downloads} />}
              {panel === 'history' && <HistoryPanel />}
              {panel === 'settings' && <SettingsPanel settings={settings} update={update} state={state} />}
              {panel === 'passwords' && <PasswordsPanel settings={settings} />}
              {panel === 'archive' && <ArchivePanel settings={settings} />}
              {panel === 'sound' && <SoundPanel tab={active} />}
              {panel === 'ai' && <AiPanel msgs={aiMsgs} setMsgs={setAiMsgs} attach={aiAttach} setAttach={setAiAttach} onExpand={() => { setPanel(null); call('openAiPage') }} confirm={aiConfirm} onConfirm={answerAiConfirm}
                canvasTab={active && isCanvas(active.url) ? active : undefined} gTabs={gTabs.filter((t) => t.id === active?.id)}
                pageTab={active && !isInternal(active.url) && /^https?:/.test(active.url) ? { id: active.id, url: active.url, title: active.title } : undefined} />}
              <button className="panel-close" title="Close panel" onClick={() => setPanel(null)}>✕</button>
            </aside>
          )}
          <DockSlot dock={dock} />
          {settings.appRail && !state.fullscreen && <AppRail dock={dock} />}
        </div>
      </main>
      {palette && (
        <Palette
          state={state}
          onClose={() => setPalette(false)}
          openPanel={(p) => { setPalette(false); setPanel(p) }}
          settings={settings}
        />
      )}
    </div>
  )
}
