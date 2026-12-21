// Contract between the main process and the browser UI.

export interface TabInfo {
  id: number
  spaceId: string
  identity: string // account id, or 'incognito' / 'guest'
  wcId?: number // live page id (extensions toolbar)
  url: string
  title: string
  favicon?: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  audible: boolean
  muted: boolean
  sleeping: boolean
  pinned: boolean
  blocked: number // ads/trackers blocked on the current page
  zoom: number
  fx: AudioFx // volume boost + EQ
  popped?: boolean // playing in the video-over-games mini player
}

export interface AudioFx { gain: number; bass: number; mid: number; treble: number } // gain 0–6, bands in dB

export interface DockState { open: string | null; wide: boolean; running: string[]; audible: string[] }

export interface PeekInfo { url: string; title: string; loading: boolean; shot?: string }

export interface Space {
  id: string
  name: string
  color: string
  account?: string // default account for new tabs in this Space
  vpn?: boolean // legacy (VPN moved to accounts)
}

// An account = its own logins, cookies and site data (like a Chrome profile, tabs can mix).
export interface Account {
  id: string
  name: string
  color: string
  vpn: boolean // route this account through the VPN
  partition: string
  google?: { email: string; name: string; photo?: string } // who is signed in to Google here
}

export const PRIVATE_IDS = ['incognito', 'guest'] as const
export const isPrivate = (identity: string) => identity === 'incognito' || identity === 'guest'

export interface ProcStat {
  tabId: number | null
  title: string
  kind: string // tab | browser | gpu | utility | ...
  cpu: number // %
  memMB: number
}

export interface ControlStats {
  totalMemMB: number
  totalCpu: number
  procs: ProcStat[]
  downKBs: number
  sleptTabs: number
  savedMB: number
}

export interface Limits {
  ramOn: boolean
  ramMB: number
  cpuOn: boolean
  cpuPct: number // background tabs get lowered priority when browser CPU exceeds this
  netOn: boolean
  netKBs: number
  sleepAfterMin: number // 0 = never
  gameMode: boolean // auto-limit while a game runs
}

export interface VpnServer {
  id: string
  country: string
  countryCode: string
  city: string
  name: string
}

export interface VpnState {
  provider: 'none' | 'mullvad' | 'wireguard'
  linked: boolean // account key / config present
  account?: string // masked
  status: 'off' | 'connecting' | 'on' | 'error'
  serverId?: string
  serverLabel?: string
  exitIp?: string
  error?: string
}

/** A theme the user made (Theme Studio or AI): same shape as the built-in ones. */
export interface CustomTheme { id: string; name: string; tagline: string; light?: boolean; wallpaper: string; vars: Record<string, string>; bg?: ThemeBg }
/** A theme's own new-tab background: a stored picture (file name), SVG artwork, or CSS gradients; dim 0–80 %. */
export interface ThemeBg { kind: 'image' | 'svg' | 'css'; value: string; dim?: number }

export interface Settings {
  theme: string
  sounds: boolean
  sidebarCollapsed: boolean
  tabLayout: 'top' | 'side'
  welcomed: boolean
  hiddenTiles: string[]
  shortcuts: { url: string; title: string }[] // tiles the user added with ＋
  archiveAfterHours: number // 0 = never
  rememberPageText: boolean // search everything
  offerPasswords: boolean
  searchEngine: 'duckduckgo' | 'google' | 'brave' | 'bing'
  adblock: boolean
  allowlist: string[]
  limits: Limits
  appRail: boolean // side apps rail (WhatsApp, Discord, Spotify…)
  aiSelectMenu: boolean // Explain / Translate / Rewrite menu when text is selected on a page
  customThemes: CustomTheme[]
  mouseGestures: boolean // hold the right button and draw: back, forward, new tab, close…
  translateTo: string // language for Translate page
}

export interface DownloadInfo {
  id: string
  file: string
  path: string
  received: number
  total: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
}

export interface PermissionAsk {
  id: number
  tabId: number | null
  origin: string
  permission: string
}

export interface Suggestion {
  url: string
  title: string
  kind: 'history' | 'bookmark' | 'search' | 'tab'
  tabId?: number
}

export interface BrowserState {
  tabs: TabInfo[]
  activeId: number | null
  spaces: Space[]
  activeSpace: string
  accounts: Account[]
  privateVpn: boolean
  fullscreen: boolean
  split: [number, number] | null // tab ids shown side by side
}

// ---------- Game Hub ----------
export interface OwnedGame { id: string; store: 'steam' | 'epic' | 'gog'; name: string; sizeGB?: number; lastPlayed?: number; art?: string; header?: string; launch: string }
export interface FreeGame { title: string; store: string; url: string; image?: string; from?: string; until?: string; worth?: string; upcoming?: boolean }
export interface Deal { gameID: string; title: string; store: string; price: number; normal: number; savings: number; metacritic?: number; steamRating?: number; steamAppID?: string; thumb: string; url: string }
export interface SoonGame { id: number; name: string; url: string; image: string; date: string }
export interface WishItem {
  gameID: string; title: string; thumb?: string; steamAppID?: string; added: number
  target?: number // alert when the best price is at or below this
  price?: number; retail?: number; savings?: number; store?: string; url?: string; lowest?: number; checked?: number
  notified?: number // price we last alerted about
}
