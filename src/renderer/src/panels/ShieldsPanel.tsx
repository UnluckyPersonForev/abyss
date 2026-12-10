import { useEffect, useState } from 'react'
import { call, hostOf, isInternal, type Settings, type TabInfo } from '../api'
import { Icon } from '../components/Icon'
import { Toggle } from './ControlPanel'

export default function ShieldsPanel({ tab, settings }: { tab: TabInfo | null; settings: Settings }) {
  const host = tab && !isInternal(tab.url) ? hostOf(tab.url) : ''
  const siteOn = settings.adblock && !settings.allowlist.includes(host)
  const [total, setTotal] = useState(0)
  useEffect(() => { call<{ blocked: number }>('totals').then((t) => setTotal(t.blocked)) }, [tab?.blocked])

  return (
    <div className="shields">
      <h2><Icon name="shield" /> Shields</h2>
      {host ? (
        <section className={'shield-site' + (siteOn ? ' on' : '')}>
          <div className="shield-big">
            <b>{siteOn ? tab!.blocked : 0}</b>
            <span>ads & trackers blocked<br />on <b>{host}</b></span>
          </div>
          <div className="ctl-row">
            <div><b>Shields for this site</b><p className="muted">{siteOn ? 'Up — ads, trackers and tracking redirects are blocked.' : 'Down — this site loads everything.'}</p></div>
            <Toggle on={siteOn} onChange={() => call('toggleSiteShield')} />
          </div>
        </section>
      ) : (
        <p className="muted">Open a website to see what Shields blocks on it.</p>
      )}

      <div className="ctl-row">
        <div><b>Block ads & trackers everywhere</b><p className="muted">Built into the browser (EasyList, EasyPrivacy, uBlock filters). Works on YouTube and is not limited by Chrome's Manifest V3.</p></div>
        <Toggle on={settings.adblock} onChange={(v) => call('setSettings', { adblock: v })} />
      </div>

      <div className="ctl-saved"><div><b>{total.toLocaleString()}</b><span>blocked since install</span></div></div>

      {settings.allowlist.length > 0 && (
        <>
          <h3>Sites with Shields down</h3>
          <ul className="allow">
            {settings.allowlist.map((h) => (
              <li key={h}>
                <span>{h}</span>
                <button className="icon-btn" title="Put Shields back up" onClick={() => call('setSettings', { allowlist: settings.allowlist.filter((x) => x !== h) })}><Icon name="x" size={14} /></button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
