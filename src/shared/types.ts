// Contract between the main process and the browser UI.

export interface TabInfo {
  id: number
  spaceId: string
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
}

export interface Space {
  id: string
  name: string
  color: string
  vpn: boolean // route this Space through the VPN
}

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

export interface Settings {
  theme: string
  sounds: boolean
  sidebarCollapsed: boolean
  tabLayout: 'top' | 'side'
  welcomed: boolean
  hiddenTiles: string[]
  searchEngine: 'duckduckgo' | 'google' | 'brave' | 'bing'
  adblock: boolean
  allowlist: string[]
  limits: Limits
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
  fullscreen: boolean
}
