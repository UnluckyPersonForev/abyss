import { app, protocol } from 'electron'
import { existsSync } from 'fs'
import { pathToFileURL } from 'url'
import { Browser } from './browser'
import { openDb } from './store'
import { initAdblock } from './adblock'
import { initVpn } from './vpn'
import { initControl, applyNet } from './control'
import { initUpdater } from './updater'
import { applyChromeIdentity } from './identity'

app.setName('Abyss')
if (process.env.ABYSS_PROFILE) app.setPath('userData', process.env.ABYSS_PROFILE)
app.setAppUserModelId('com.abyss.browser')
// Chromium flags: smoother scrolling + GPU raster; no "Electron" token anywhere visible to sites.
app.commandLine.appendSwitch('enable-smooth-scrolling')
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|abyss-browser|Abyss)\/\S+/g, '')

protocol.registerSchemesAsPrivileged([{ scheme: 'abyss', privileges: { standard: true, secure: true } }])

let browser: Browser | null = null

// What Windows hands us when Abyss is the default browser: a URL or a local file path.
function urlFromArgs(argv: string[]): string | undefined {
  for (const a of argv.slice(1)) {
    if (/^https?:\/\//i.test(a)) return a
    if (/\.(html?|xhtml|svg|pdf)$/i.test(a) && existsSync(a)) return pathToFileURL(a).href
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => {
    if (!browser) return
    const url = urlFromArgs(argv)
    if (url) browser.newTab(url)
    if (browser.win.isMinimized()) browser.win.restore()
    browser.win.focus()
  })

  // Every page (tabs, sign-in popups) presents one consistent Chrome identity — Google sign-in needs it.
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() !== 'remote') applyChromeIdentity(wc)
  })

  app.whenReady().then(() => {
    openDb()
    browser = new Browser()
    const b = browser
    initControl(
      {
        tabs: () => b.tabs,
        activeTab: () => b.active,
        sessions: () => [...b.sessions.values()],
        uiPid: () => b.ui.webContents.getOSProcessId(),
        sleepTab: (t, mem) => b.sleepTab(t, mem)
      },
      b.settings.limits,
      (s) => b.send('stats', s)
    )
    for (const s of b.sessions.values()) applyNet(s)
    initVpn((s) => b.send('vpn', s))
    initUpdater((s) => b.send('update', s))
    initAdblock(b.settings.allowlist, (wcId, n) => {
      const t = b.tabs.find((x) => x.wc?.id === wcId)
      if (t) { t.blocked = n; b.pushTab(t) }
    }).then(() => {
      if (!b.settings.adblock) import('./adblock').then((m) => m.setEnabled(false))
    })
    const url = urlFromArgs(process.argv)
    if (url) b.newTab(url)
  })

  app.on('window-all-closed', () => app.quit())
}
