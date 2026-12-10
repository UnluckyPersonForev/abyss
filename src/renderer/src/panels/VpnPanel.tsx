// Built-in VPN: browser-only WireGuard. Key = Mullvad account number, or any WireGuard .conf.
import { useEffect, useMemo, useState } from 'react'
import { call, type BrowserState, type VpnServer, type VpnState } from '../api'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import { Toggle } from './ControlPanel'

const flag = (cc: string) => (cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '🌐')

export default function VpnPanel({ vpn, state }: { vpn: VpnState; state: BrowserState }) {
  const [account, setAccount] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [servers, setServers] = useState<VpnServer[]>([])
  const [q, setQ] = useState('')
  const [picking, setPicking] = useState(false)

  useEffect(() => { if (vpn.linked) call<VpnServer[]>('vpnServers').then(setServers).catch(() => {}) }, [vpn.linked])

  const run = async (fn: () => Promise<unknown>) => {
    setErr(''); setBusy(true)
    try { await fn() } catch (e: any) { setErr(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) }
    setBusy(false)
  }

  const byCountry = useMemo(() => {
    const ql = q.toLowerCase()
    const m = new Map<string, VpnServer[]>()
    for (const s of servers) {
      if (ql && !(s.country + ' ' + s.city + ' ' + s.name).toLowerCase().includes(ql)) continue
      m.set(s.country, [...(m.get(s.country) ?? []), s])
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [servers, q])

  if (!vpn.linked) {
    return (
      <div className="vpn">
        <h2><Icon name="vpn" /> VPN</h2>
        <p className="muted">A real WireGuard tunnel for the browser only — no admin rights, the rest of your PC is untouched. Choose which Spaces go through it.</p>
        <label className="field">
          <span>Mullvad account number</span>
          <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="1234 5678 9012 3456" inputMode="numeric" />
        </label>
        <button className="btn primary wide" disabled={busy} onClick={() => run(() => call('vpnLink', account))}>{busy ? 'Linking…' : 'Link account'}</button>
        <div className="or">or</div>
        <label className="btn wide file">
          Import a WireGuard .conf (Proton, Windscribe, IVPN, your own server…)
          <input type="file" accept=".conf,.txt" hidden onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) run(async () => call('vpnImport', await f.text()))
          }} />
        </label>
        {err && <p className="error">{err}</p>}
      </div>
    )
  }

  const on = vpn.status === 'on'
  return (
    <div className="vpn">
      <h2><Icon name="vpn" /> VPN</h2>
      <button className={'vpn-orb ' + vpn.status} disabled={busy || vpn.status === 'connecting'} onClick={() => { on ? sfx.off() : sfx.on(); run(() => call(on ? 'vpnDisconnect' : 'vpnConnect')) }}>
        <span className="orb-ring" />
        <span className="orb-label">{vpn.status === 'connecting' ? 'Connecting…' : on ? 'Connected' : vpn.status === 'error' ? 'Reconnect' : 'Connect'}</span>
      </button>
      <div className="vpn-info">
        <div><span className="muted">Location</span><button className="link" onClick={() => setPicking((p) => !p)}>{vpn.serverLabel ?? 'Netherlands (default)'} ▾</button></div>
        {vpn.exitIp && <div><span className="muted">Your IP to sites</span><b className="mono">{vpn.exitIp}</b></div>}
        <div><span className="muted">Account</span><span>{vpn.provider === 'mullvad' ? 'Mullvad ' : ''}{vpn.account}</span></div>
      </div>
      {(vpn.error || err) && <p className="error">{vpn.error || err}</p>}

      {picking && (
        <div className="servers">
          <input className="search" placeholder="Search country or city" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <ul>
            {byCountry.map(([country, list]) => (
              <li key={country}>
                <div className="country">{flag(list[0].countryCode)} {country} <span className="muted">{list.length}</span></div>
                <div className="cities">
                  {[...new Set(list.map((s) => s.city))].map((city) => {
                    const pick = list.filter((s) => s.city === city)
                    return (
                      <button key={city} className={'city' + (pick.some((s) => s.id === vpn.serverId) ? ' on' : '')}
                        onClick={() => { setPicking(false); run(() => call('vpnConnect', pick[Math.floor(Math.random() * pick.length)].id)) }}>
                        {city || country}
                      </button>
                    )
                  })}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h3>Accounts through the VPN</h3>
      <p className="muted">Tabs of the accounts that are on go through the tunnel. If the tunnel drops, those tabs stop loading instead of leaking your IP.</p>
      <ul className="vpn-spaces">
        {state.accounts.map((a) => (
          <li key={a.id}>
            <span className="space-dot" style={{ background: a.color }}>{a.name[0]?.toUpperCase()}</span>
            <span>{a.name}</span>
            <Toggle on={a.vpn} onChange={(v) => call('updateAccount', a.id, { vpn: v })} />
          </li>
        ))}
        <li>
          <span className="space-dot" style={{ background: 'var(--muted)' }}>?</span>
          <span>Incognito &amp; Guest</span>
          <Toggle on={state.privateVpn} onChange={(v) => call('setPrivateVpn', v)} />
        </li>
      </ul>
      <button className="btn subtle" onClick={() => run(() => call('vpnUnlink'))}>Remove VPN key from this browser</button>
    </div>
  )
}
