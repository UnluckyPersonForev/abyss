// Dropdown behind ＋ ▾ and the account button: open a new tab as any account, Incognito or Guest.
// With pickDefault (the profile button, top left) choosing a profile makes it the default for new tabs in this Space instead.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { call, type BrowserState } from '../api'
import { sfx } from '../sounds'
import { Icon } from './Icon'

export function Avatar({ identity, state, size = 22 }: { identity: string; state: BrowserState; size?: number }) {
  if (identity === 'incognito') return <span className="avatar private" style={{ width: size, height: size }} title="Incognito"><Icon name="mask" size={size * 0.65} /></span>
  if (identity === 'guest') return <span className="avatar guest" style={{ width: size, height: size }} title="Guest"><Icon name="user" size={size * 0.65} /></span>
  const a = state.accounts.find((x) => x.id === identity)
  if (a?.google?.photo) return <img className="avatar photo" src={a.google.photo} style={{ width: size, height: size }} alt="" title={a.name + ' · ' + a.google.email} referrerPolicy="no-referrer" />
  return (
    <span className="avatar" style={{ width: size, height: size, background: a?.color ?? 'var(--accent)', fontSize: size * 0.48 }} title={a?.name}>
      {(a?.name ?? '?').slice(0, 1).toUpperCase()}
    </span>
  )
}

export function GoogleG({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden className="g-logo">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
    </svg>
  )
}

export default function AccountMenu({ state, current, onClose, onManage, align = 'left', anchor, pickDefault }: {
  state: BrowserState
  current: string
  onClose: () => void
  onManage: () => void
  align?: 'left' | 'right'
  anchor?: DOMRect // render on top of everything at this spot (used inside the clipped tab strip)
  pickDefault?: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (adding) input.current?.focus() }, [adding])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  const open = (identity: string) => {
    sfx.open(); onClose()
    if (pickDefault) call('updateSpace', state.activeSpace, { account: identity })
    else call('newTab', undefined, identity)
  }
  const add = async () => {
    if (!name.trim()) return
    sfx.open()
    const acct = await call<{ id: string } | undefined>('addAccount', name.trim())
    if (pickDefault && acct?.id) call('updateSpace', state.activeSpace, { account: acct.id })
    onClose()
  }

  const pos = anchor ? { position: 'fixed' as const, top: anchor.bottom + 6, left: Math.max(8, Math.min(anchor.left, window.innerWidth - 340)), right: 'auto' } : undefined
  const menu = (
    <>
      <div className="mm-backdrop" onMouseDown={onClose} />
      <div className={'main-menu acct-menu ' + align} style={pos}>
        <div className="mm-title">{pickDefault ? 'New tabs open as' : 'Open a new tab as'}</div>
        {state.accounts.map((a) => (
          <button key={a.id} className="mm-item" onClick={() => open(a.id)}>
            <Avatar identity={a.id} state={state} size={24} />
            <span className="acct-label">{a.name}{a.google && <small className="muted">{a.google.email}</small>}</span>
            {a.vpn && <small className="mm-tag">VPN</small>}
            {current === a.id && <Icon name="check" size={14} />}
          </button>
        ))}
        {!pickDefault && <><div className="mm-sep" />
        <button className="mm-item" onClick={() => open('incognito')}>
          <Avatar identity="incognito" state={state} size={20} />
          <span>Incognito <small className="muted">— no history, cookies wiped on close</small></span>
          <kbd>Ctrl+Shift+N</kbd>
        </button>
        <button className="mm-item" onClick={() => open('guest')}>
          <Avatar identity="guest" state={state} size={20} />
          <span>Guest <small className="muted">— clean browser, nothing saved</small></span>
        </button></>}
        <div className="mm-sep" />
        <button className="mm-item google" onClick={() => { sfx.open(); onClose(); call('addGoogleAccount') }}>
          <GoogleG />
          <span>Add Google account</span>
        </button>
        {adding ? (
          <div className="mm-row">
            <Icon name="plus" />
            <input ref={input} className="mm-input" placeholder="Profile name, e.g. School" value={name}
              onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') setAdding(false) }} />
            <button className="btn primary small-btn" onClick={add}>Add</button>
          </div>
        ) : (
          <button className="mm-item" onClick={() => setAdding(true)}><Icon name="plus" /><span>{pickDefault ? 'Add profile without Google' : 'Add account without Google'}</span></button>
        )}
        <button className="mm-item" onClick={() => { onClose(); onManage() }}><Icon name="gear" /><span>Manage accounts</span></button>
      </div>
    </>
  )
  return anchor ? createPortal(menu, document.body) : menu
}
