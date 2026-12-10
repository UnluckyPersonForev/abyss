// Built-in VPN: browser-only WireGuard tunnel.
// wireproxy (userspace WireGuard, no admin, no driver) exposes a local SOCKS5 port and the
// Spaces marked "VPN" route through it via session.setProxy. The rest of the PC is untouched.
// Account key: a Mullvad account number (device key is registered through Mullvad's API),
// or any WireGuard .conf from another provider.
import { app, session, Session } from 'electron'
import { spawn, ChildProcess } from 'child_process'
import { generateKeyPairSync } from 'crypto'
import { createServer } from 'net'
import { existsSync, writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import { readJson, writeJson, readSecret, writeSecret } from './store'
import type { VpnServer, VpnState } from '../shared/types'

const API = 'https://api.mullvad.net'
const SECRET = 'vpn.key'

interface Secret {
  provider: 'mullvad' | 'wireguard'
  account?: string
  privateKey?: string
  address?: string
  deviceId?: string
  conf?: string // imported WireGuard config
}

interface Relay {
  hostname: string
  country_code: string
  country_name: string
  city_name: string
  ipv4_addr_in: string
  pubkey: string
  active: boolean
}

let state: VpnState = { provider: 'none', linked: false, status: 'off' }
let proc: ChildProcess | null = null
let port = 0
let relays: Relay[] = []
const routed = new Set<Session>()
let push: (s: VpnState) => void = () => {}

const binPath = () =>
  app.isPackaged
    ? join(process.resourcesPath, 'bin', 'wireproxy.exe')
    : join(app.getAppPath(), 'resources', 'bin', 'wireproxy.exe')

function set(p: Partial<VpnState>) {
  state = { ...state, ...p }
  push(state)
}

export function initVpn(cb: (s: VpnState) => void): void {
  push = cb
  const s = readSecret<Secret>(SECRET)
  if (s) set({ provider: s.provider, linked: true, account: mask(s), serverId: readJson('vpn.json', { serverId: '' }).serverId || undefined })
}

const mask = (s: Secret) => (s.provider === 'mullvad' ? '•••• ' + (s.account || '').slice(-4) : 'WireGuard config')

export const vpnState = () => state

async function api(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await r.text()
  const data = text ? JSON.parse(text) : {}
  if (!r.ok) {
    const code = String(data.code || data.error || '')
    if (code === 'MAX_DEVICES_REACHED')
      throw new Error('This Mullvad account already has 5 devices. Remove one at mullvad.net → Account → Devices.')
    if (r.status === 401 || r.status === 403 || /ACCOUNT/i.test(code)) throw new Error("Mullvad didn't accept that account number.")
    throw new Error('Mullvad: ' + (data.detail || code || r.status))
  }
  return data
}

function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519')
  const b64 = (s: string) => Buffer.from(s, 'base64url').toString('base64')
  return {
    priv: b64(privateKey.export({ format: 'jwk' }).d as string),
    pub: b64(publicKey.export({ format: 'jwk' }).x as string)
  }
}

export async function linkMullvad(account: string): Promise<VpnState> {
  account = account.replace(/\D/g, '')
  if (account.length !== 16) throw new Error('A Mullvad account number has 16 digits.')
  const { access_token } = await api('POST', '/auth/v1/token', { account_number: account })
  const { priv, pub } = keypair()
  const d = await api('POST', '/accounts/v1/devices', { pubkey: pub, hijack_dns: false }, access_token)
  const secret: Secret = { provider: 'mullvad', account, privateKey: priv, address: d.ipv4_address, deviceId: d.id }
  writeSecret(SECRET, secret)
  set({ provider: 'mullvad', linked: true, account: mask(secret), error: undefined })
  return state
}

export function importConf(conf: string): VpnState {
  if (!/\[Interface\]/i.test(conf) || !/\[Peer\]/i.test(conf) || !/PrivateKey/i.test(conf))
    throw new Error("That doesn't look like a WireGuard config (needs [Interface] with PrivateKey and [Peer]).")
  const secret: Secret = { provider: 'wireguard', conf }
  writeSecret(SECRET, secret)
  const ep = /Endpoint\s*=\s*([^\s:]+)/i.exec(conf)?.[1] || 'custom'
  set({ provider: 'wireguard', linked: true, account: mask(secret), serverId: 'conf', serverLabel: ep, error: undefined })
  return state
}

export async function unlink(): Promise<VpnState> {
  await disconnect()
  const s = readSecret<Secret>(SECRET)
  if (s?.provider === 'mullvad' && s.account && s.deviceId) {
    try {
      const { access_token } = await api('POST', '/auth/v1/token', { account_number: s.account })
      await api('DELETE', '/accounts/v1/devices/' + s.deviceId, undefined, access_token)
    } catch { /* best effort */ }
  }
  try { unlinkSync(join(app.getPath('userData'), SECRET)) } catch { /* gone */ }
  state = { provider: 'none', linked: false, status: 'off' }
  push(state)
  return state
}

export async function servers(): Promise<VpnServer[]> {
  const s = readSecret<Secret>(SECRET)
  if (s?.provider === 'wireguard') return [{ id: 'conf', country: 'Imported config', countryCode: 'xx', city: '', name: state.serverLabel || 'custom' }]
  if (!relays.length) {
    const cached = readJson<{ t: number; relays: Relay[] }>('mullvad-relays.json', { t: 0, relays: [] })
    if (Date.now() - cached.t < 30 * 60e3 && cached.relays.length) relays = cached.relays
    else {
      try {
        relays = (await (await fetch(API + '/www/relays/wireguard/')).json()) as Relay[]
        writeJson('mullvad-relays.json', { t: Date.now(), relays })
      } catch {
        relays = cached.relays
      }
    }
  }
  return relays
    .filter((r) => r.active)
    .map((r) => ({ id: r.hostname, country: r.country_name, countryCode: r.country_code, city: r.city_name, name: r.hostname }))
}

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const srv = createServer()
    srv.listen(0, '127.0.0.1', () => {
      const p = (srv.address() as any).port
      srv.close(() => res(p))
    })
    srv.on('error', rej)
  })
}

async function buildConf(serverId: string | undefined, socksPort: number): Promise<{ conf: string; label: string; id: string }> {
  const s = readSecret<Secret>(SECRET)
  if (!s) throw new Error('Add your VPN key first.')
  const socks = `\n[Socks5]\nBindAddress = 127.0.0.1:${socksPort}\n`
  if (s.provider === 'wireguard') {
    const conf = s.conf!.replace(/^\s*\[Socks5\][\s\S]*?(?=^\s*\[|$(?![\s\S]))/im, '')
    return { conf: conf + socks, label: state.serverLabel || 'custom', id: 'conf' }
  }
  const list = await servers()
  const pick = list.find((r) => r.id === serverId) || list.find((r) => r.countryCode === 'nl') || list[0]
  if (!pick) throw new Error("Couldn't load the Mullvad server list.")
  const r = relays.find((x) => x.hostname === pick.id)!
  const conf =
    `[Interface]\nPrivateKey = ${s.privateKey}\nAddress = ${s.address}\nDNS = 10.64.0.1\n\n` +
    `[Peer]\nPublicKey = ${r.pubkey}\nEndpoint = ${r.ipv4_addr_in}:51820\nAllowedIPs = 0.0.0.0/0\n`
  return { conf: conf + socks, label: `${r.city_name}, ${r.country_name}`, id: r.hostname }
}

export async function connect(serverId?: string): Promise<VpnState> {
  if (!state.linked) throw new Error('Add your VPN key first.')
  if (!existsSync(binPath())) throw new Error('VPN engine (wireproxy.exe) is missing from this build.')
  await disconnect(true)
  set({ status: 'connecting', error: undefined, exitIp: undefined })
  try {
    port = await freePort()
    const { conf, label, id } = await buildConf(serverId ?? state.serverId, port)
    const confPath = join(app.getPath('userData'), 'wg-' + process.pid + '.conf')
    writeFileSync(confPath, conf, { mode: 0o600 })
    proc = spawn(binPath(), ['-c', confPath], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let log = ''
    proc.stdout?.on('data', (d) => (log = (log + d).slice(-2000)))
    proc.stderr?.on('data', (d) => (log = (log + d).slice(-2000)))
    proc.on('exit', () => {
      proc = null
      if (state.status === 'on' || state.status === 'connecting')
        set({ status: 'error', error: 'The VPN tunnel stopped. VPN Spaces are blocked until you reconnect.' })
    })
    setTimeout(() => { try { unlinkSync(confPath) } catch { /* already gone */ } }, 3000)
    writeJson('vpn.json', { serverId: id })
    set({ serverId: id, serverLabel: label })

    // Probe through the tunnel until the handshake works (exit IP = proof).
    const probe = session.fromPartition('abyss-vpn-probe')
    await probe.setProxy({ proxyRules: `socks5://127.0.0.1:${port}` })
    let ip = ''
    for (let i = 0; i < 12 && !ip; i++) {
      await new Promise((r) => setTimeout(r, 700))
      if (!proc) throw new Error('VPN engine exited: ' + (log.trim().split('\n').pop() || 'unknown error'))
      try {
        const r = await probe.fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(4000) } as any)
        ip = ((await r.json()) as any).ip
      } catch { /* not up yet */ }
    }
    if (!ip) throw new Error("The VPN server didn't answer. Try another location.")
    set({ status: 'on', exitIp: ip })
    for (const s of routed) await applyTo(s, true)
    return state
  } catch (e: any) {
    await disconnect(true)
    set({ status: 'error', error: e.message })
    throw e
  }
}

export async function disconnect(silent = false): Promise<VpnState> {
  const was = proc
  proc = null
  if (was) was.kill()
  if (!silent) {
    set({ status: 'off', exitIp: undefined, error: undefined })
    for (const s of routed) await applyTo(s, true)
  }
  return state
}

// VPN Spaces: when the tunnel is on → SOCKS5; when it is off → direct.
// When it drops unexpectedly the proxy keeps pointing at the dead port, which acts as a kill switch.
async function applyTo(s: Session, wantVpn: boolean) {
  if (wantVpn && (state.status === 'on' || state.status === 'error' || state.status === 'connecting') && port)
    await s.setProxy({ proxyRules: `socks5://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>' })
  else await s.setProxy({ mode: 'direct' })
}

export async function routeSession(s: Session, wantVpn: boolean): Promise<void> {
  if (wantVpn) routed.add(s)
  else routed.delete(s)
  await applyTo(s, wantVpn)
}

export const isRouted = (s: Session) => routed.has(s) && state.status === 'on'

app.on('will-quit', () => proc?.kill())
