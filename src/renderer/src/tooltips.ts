// Tooltips in the app's style instead of Windows' plain ones. Hovering anything with a title shows it,
// after a short wait, in the layer above the pages (main/layer.ts), so it is never hidden behind a page.
// The title moves to data-tip while hovered, which keeps the native tooltip from appearing too.
import { call } from './api'

const DELAY = 450
let timer: number | undefined
let shown: Element | null = null

function restore(el: Element | null) {
  if (el && el.hasAttribute('data-tip')) {
    if (!el.hasAttribute('title')) el.setAttribute('title', el.getAttribute('data-tip')!)
    el.removeAttribute('data-tip')
  }
}
function hide() {
  window.clearTimeout(timer)
  if (shown) { restore(shown); shown = null; call('tip', null).catch(() => {}) }
}

document.addEventListener('mouseover', (e) => {
  const el = (e.target as Element | null)?.closest?.('[title], [data-tip]')
  if (el === shown) return
  hide()
  if (!el) return
  const text = el.getAttribute('title') || el.getAttribute('data-tip') || ''
  if (!text.trim()) return
  el.setAttribute('data-tip', text)
  el.removeAttribute('title')
  shown = el
  timer = window.setTimeout(() => {
    if (shown !== el || !el.isConnected) return
    const r = el.getBoundingClientRect()
    call('tip', text, { x: r.left, y: r.top, width: r.width, height: r.height }).catch(() => {})
  }, DELAY)
}, true)
document.addEventListener('mousedown', hide, true)
document.addEventListener('keydown', hide, true)
document.addEventListener('wheel', hide, { capture: true, passive: true })
window.addEventListener('blur', hide)
document.addEventListener('mouseleave', hide)
