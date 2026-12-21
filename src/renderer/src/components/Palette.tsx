// Ctrl+K command bar: tabs, history and every browser action in one fuzzy list.
import { useEffect, useMemo, useRef, useState } from 'react'
import { call, hostOf, type BrowserState, type Settings, type Suggestion } from '../api'
import { allThemes, openThemeStudio } from '../themes'
import { sfx } from '../sounds'
import type { PanelId } from '../App'
import { Icon } from './Icon'
import { readActiveTab } from '../readAloud'
import { SIDE_APPS } from '../../../shared/apps'

interface Item { id: string; label: string; hint?: string; icon: string; run: () => void }

export default function Palette({ state, settings, onClose, openPanel }: { state: BrowserState; settings: Settings; onClose: () => void; openPanel: (p: PanelId) => void }) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [hist, setHist] = useState<Suggestion[]>([])
  const [pages, setPages] = useState<{ url: string; title: string; snippet: string }[]>([])
  const [arch, setArch] = useState<{ id: number; url: string; title: string }[]>([])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus(); sfx.sonar() }, [])
  useEffect(() => {
    if (q.trim().length > 1) {
      call<Suggestion[]>('suggest', q).then((r) => setHist(r.filter((s) => s.kind !== 'tab')))
      call<typeof pages>('searchPages', q).then(setPages)
      call<typeof arch>('archiveList', q).then((a) => setArch(a.slice(0, 4)))
    } else { setHist([]); setPages([]); setArch([]) }
  }, [q])

  const L = settings.limits
  const actions: Item[] = useMemo(() => [
    { id: 'nt', label: 'New tab', hint: 'Ctrl+T', icon: 'plus', run: () => call('newTab') },
    { id: 'reopen', label: 'Reopen closed tab', hint: 'Ctrl+Shift+T', icon: 'history', run: () => call('reopenClosed') },
    { id: 'ai', label: 'Ask AI about this tab (screenshot)', hint: 'Ctrl+Shift+A', icon: 'spark', run: () => call('aiCapture') },
    { id: 'control', label: 'Open Abyss Control', hint: 'Ctrl+Shift+G', icon: 'gauge', run: () => openPanel('control') },
    { id: 'ram', label: (L.ramOn ? 'Turn off' : 'Turn on') + ' RAM limiter', icon: 'ram', run: () => call('setSettings', { limits: { ramOn: !L.ramOn } }) },
    { id: 'cpu', label: (L.cpuOn ? 'Turn off' : 'Turn on') + ' CPU limiter', icon: 'cpu', run: () => call('setSettings', { limits: { cpuOn: !L.cpuOn } }) },
    { id: 'net', label: (L.netOn ? 'Turn off' : 'Turn on') + ' network limiter', icon: 'net', run: () => call('setSettings', { limits: { netOn: !L.netOn } }) },
    { id: 'game', label: (L.gameMode ? 'Turn off' : 'Turn on') + ' automatic Game mode', icon: 'game', run: () => call('setSettings', { limits: { gameMode: !L.gameMode } }) },
    { id: 'vpn', label: 'VPN', icon: 'vpn', run: () => openPanel('vpn') },
    { id: 'shields', label: 'Shields for this site', icon: 'shield', run: () => openPanel('shields') },
    { id: 'shieldsite', label: 'Toggle Shields on this site', icon: 'shield', run: () => call('toggleSiteShield') },
    { id: 'adblock', label: (settings.adblock ? 'Turn off' : 'Turn on') + ' ad blocker everywhere', icon: 'shield', run: () => call('setSettings', { adblock: !settings.adblock }) },
    { id: 'pop', label: 'Pop out video', icon: 'popout', run: () => call('popOut') },
    { id: 'hub', label: 'Game Hub: your games, free games, deals, wishlist', icon: 'game', run: () => call('openGameHub') },
    { id: 'mini', label: 'Play video over games (always on top, click-through)', icon: 'game', run: () => call('videoOverGames') },
    { id: 'split', label: 'Show side by side with the last tab', icon: 'columns', run: () => call('splitRecent') },
    { id: 'unsplit', label: 'Exit side by side', icon: 'columns', run: () => call('unsplit') },
    { id: 'sound', label: 'Sound: volume boost and EQ for this tab', icon: 'sound', run: () => openPanel('sound') },
    ...SIDE_APPS.map((a) => ({ id: 'app-' + a.id, label: 'Side app: ' + a.name, icon: 'popout', run: () => call('dockToggle', a.id) })),
    { id: 'rail', label: (settings.appRail ? 'Hide' : 'Show') + ' the side apps rail', icon: 'collapse', run: () => call('setSettings', { appRail: !settings.appRail }) },
    { id: 'read', label: 'Read page aloud', icon: 'sound', run: () => { readActiveTab().catch(() => {}) } },
    { id: 'aisum', label: 'AI: summarize page or video, compare tabs', icon: 'spark', run: () => openPanel('ai') },
    { id: 'dl', label: 'Downloads', hint: 'Ctrl+J', icon: 'download', run: () => openPanel('downloads') },
    { id: 'hist', label: 'History', hint: 'Ctrl+H', icon: 'history', run: () => openPanel('history') },
    { id: 'settings', label: 'Settings', icon: 'gear', run: () => openPanel('settings') },
    { id: 'passwords', label: 'Passwords', icon: 'key', run: () => openPanel('passwords') },
    { id: 'archive', label: 'Archived tabs', icon: 'archive', run: () => openPanel('archive') },
    { id: 'incog', label: 'New Incognito tab', hint: 'Ctrl+Shift+N', icon: 'mask', run: () => call('newTab', undefined, 'incognito') },
    { id: 'layout', label: settings.tabLayout === 'top' ? 'Move tabs to the side' : 'Move tabs to the top', icon: 'collapse', run: () => call('setSettings', { tabLayout: settings.tabLayout === 'top' ? 'side' : 'top' }) },
    { id: 'side', label: 'Toggle sidebar', hint: 'Ctrl+Shift+B', icon: 'collapse', run: () => call('setSettings', { sidebarCollapsed: !settings.sidebarCollapsed }) },
    { id: 'sounds', label: (settings.sounds ? 'Mute' : 'Unmute') + ' interface sounds', icon: 'sound', run: () => call('setSettings', { sounds: !settings.sounds }) },
    { id: 'bm', label: 'Bookmark this page', hint: 'Ctrl+D', icon: 'star', run: () => call('toggleBookmark') },
    { id: 'theme-new', label: 'Create a theme (Theme Studio)', hint: 'colours, font, AI', icon: 'palette', run: () => openThemeStudio() },
    ...allThemes().map((t) => ({ id: 'theme-' + t.id, label: 'Theme: ' + t.name, hint: t.tagline, icon: 'palette', run: () => call('setSettings', { theme: t.id }) })),
    ...state.spaces.map((s) => ({ id: 'space-' + s.id, label: 'Go to Space: ' + s.name, icon: 'folder', run: () => call('switchSpace', s.id) }))
  ], [settings, state.spaces])

  const items: Item[] = useMemo(() => {
    const ql = q.toLowerCase().trim()
    const score = (s: string) => {
      if (!ql) return 1
      const l = s.toLowerCase()
      if (l.includes(ql)) return 3 - l.indexOf(ql) / 100
      let i = 0
      for (const ch of l) if (ch === ql[i]) i++
      return i === ql.length ? 1 : 0
    }
    const tabs: Item[] = state.tabs.map((t) => ({
      id: 'tab-' + t.id, label: t.title || hostOf(t.url), hint: 'Tab · ' + (state.spaces.find((s) => s.id === t.spaceId)?.name ?? ''), icon: 'popout',
      run: () => call('activate', t.id)
    }))
    const ranked = [...tabs, ...actions]
      .map((it) => ({ it, s: Math.max(score(it.label), score(it.hint ?? '') * 0.5) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.it)
    const h: Item[] = hist.map((s) => ({ id: 'h-' + s.url, label: s.title, hint: hostOf(s.url), icon: s.kind === 'bookmark' ? 'star' : 'history', run: () => call('navigate', s.url) }))
    const search: Item[] = ql ? [{ id: 'search', label: `Search or go to “${q}”`, icon: 'search', run: () => call('navigate', q) }] : []
    const seenUrl = new Set(h.map((x) => x.id.slice(2)))
    const text: Item[] = pages.filter((p) => !seenUrl.has(p.url)).slice(0, 6).map((p) => ({
      id: 'p-' + p.url, label: p.title || hostOf(p.url), hint: p.snippet.replace(/\[\[|\]\]/g, '').replace(/\s+/g, ' ').slice(0, 90), icon: 'search', run: () => call('navigate', p.url)
    }))
    const archived: Item[] = arch.map((a) => ({ id: 'a-' + a.id, label: a.title || hostOf(a.url), hint: 'Archived tab', icon: 'archive', run: () => call('archiveRestore', a.id) }))
    return [...search, ...ranked.slice(0, ql ? 8 : 12), ...h.slice(0, 5), ...text, ...archived]
  }, [q, actions, hist, pages, arch, state.tabs])

  useEffect(() => setSel(0), [q])

  const run = (it?: Item) => {
    if (!it) return
    sfx.click()
    onClose()
    it.run()
  }

  return (
    <div className="palette-wrap" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Icon name="zap" size={18} />
          <input
            ref={input}
            value={q}
            placeholder="Type a command, tab, or site…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(items.length - 1, i + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)) }
              else if (e.key === 'Enter') run(items[sel])
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul>
          {items.map((it, i) => (
            <li key={it.id} className={i === sel ? 'sel' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(it)}>
              <Icon name={it.icon} />
              <span className="p-label">{it.label}</span>
              {it.hint && <span className="p-hint">{it.hint}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
