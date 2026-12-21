// The ⋮ menu: every feature by name, with its shortcut, so nothing has to be discovered by accident.
import { useEffect } from 'react'
import { call, isInternal, type Settings, type TabInfo } from '../api'
import { allThemes, openThemeStudio } from '../themes'
import { sfx } from '../sounds'
import type { PanelId } from '../App'
import { Icon } from './Icon'
import { readActiveTab } from '../readAloud'

interface Props {
  tab: TabInfo | null
  settings: Settings
  onClose: () => void
  openPanel: (p: PanelId) => void
  openPalette: () => void
}

export default function MainMenu({ tab, settings, onClose, openPanel, openPalette }: Props) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  const run = (fn: () => void) => () => { sfx.click(); onClose(); fn() }
  const Item = ({ icon, label, hint, onClick, disabled }: { icon: string; label: string; hint?: string; onClick: () => void; disabled?: boolean }) => (
    <button className="mm-item" disabled={disabled} onClick={run(onClick)}>
      <Icon name={icon} />
      <span>{label}</span>
      {hint && <kbd>{hint}</kbd>}
    </button>
  )
  const zoom = Math.round((tab?.zoom ?? 1) * 100)
  const web = !!tab && !isInternal(tab.url)

  return (
    <>
      <div className="mm-backdrop" onMouseDown={onClose} />
      <div className="main-menu">
        <Item icon="plus" label="New tab" hint="Ctrl+T" onClick={() => call('newTab')} />
        <Item icon="mask" label="New Incognito tab" hint="Ctrl+Shift+N" onClick={() => call('newTab', undefined, 'incognito')} />
        <Item icon="user" label="New Guest tab" onClick={() => call('newTab', undefined, 'guest')} />
        <Item icon="folder" label="New Space (tab group)" onClick={() => call('spacesMenu')} />
        <Item icon="history" label="Reopen closed tab" hint="Ctrl+Shift+T" onClick={() => call('reopenClosed')} />
        <div className="mm-sep" />
        <Item icon="gear" label="Settings & updates" onClick={() => openPanel('settings')} />
        <Item icon="history" label="History" hint="Ctrl+H" onClick={() => openPanel('history')} />
        <Item icon="download" label="Downloads" hint="Ctrl+J" onClick={() => openPanel('downloads')} />
        <Item icon="key" label="Passwords" onClick={() => openPanel('passwords')} />
        <Item icon="archive" label="Archived tabs" onClick={() => openPanel('archive')} />
        <Item icon="game" label="Game Hub" onClick={() => call('openGameHub')} />
        <Item icon="zap" label="Extensions (beta)" onClick={() => call('openWebStore')} />
        <Item icon="columns" label="Side by side with last tab" onClick={() => call('splitRecent')} disabled={!tab || isInternal(tab.url)} />
        <Item icon="sound" label="Sound: boost and EQ" onClick={() => openPanel('sound')} disabled={!tab || isInternal(tab.url)} />
        <Item icon="game" label="Play video over games" onClick={() => call('videoOverGames')} disabled={!tab || isInternal(tab.url)} />
        <Item icon="star" label="Bookmark this page" hint="Ctrl+D" disabled={!web} onClick={() => call('toggleBookmark')} />
        <div className="mm-sep" />
        <Item icon="spark" label="Ask AI about this tab" hint="Ctrl+Shift+A" onClick={() => call('aiCapture')} />
        <Item icon="camera" label="Screenshot" hint="Ctrl+Shift+S" disabled={!web} onClick={() => call('screenshot', 'visible')} />
        <Item icon="camera" label="Screenshot of the whole page" disabled={!web} onClick={() => call('screenshot', 'full')} />
        <Item icon="globe" label="Translate page" disabled={!web} onClick={() => call('translatePage')} />
        <Item icon="doc" label="Clipboard history" hint="Ctrl+Shift+V" onClick={() => call('clipboardMenu')} />
        <Item icon="shield" label="Shields (ad blocker)" onClick={() => openPanel('shields')} />
        <Item icon="vpn" label="VPN" onClick={() => openPanel('vpn')} />
        <Item icon="gauge" label="Performance" hint="Ctrl+Shift+G" onClick={() => openPanel('control')} />
        <Item icon="popout" label="Pop out video" disabled={!web} onClick={() => call('popOut')} />
        <Item icon="sound" label="Read page aloud" disabled={!web} onClick={() => { readActiveTab().catch(() => {}) }} />
        <div className="mm-sep" />
        <div className="mm-row">
          <Icon name="search" />
          <span>Zoom</span>
          <div className="mm-zoom">
            <button onClick={() => call('zoom', -1)} disabled={!web} title="Zoom out (Ctrl+-)">−</button>
            <b className="mono">{zoom}%</b>
            <button onClick={() => call('zoom', 1)} disabled={!web} title="Zoom in (Ctrl+=)">+</button>
          </div>
        </div>
        <Item icon="search" label="Find in page" hint="Ctrl+F" disabled={!web} onClick={() => window.dispatchEvent(new CustomEvent('abyss-find'))} />
        <div className="mm-row">
          <Icon name="palette" />
          <span>Theme</span>
          <div className="mm-themes">
            {allThemes().map((t) => (
              <button key={t.id} title={t.name + ' — ' + t.tagline} className={settings.theme === t.id ? 'on' : ''} style={{ background: t.vars['--grad'] }}
                onClick={() => { sfx.click(); call('setSettings', { theme: t.id }) }} />
            ))}
            <button className="mm-theme-new" title="Make your own theme" onClick={() => { sfx.click(); openThemeStudio() }}><Icon name="plus" size={12} /></button>
          </div>
        </div>
        <div className="mm-sep" />
        <Item icon="zap" label="Command bar" hint="Ctrl+K" onClick={openPalette} />
      </div>
    </>
  )
}
