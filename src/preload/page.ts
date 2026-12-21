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

// ---------- AI on selected text: Explain / Translate / Rewrite / Ask AI ----------
// A small bar under the selection; the answer streams into a card in place. Only real clicks
// (isTrusted) reach the AI, so a page can't spend the user's API key by scripting the bar.
let aiOn: Promise<boolean> | null = null
let aiHost: HTMLElement | null = null
let aiReq = ''
const aiClose = () => {
  if (aiReq) ipcRenderer.send('abyss-ai-quick-stop', aiReq)
  aiReq = ''
  aiHost?.remove()
  aiHost = null
}
const AI_CSS = `<style>
  .b,.c{position:fixed;z-index:2147483647;font:13px "Segoe UI",system-ui,sans-serif;color:#d6e4ff;background:#0d1530;border:1px solid #2b3d6b;
        border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.45)}
  .b{display:flex;gap:2px;padding:3px}
  button{all:unset;cursor:pointer;padding:5px 9px;border-radius:7px;white-space:nowrap}
  button:hover{background:#1a2850}
  .s{color:#e879f9;padding:5px 4px 5px 7px}
  .c{width:360px;max-width:calc(100vw - 24px);padding:10px 12px;display:flex;flex-direction:column;gap:8px}
  .h{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#7f93bd;display:flex;justify-content:space-between}
  .t{white-space:pre-wrap;line-height:1.5;max-height:300px;overflow:auto;user-select:text;cursor:text}
  .e{color:#f87171}
  .f{display:flex;gap:6px;justify-content:flex-end}
  .f button{border:1px solid #2b3d6b}
  .f .p{border-color:#22d3ee;color:#22d3ee}
  .x{padding:0 4px}
</style>`

type AiSel = { text: string; rect: DOMRect; edit: { el: HTMLInputElement | HTMLTextAreaElement; start: number; end: number } | { range: Range } | null }

function readSelection(): AiSel | null {
  const ae = document.activeElement
  if ((ae instanceof HTMLTextAreaElement || (ae instanceof HTMLInputElement && /^(text|search|url|email)$/.test(ae.type))) && ae.selectionStart !== null && ae.selectionEnd !== null && ae.selectionEnd > ae.selectionStart) {
    const r = ae.getBoundingClientRect()
    return { text: ae.value.slice(ae.selectionStart, ae.selectionEnd), rect: new DOMRect(r.left, r.top, Math.min(r.width, 300), r.height), edit: { el: ae, start: ae.selectionStart, end: ae.selectionEnd } }
  }
  const sel = getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  const text = sel.toString()
  const node = range.commonAncestorContainer
  const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement | null
  return { text, rect: range.getBoundingClientRect(), edit: el?.isContentEditable ? { range: range.cloneRange() } : null }
}

function place(box: HTMLElement, rect: DOMRect) {
  const below = rect.bottom + 8 + 260 < innerHeight
  box.style.left = Math.max(8, Math.min(rect.left, innerWidth - box.offsetWidth - 8)) + 'px'
  box.style.top = (below ? rect.bottom + 8 : Math.max(8, rect.top - box.offsetHeight - 8)) + 'px'
}

async function aiOffer() {
  if (aiReq) return // an answer is on screen: leave it
  const s = readSelection()
  const text = s?.text.trim() ?? ''
  if (!s || text.length < 2 || text.length > 20000) return aiClose()
  if (!(await (aiOn ??= ipcRenderer.invoke('abyss-ai-quick-on').catch(() => false)))) return
  aiClose()
  const host = document.createElement('abyss-ai')
  const shadow = host.attachShadow({ mode: 'closed' })
  shadow.innerHTML = AI_CSS + `<div class="b"><span class="s">✦</span><button data-a="explain">Explain</button><button data-a="translate">Translate</button><button data-a="rewrite">Rewrite</button><button data-a="ask">Ask AI</button></div>`
  document.documentElement.appendChild(host)
  aiHost = host
  const bar = shadow.querySelector('.b') as HTMLElement
  place(bar, s.rect)
  bar.addEventListener('mousedown', (e) => e.preventDefault()) // keep the selection
  bar.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('button')?.dataset.a
    if (!a || !e.isTrusted) return
    if (a === 'ask') { ipcRenderer.send('abyss-ai-quick-ask', text); aiClose(); return }
    aiAnswer(shadow, bar, s, text, a)
  })
}

function aiAnswer(shadow: ShadowRoot, bar: HTMLElement, s: AiSel, text: string, action: string) {
  const title = { explain: 'Explain', translate: 'Translate', rewrite: 'Rewrite' }[action] ?? action
  const card = document.createElement('div')
  card.className = 'c'
  card.innerHTML = `<div class="h"><span>✦ ${title}</span><button class="x" title="Close">✕</button></div><div class="t">…</div><div class="f"></div>`
  bar.replaceWith(card)
  place(card, s.rect)
  const out = card.querySelector('.t') as HTMLElement
  const foot = card.querySelector('.f') as HTMLElement
  card.querySelector('.x')!.addEventListener('click', aiClose)
  const reqId = Math.random().toString(36).slice(2)
  aiReq = reqId
  let answer = ''
  const onDelta = (_e: unknown, id: string, d: string) => {
    if (id !== reqId) return
    answer += d
    out.textContent = answer.replace(/\*\*([^*]+)\*\*/g, '$1')
  }
  ipcRenderer.on('abyss-ai-quick-delta', onDelta)
  ipcRenderer.invoke('abyss-ai-quick', { reqId, action, text })
    .catch((err) => { out.className = 't e'; out.textContent = String(err?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
    .finally(() => {
      ipcRenderer.removeListener('abyss-ai-quick-delta', onDelta)
      if (aiReq !== reqId) return
      aiReq = '' // done: a new selection may replace the card now
      if (!answer) return
      const clean = answer.replace(/\*\*([^*]+)\*\*/g, '$1').trim()
      const btn = (label: string, fn: () => void, primary = false) => {
        const b = document.createElement('button')
        b.textContent = label
        if (primary) b.className = 'p'
        b.addEventListener('mousedown', (e) => e.preventDefault())
        b.addEventListener('click', (e) => { if (e.isTrusted) fn() })
        foot.appendChild(b)
      }
      btn('Copy', () => { navigator.clipboard.writeText(clean).catch(() => {}); foot.firstElementChild!.textContent = 'Copied' })
      if (s.edit && action !== 'explain') btn('Replace', () => { replaceSelection(s, clean); aiClose() }, true)
    })
}

function replaceSelection(s: AiSel, text: string) {
  if (!s.edit) return
  if ('el' in s.edit) {
    const { el, start, end } = s.edit
    el.focus()
    el.setRangeText(text, start, end, 'select')
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  const sel = getSelection()
  sel?.removeAllRanges()
  sel?.addRange(s.edit.range)
  document.execCommand('insertText', false, text) // keeps the editor's undo history
}

addEventListener('mouseup', (e) => {
  if (e.button !== 0 || (e.target as Element)?.closest?.('abyss-ai')) return
  setTimeout(aiOffer, 10)
}, true)
addEventListener('keyup', (e) => { if (e.shiftKey && /^(Arrow|Home|End)/.test(e.key)) setTimeout(aiOffer, 10) }, true)
addEventListener('mousedown', (e) => { if (aiHost && !(e.target as Element)?.closest?.('abyss-ai')) aiClose() }, true)
addEventListener('keydown', (e) => { if (e.key === 'Escape') aiClose() }, true)
addEventListener('scroll', () => { if (aiHost && !aiReq) aiClose() }, true)

// ---------- mouse gestures: hold the right button and draw ----------
// ← back · → forward · ↓ new tab · ↑ reopen closed tab · ↓→ close tab · ↑↓ reload.
// A trail follows the mouse; a gesture cancels the right-click menu, a plain right-click still opens it.
let gOn: Promise<boolean> | null = null
let gesture: { pts: [number, number][]; cv: HTMLCanvasElement | null; host: HTMLElement | null } | null = null
let swallowMenu = false
let gEnabled: boolean | null = null // null until the first answer from the browser

function gestureDirs(pts: [number, number][]): string {
  const STEP = 30
  let dirs = ''
  let [ax, ay] = pts[0]
  for (const [x, y] of pts) {
    const dx = x - ax, dy = y - ay
    if (Math.abs(dx) < STEP && Math.abs(dy) < STEP) continue
    const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U')
    if (dirs[dirs.length - 1] !== d) dirs += d
    ax = x; ay = y
  }
  return dirs.slice(0, 3)
}
function gestureEnd() {
  gesture?.host?.remove()
  gesture = null
}
addEventListener('mousedown', (e) => {
  if (e.button !== 2 || !e.isTrusted) return
  gOn ??= ipcRenderer.invoke('abyss-gestures-on').catch(() => false).then((v: boolean) => (gEnabled = !!v))
  if (gEnabled === false) return // switched off in Settings
  gesture = { pts: [[e.clientX, e.clientY]], cv: null, host: null }
}, true)
addEventListener('mousemove', (e) => {
  if (!gesture) return
  if (!(e.buttons & 2)) return gestureEnd()
  gesture.pts.push([e.clientX, e.clientY])
  const [x0, y0] = gesture.pts[0]
  if (!gesture.cv && Math.hypot(e.clientX - x0, e.clientY - y0) > 12) {
    const host = document.createElement('abyss-gesture')
    const root = host.attachShadow({ mode: 'closed' })
    const cv = document.createElement('canvas')
    cv.width = innerWidth; cv.height = innerHeight
    cv.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none'
    root.appendChild(cv)
    document.documentElement.appendChild(host)
    gesture.cv = cv; gesture.host = host
  }
  const cv = gesture.cv
  if (!cv) return
  const g = cv.getContext('2d')!
  g.clearRect(0, 0, cv.width, cv.height)
  g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round'
  g.strokeStyle = 'rgba(34, 211, 238, .85)'
  g.shadowColor = 'rgba(34, 211, 238, .6)'; g.shadowBlur = 10
  g.beginPath()
  gesture.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.stroke()
}, true)
addEventListener('mouseup', async (e) => {
  if (e.button !== 2 || !gesture) return
  const dirs = gesture.cv ? gestureDirs(gesture.pts) : ''
  gestureEnd()
  if (!dirs) return
  swallowMenu = true // the menu event comes right after mouseup
  setTimeout(() => { swallowMenu = false }, 400)
  if (await gOn) ipcRenderer.send('abyss-gesture', dirs)
}, true)
addEventListener('contextmenu', (e) => { if (swallowMenu) { e.preventDefault(); e.stopImmediatePropagation(); swallowMenu = false } }, true)
