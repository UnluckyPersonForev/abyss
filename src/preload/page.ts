// Runs in every web page frame (isolated from the page's own scripts).
// Password manager glue: notices a login being submitted (offer to save) and fills saved logins
// when the user clicks into a login field. The main process decides what this frame may see.
import { ipcRenderer } from 'electron'

type Field = HTMLInputElement

const isVisible = (el: HTMLElement) => {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
}
const passwordFields = (root: ParentNode = document) =>
  [...root.querySelectorAll<Field>('input[type=password]')].filter((f) => isVisible(f) && !f.disabled)
const USER_HINT = /user|email|login|account|identifier|phone|name/i
function usernameFieldFor(pw: Field | null, root: ParentNode = document): Field | null {
  const inputs = [...root.querySelectorAll<Field>('input')].filter((f) => isVisible(f) && /^(text|email|tel|)$/.test(f.type))
  const hinted = (f: Field) => f.autocomplete?.includes('username') || f.type === 'email' || USER_HINT.test(f.name + f.id + (f.getAttribute('aria-label') ?? ''))
  if (pw) {
    // the closest text-like input before the password field
    const before = inputs.filter((f) => f.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING)
    return before.reverse().find(hinted) ?? before[0] ?? null
  }
  return inputs.find(hinted) ?? null
}

function setValue(f: Field, v: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  f.focus()
  setter.call(f, v)
  f.dispatchEvent(new Event('input', { bubbles: true }))
  f.dispatchEvent(new Event('change', { bubbles: true }))
}

// ---------- offer to save ----------
let lastSent = ''
function capture() {
  const pw = passwordFields().find((f) => f.value)
  if (!pw) return
  const scope = pw.form ?? document
  const pws = passwordFields(scope).filter((f) => f.value)
  // sign-up / change-password forms: the last password field holds the new password
  const password = pws[pws.length - 1].value
  const username = usernameFieldFor(pw, scope)?.value?.trim() ?? ''
  const key = username + '\u0000' + password
  if (key === lastSent) return
  lastSent = key
  ipcRenderer.send('abyss-pw-capture', { username, password })
}
// Remember the username typed on a first step (e.g. Google asks for the email, then the password).
function rememberUser(e: Event) {
  const f = e.target as Field
  if (f instanceof HTMLInputElement && f.value && /^(text|email|tel)$/.test(f.type) && (f.autocomplete?.includes('username') || f.type === 'email' || USER_HINT.test(f.name + f.id))) {
    ipcRenderer.send('abyss-pw-user', f.value.trim())
  }
}

addEventListener('submit', () => capture(), true)
addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter' && (e.target as Field)?.type === 'password') setTimeout(capture, 0) }, true)
addEventListener('click', (e) => {
  const b = (e.target as HTMLElement)?.closest?.('button, input[type=submit], [role=button]')
  if (b && passwordFields().some((f) => f.value)) setTimeout(capture, 0)
}, true)
addEventListener('change', rememberUser, true)
addEventListener('pagehide', () => capture(), true)

// ---------- fill ----------
let menu: HTMLElement | null = null
const closeMenu = () => { menu?.remove(); menu = null }

async function offerFill(field: Field) {
  const logins = (await ipcRenderer.invoke('abyss-pw-list')) as { id: number; username: string }[]
  closeMenu()
  if (!logins?.length) return
  const r = field.getBoundingClientRect()
  const host = document.createElement('abyss-autofill')
  const shadow = host.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `<style>
    .m{position:fixed;z-index:2147483647;min-width:220px;max-width:340px;background:#0d1530;color:#d6e4ff;border:1px solid #22d3ee;
       border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.45);font:13px "Segoe UI",system-ui,sans-serif;padding:4px;overflow:hidden}
    .h{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#7f93bd;padding:6px 10px 4px}
    button{all:unset;display:flex;align-items:center;gap:8px;width:calc(100% - 20px);padding:8px 10px;border-radius:7px;cursor:pointer}
    button:hover,button:focus{background:#1a2850}
    .k{color:#22d3ee}
  </style><div class="m" style="left:${Math.round(r.left)}px;top:${Math.round(r.bottom + 4)}px"><div class="h">Abyss passwords</div></div>`
  const box = shadow.querySelector('.m')!
  for (const l of logins.slice(0, 8)) {
    const b = document.createElement('button')
    b.innerHTML = '<span class="k">🔑</span><span></span>'
    b.lastElementChild!.textContent = l.username || '(no username)'
    b.addEventListener('mousedown', async (ev) => {
      ev.preventDefault()
      closeMenu()
      const cred = (await ipcRenderer.invoke('abyss-pw-fill', l.id)) as { username: string; password: string } | null
      if (!cred) return
      const pw = field.type === 'password' ? field : passwordFields(field.form ?? document)[0] ?? null
      const user = field.type === 'password' ? usernameFieldFor(field, field.form ?? document) : field
      if (user && cred.username) setValue(user, cred.username)
      if (pw) setValue(pw, cred.password)
      lastSent = cred.username + '\u0000' + cred.password // don't offer to save what we just filled
    })
    box.appendChild(b)
  }
  document.documentElement.appendChild(host)
  menu = host
}

addEventListener('focusin', (e) => {
  const f = e.target as Field
  if (!(f instanceof HTMLInputElement)) return
  const pw = f.type === 'password'
  const user = !pw && /^(text|email|tel)$/.test(f.type) && (f.autocomplete?.includes('username') || f.type === 'email' || (USER_HINT.test(f.name + f.id) && passwordFields(f.form ?? document).length > 0))
  if (pw || user) offerFill(f)
  else closeMenu()
}, true)
addEventListener('mousedown', (e) => { if (menu && !(e.target as Element)?.closest?.('abyss-autofill')) closeMenu() }, true)
addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape' || (e as KeyboardEvent).key === 'Tab') closeMenu() }, true)
addEventListener('scroll', closeMenu, true)

// ---------- link peek: Shift+click a link opens a preview over the page ----------
addEventListener('click', (e) => {
  if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.button !== 0) return
  const a = (e.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!a || !/^https?:/i.test(a.href)) return
  e.preventDefault()
  e.stopImmediatePropagation()
  ipcRenderer.send('abyss-peek', a.href)
}, true)

// ---------- video over games: a bar that shows on hover in the always-on-top mini player ----------
let miniBar: HTMLElement | null = null
const raise = () => { if (miniBar?.isConnected) { try { miniBar.hidePopover(); miniBar.showPopover() } catch { /* not a popover */ } } }
ipcRenderer.on('abyss-mini', (_e, on: boolean) => {
  miniBar?.remove()
  miniBar = null
  if (!on || window !== window.top) return
  const bar = document.createElement('div')
  bar.setAttribute('popover', 'manual')
  bar.style.cssText = 'all:initial;position:fixed;inset:0 0 auto 0;margin:0;width:100%;height:36px;box-sizing:border-box;display:flex;align-items:center;gap:6px;padding:0 8px;' +
    'background:linear-gradient(#000d,#0000);color:#fff;font:600 12px system-ui,sans-serif;opacity:1;transition:opacity .25s;border:0;-webkit-app-region:drag;cursor:move'
  const label = document.createElement('span')
  label.textContent = '⠿ Abyss mini player'
  label.style.cssText = 'all:initial;color:#fffc;font:600 12px system-ui,sans-serif;flex:1;white-space:nowrap;overflow:hidden'
  const btn = (text: string, title: string, cmd: string) => {
    const b = document.createElement('button')
    b.textContent = text
    b.title = title
    b.style.cssText = 'all:initial;-webkit-app-region:no-drag;cursor:pointer;color:#fff;font:600 12px system-ui,sans-serif;padding:4px 9px;border-radius:7px;background:#ffffff26'
    b.addEventListener('click', (ev) => { ev.stopPropagation(); ipcRenderer.send('abyss-mini-cmd', cmd) })
    return b
  }
  const through = btn('Click-through', 'Let clicks pass to the game. Ctrl+Alt+V turns it back off.', 'through')
  bar.append(label, btn('◐', 'Opacity', 'opacity'), through, btn('↩', 'Back to the tab', 'back'), btn('✕', 'Close', 'close'))
  document.documentElement.append(bar)
  miniBar = bar
  raise()
  let timer: ReturnType<typeof setTimeout> | undefined
  const show = () => { bar.style.opacity = '1'; clearTimeout(timer); timer = setTimeout(() => { bar.style.opacity = '0' }, 2000) }
  show()
  addEventListener('mousemove', () => { if (miniBar === bar) show() }, true)
  ipcRenderer.on('abyss-mini-through', (_ev, v: boolean) => { through.textContent = v ? 'Click-through on' : 'Click-through' })
})
document.addEventListener('fullscreenchange', raise) // the fullscreen player would otherwise cover the bar

// ---------- YouTube ads the filter lists miss (Shields) ----------
// The lists strip ad slots from YouTube's data, but some ads still arrive (newer insertion methods).
// While the player is in ad mode: mute it, jump to the ad's end (or play at 16× when the ad is stitched
// into the video stream, where jumping would skip the video too) and press Skip; then restore.
// An ad whose video was blocked never loads and the player waits in ad mode forever: after 3 s
// without progress, reload once (the next load almost always comes without an ad).
if (/(^|\.)youtube\.com$/.test(location.hostname) && window === window.top) {
  let saved: { muted: boolean; rate: number } | null = null
  let lastT = -1
  let stuckSince = 0
  let contentT = 0 // where the video itself was, so the reload resumes there
  let curVid = ''
  const recover = () => {
    const url = new URL(location.href)
    const key = 'abyss-yt-recover:' + (url.searchParams.get('v') || url.pathname)
    try {
      if (Date.now() - Number(sessionStorage.getItem(key) || 0) < 30000) return
      sessionStorage.setItem(key, String(Date.now()))
    } catch { return }
    if (contentT > 3) url.searchParams.set('t', Math.floor(contentT) + 's')
    location.replace(url.href)
  }
  const tick = () => {
    const player = document.getElementById('movie_player')
    const v = player?.querySelector('video') as HTMLVideoElement | null
    if (!player || !v) return
    const vid = new URLSearchParams(location.search).get('v') || location.pathname
    if (vid !== curVid) { curVid = vid; contentT = 0 }
    const ad = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')
    if (ad) {
      if (!saved) {
        saved = { muted: v.muted, rate: v.playbackRate }
        ipcRenderer.send('abyss-yt-ad')
      }
      v.muted = true
      if (v.paused) v.play().catch(() => {})
      if (v.currentTime !== lastT || !stuckSince) { lastT = v.currentTime; stuckSince = Date.now() }
      else if (Date.now() - stuckSince > 3000) { stuckSince = Date.now(); recover() }
      const d = v.duration
      if (isFinite(d) && d > 0 && d <= 180) { if (v.currentTime < d - 0.2) v.currentTime = d - 0.1 }
      else v.playbackRate = 16
      document.querySelectorAll<HTMLElement>('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-container button').forEach((b) => b.click())
    } else {
      if (v.currentTime > 0) contentT = v.currentTime
      if (!saved) return
      stuckSince = 0
      v.muted = saved.muted
      v.playbackRate = saved.rate === 16 ? 1 : saved.rate
      saved = null
    }
  }
  setInterval(tick, 250)
}
