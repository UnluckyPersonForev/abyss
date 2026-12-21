// Bridge for the browser interface only (never loaded into web pages).
import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'
import { injectBrowserAction } from 'electron-chrome-extensions/browser-action'

// <browser-action-list>: extension buttons in the toolbar (Chrome extensions beta)
injectBrowserAction()

const CHANNELS = new Set(['state', 'tab', 'settings', 'stats', 'vpn', 'downloads', 'permission', 'find-result', 'command', 'bookmarked', 'ai-attach', 'ai-delta', 'ai-busy', 'ai-confirm', 'ai-open-panel', 'ai-theme', 'shot-edit', 'update', 'pw-offer', 'dock', 'peek'])

contextBridge.exposeInMainWorld('abyss', {
  call: (method: string, ...args: unknown[]) => ipcRenderer.invoke('abyss', method, ...args),
  on: (channel: string, cb: (data: unknown) => void) => {
    if (!CHANNELS.has(channel)) throw new Error('bad channel')
    const h = (_e: IpcRendererEvent, data: unknown) => cb(data)
    ipcRenderer.on(channel, h)
    return () => ipcRenderer.removeListener(channel, h)
  }
})
