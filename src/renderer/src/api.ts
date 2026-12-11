import type {
  BrowserState, ControlStats, DownloadInfo, PermissionAsk, Settings, Suggestion, TabInfo, VpnServer, VpnState
} from '../../shared/types'

declare global {
  interface Window {
    abyss: {
      call: (method: string, ...args: unknown[]) => Promise<any>
      on: (channel: string, cb: (data: any) => void) => () => void
    }
  }
}

export const call = <T = unknown>(method: string, ...args: unknown[]) => window.abyss.call(method, ...args) as Promise<T>
export const on = window.abyss.on

export type Stats = ControlStats & { game: string | null }
export type { BrowserState, DownloadInfo, PermissionAsk, Settings, Suggestion, TabInfo, VpnServer, VpnState }
export type { AudioFx, DockState, PeekInfo, Deal, FreeGame, OwnedGame, SoonGame, WishItem } from '../../shared/types'
export const GAMES = 'abyss://games'

export const isInternal = (url: string) => url.startsWith('abyss://')

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function displayUrl(url: string): string {
  if (url.startsWith('abyss://games')) return url
  if (isInternal(url)) return ''
  return url
}
