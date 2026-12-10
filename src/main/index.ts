import { app, protocol } from 'electron'
import { Browser } from './browser'
import { openDb } from './store'
import { initAdblock } from './adblock'
import { initVpn } from './vpn'
import { initControl, applyNet } from './control'
import { initUpdater } from './updater'

app.setName('Abyss')
if (process.env.ABYSS_PROFILE) app.setPath('userData', process.env.ABYSS_PROFILE)
app.setAppUserModelId('com.abyss.browser')
// Chromium flags: smoother scrolling + GPU raster; no "Electron" token anywhere visible to sites.
app.commandLine.appendSwitch('enable-smooth-scrolling')
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|abyss-browser|Abyss)\/\S+/g, '')

protocol.registerSchemesAsPrivileged([{ scheme: 'abyss', privileges: { standard: true, secure: true } }])

let browser: Browser | null = null

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => {
    if (!browser) return
    const url = argv.find((a) => /^https?:\/\//i.test(a))
    if (url) browser.newTab(url)
    if (browser.win.isMinimized()) browser.win.restore()
    browser.win.focus()
  })

  app.whenReady().then(() => {
    openDb()
    browser = new Browser()
    const b = browser
    initControl(
      {
        tabs: () => b.tabs,
        activeTab: () => b.active,
        sessions: () => [...b.sessionsBySpace.values()],
        uiPid: () => b.ui.webContents.getOSProcessId(),
        sleepTab: (t, mem) => b.sleepTab(t, mem)
      },
      b.settings.limits,
      (s) => b.send('stats', s)
    )
    for (const s of b.sessionsBySpace.values()) applyNet(s)
    initVpn((s) => b.send('vpn', s))
    initUpdater((s) => b.send('update', s))
    initAdblock(b.settings.allowlist, (wcId, n) => {
      const t = b.tabs.find((x) => x.wc?.id === wcId)
      if (t) { t.blocked = n; b.pushTab(t) }
    }).then(() => {
      if (!b.settings.adblock) import('./adblock').then((m) => m.setEnabled(false))
    })
    const url = process.argv.slice(1).find((a) => /^https?:\/\//i.test(a))
    if (url) b.newTab(url)
  })

  app.on('window-all-closed', () => app.quit())
}
