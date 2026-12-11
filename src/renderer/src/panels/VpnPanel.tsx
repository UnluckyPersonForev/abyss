// Built-in VPN: browser-only WireGuard. Key = Mullvad account number, or any WireGuard .conf.
// The status scene (rings, sweep, backdrop) is plain markup; each theme restyles it in styles.css
// ([data-theme] rules under "vpn scene"), so the panel changes character with the theme.
import { useEffect, useMemo, useState } from 'react'
import { call, type BrowserState, type VpnServer, type VpnState } from '../api'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import { Toggle } from './ControlPanel'

// Windows has no flag emoji (they show as two letters), so flags are small images, with the code as fallback.
function Flag({ cc, size = 'lg' }: { cc?: string; size?: 'lg' | 'sm' }) {
  const [bad, setBad] = useState(false)
  if (!cc || cc.length !== 2 || bad) return <span className={'vpn-flag ' + size + ' code'}>{cc?.toUpperCase() || '··'}</span>
  return <img className={'vpn-flag ' + size} src={`https://flagcdn.com/${cc.toLowerCase()}.svg`} alt={cc.toUpperCase()} onError={() => setBad(true)} />
}

const TITLE: Record<VpnState['status'], string> = { on: 'Protected', off: 'Not protected', connecting: 'Connecting…', error: 'Connection problem' }

function Power() {
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <path d="M12 3v8" />
      <path d="M6.3 6.8a8 8 0 1 0 11.4 0" />
    </svg>
  )
}

/** The status scene: backdrop, rings, sweep and the power button in the middle. */
function Scene({ status, onPress, disabled, label }: { status: VpnState['status']; onPress?: () => void; disabled?: boolean; label: string }) {
  return (
    <div className={'vpn-scene ' + status}>
      <div className="vpn-backdrop" aria-hidden><i /><i /><i /></div>
      <div className="vpn-radar" aria-hidden>
        <span className="vpn-ring r1" /><span className="vpn-ring r2" /><span className="vpn-ring r3" />
        <span className="vpn-sweep" />
        <span className="vpn-blip b1" /><span className="vpn-blip b2" /><span className="vpn-blip b3" />
      </div>
      <button className="vpn-power" disabled={disabled} onClick={onPress} aria-label={label} title={label}>
        <Power />
      </button>
    </div>
  )
}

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
        <h2><Icon name="vpn" /> VPN <span className="vpn-badge">WireGuard</span></h2>
        <section className="vpn-hero off">
          <Scene status="off" disabled label="Add a VPN key first" />
          <div className="vpn-state">
            <b className="vpn-title">Not set up yet</b>
            <span>A real WireGuard tunnel for the browser only. No admin rights; the rest of your PC is untouched.</span>
          </div>
        </section>
        <div className="vpn-card">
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
        </div>
        {err && <p className="error">{err}</p>}
      </div>
    )
  }

  const on = vpn.status === 'on'
  const current = servers.find((s) => s.id === vpn.serverId)
  const place = vpn.serverLabel ?? 'Netherlands (default)'
  const through = state.accounts.filter((a) => a.vpn).length + (state.privateVpn ? 1 : 0)
  const total = state.accounts.length + 1
  const press = () => { on ? sfx.off() : sfx.on(); run(() => call(on ? 'vpnDisconnect' : 'vpnConnect')) }

  return (
    <div className="vpn">
      <h2><Icon name="vpn" /> VPN <span className="vpn-badge">WireGuard</span></h2>

      <section className={'vpn-hero ' + vpn.status}>
        <Scene status={vpn.status} onPress={press} disabled={busy || vpn.status === 'connecting'} label={on ? 'Disconnect' : 'Connect'} />
        <div className="vpn-state">
          <b className="vpn-title">{TITLE[vpn.status]}</b>
          <span>
            {on && vpn.exitIp ? <>Sites see <b className="mono">{vpn.exitIp}</b></>
              : vpn.status === 'connecting' ? 'Setting up the tunnel…'
              : vpn.status === 'error' ? 'Press the button to try again'
              : 'Sites see your real IP address. Press to connect.'}
          </span>
        </div>
      </section>

      <button className={'vpn-loc' + (picking ? ' open' : '')} onClick={() => setPicking((p) => !p)}>
        <Flag cc={current?.countryCode} />
        <span className="vpn-loc-text"><small className="muted">Location</small><b>{place}</b></span>
        <span className="vpn-loc-change">{picking ? 'Close' : 'Change'}</span>
      </button>

      {picking && (
        <div className="servers">
          <input className="search" placeholder="Search country or city" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <ul>
            {byCountry.map(([country, list]) => (
              <li key={country}>
                <div className="country"><Flag cc={list[0].countryCode} size="sm" /> {country} <span className="muted">{list.length}</span></div>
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

      <div className="vpn-facts">
        <div><small>Provider</small><b>{vpn.provider === 'mullvad' ? 'Mullvad' : 'Your config'}</b></div>
        <div><small>Leak guard</small><b>On</b></div>
        <div><small>Through VPN</small><b>{through} of {total}</b></div>
      </div>
      {vpn.provider === 'mullvad' && vpn.account && <p className="muted small vpn-acct">Account {vpn.account}</p>}
      {(vpn.error || err) && <p className="error">{vpn.error || err}</p>}

      <h3>Accounts through the VPN</h3>
      <p className="muted small">Tabs of the accounts that are on go through the tunnel. If it drops, those tabs stop loading instead of leaking your IP.</p>
      <ul className="vpn-spaces">
        {state.accounts.map((a) => (
          <li key={a.id} className={a.vpn ? 'on' : ''}>
            <span className="space-dot" style={{ background: a.color }}>{a.name[0]?.toUpperCase()}</span>
            <span>{a.name}</span>
            <Toggle on={a.vpn} onChange={(v) => call('updateAccount', a.id, { vpn: v })} />
          </li>
        ))}
        <li className={state.privateVpn ? 'on' : ''}>
          <span className="space-dot" style={{ background: 'var(--muted)' }}>?</span>
          <span>Incognito &amp; Guest</span>
          <Toggle on={state.privateVpn} onChange={(v) => call('setPrivateVpn', v)} />
        </li>
      </ul>
      <button className="btn subtle" onClick={() => run(() => call('vpnUnlink'))}>Remove VPN key from this browser</button>
    </div>
  )
}
