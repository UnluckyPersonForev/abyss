// Abyss Control: live CPU/RAM per tab plus the limiters.
// RAM limit  → puts least-recently-used background tabs to sleep (state kept, renderer freed).
// CPU limit  → background tab renderers run at low OS priority; a background tab that keeps the
//              browser above the cap is put to sleep.
// Net limit  → session-wide bandwidth cap (Chromium network emulation).
// Game mode  → when a game process is running, the CPU and RAM limiters tighten automatically.
import { app, Session } from 'electron'
import { execFile } from 'child_process'
import os from 'os'
import type { ControlStats, Limits, ProcStat } from '../shared/types'
import type { Tab } from './tabs'

export interface ControlHost {
  tabs(): Tab[]
  activeTab(): Tab | null
  sessions(): Session[]
  uiPid(): number
  sleepTab(tab: Tab, memMB: number): Promise<void>
}

const cores = os.cpus().length
const PRIO = os.constants.priority

let limits: Limits
let host: ControlHost
let overCpuTicks = 0
let sleptTabs = 0
let savedMB = 0
let bytes = 0
let lastBytesAt = Date.now()
let game: string | null = null
const prio = new Map<number, number>()

export function initControl(h: ControlHost, l: Limits, push: (s: ControlStats & { game: string | null }) => void): void {
  host = h
  limits = l
  setInterval(() => push(tick()), 1500)
  setInterval(detectGame, 20000)
  detectGame()
}

export function setLimits(l: Limits): void {
  const netChanged = l.netOn !== limits.netOn || l.netKBs !== limits.netKBs
  limits = l
  if (netChanged) for (const s of host.sessions()) applyNet(s)
}

export function applyNet(s: Session): void {
  if (!limits) return
  if (limits.netOn) {
    const bps = limits.netKBs * 1024
    s.enableNetworkEmulation({ latency: 0, downloadThroughput: bps, uploadThroughput: bps })
  } else s.disableNetworkEmulation()
}

export function countBytes(n: number): void {
  bytes += n
}

function setPrio(pid: number, p: number) {
  if (prio.get(pid) === p) return
  try {
    os.setPriority(pid, p)
    prio.set(pid, p)
  } catch { /* process gone */ }
}

function tick(): ControlStats & { game: string | null } {
  const metrics = app.getAppMetrics()
  const tabs = host.tabs()
  const active = host.activeTab()
  const byPid = new Map<number, Tab>()
  for (const t of tabs) {
    const pid = t.wc?.getOSProcessId()
    if (pid) byPid.set(pid, t)
  }
  const uiPid = host.uiPid()
  const procs: ProcStat[] = metrics.map((m) => {
    const t = byPid.get(m.pid)
    return {
      tabId: t?.id ?? null,
      title: t ? t.title : m.pid === uiPid ? 'Abyss interface' : m.type === 'Browser' ? 'Abyss core' : m.name || m.type,
      kind: t ? 'tab' : m.type.toLowerCase(),
      cpu: Math.round((m.cpu.percentCPUUsage / cores) * 10) / 10,
      memMB: Math.round(m.memory.workingSetSize / 1024)
    }
  })
  const totalMemMB = procs.reduce((a, p) => a + p.memMB, 0)
  const totalCpu = Math.round(procs.reduce((a, p) => a + p.cpu, 0) * 10) / 10

  const now = Date.now()
  const downKBs = Math.round(bytes / 1024 / ((now - lastBytesAt) / 1000))
  bytes = 0
  lastBytesAt = now

  const strict = limits.gameMode && !!game
  const bg = (t: Tab) => t !== active && !!t.wc && !t.audible && !t.pinned
  const memOf = (t: Tab) => procs.find((p) => p.tabId === t.id)?.memMB ?? 0
  const cpuOf = (t: Tab) => procs.find((p) => p.tabId === t.id)?.cpu ?? 0

  // Priorities: background tabs go low when the CPU limiter or game mode is on.
  for (const [pid, t] of byPid) {
    const low = (limits.cpuOn || strict) && t !== active && !t.audible
    setPrio(pid, low ? (strict ? PRIO.PRIORITY_LOW : PRIO.PRIORITY_BELOW_NORMAL) : PRIO.PRIORITY_NORMAL)
  }

  // CPU cap: 3 ticks in a row over the cap → sleep the hungriest background tab.
  const cpuCap = strict ? Math.min(limits.cpuPct, 15) : limits.cpuPct
  if ((limits.cpuOn || strict) && totalCpu > cpuCap) {
    if (++overCpuTicks >= 3) {
      const victim = tabs.filter(bg).sort((a, b) => cpuOf(b) - cpuOf(a))[0]
      if (victim && cpuOf(victim) > 2) sleep(victim, memOf(victim))
      overCpuTicks = 0
    }
  } else overCpuTicks = 0

  // RAM cap: one least-recently-used background tab per tick until under the cap.
  const ramCap = strict ? Math.min(limits.ramMB, 1536) : limits.ramMB
  if ((limits.ramOn || strict) && totalMemMB > ramCap) {
    const victim = tabs.filter(bg).sort((a, b) => a.lastActive - b.lastActive)[0]
    if (victim) sleep(victim, memOf(victim))
  }

  // Idle sleep: background tabs unused for N minutes.
  const idleMin = strict ? 5 : limits.sleepAfterMin
  if (idleMin > 0)
    for (const t of tabs.filter(bg)) if (now - t.lastActive > idleMin * 60e3) sleep(t, memOf(t))

  return { totalMemMB, totalCpu, procs, downKBs, sleptTabs, savedMB, game }
}

function sleep(t: Tab, mem: number) {
  sleptTabs++
  savedMB += mem
  host.sleepTab(t, mem)
}

// Game detection: any running process from a game library folder or a known game client.
const GAME_DIRS = ['\\steamapps\\common\\', '\\Epic Games\\', '\\Riot Games\\', '\\GOG Galaxy\\Games\\', '\\XboxGames\\', '\\Ubisoft Game Launcher\\games\\', '\\EA Games\\']
const GAME_EXES = ['RobloxPlayerBeta.exe', 'javaw.exe', 'FortniteClient-Win64-Shipping.exe', 'VALORANT-Win64-Shipping.exe', 'cs2.exe', 'League of Legends.exe']
const NOT_GAMES = /steamwebhelper|crashhandler|launcher|unins|redist|setup|helper|overlay|service|wallpaper(32|64)?|webwallpaper|steamvr|vrserver|vrmonitor|vrcompositor|vrdashboard|soundpad|ui32|ui64/i

function detectGame() {
  if (!limits?.gameMode || process.platform !== 'win32') {
    game = null
    return
  }
  const ps = "Get-Process | Where-Object { $_.Path } | ForEach-Object { $_.Path }"
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
    if (err) return
    const hit = out.split(/\r?\n/).find((p) => {
      const exe = p.split('\\').pop() || ''
      if (NOT_GAMES.test(exe)) return false
      return GAME_DIRS.some((d) => p.toLowerCase().includes(d.toLowerCase())) || GAME_EXES.includes(exe)
    })
    game = hit ? (hit.split('\\').pop() || '').replace(/\.exe$/i, '') : null
  })
}
