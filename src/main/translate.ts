// Translate a page in place: its visible text is sent in chunks to the AI (cheapest model) and each piece is
// swapped back into the same spot, so the layout stays. A small badge shows progress and "Show original".
import type { WebContents } from 'electron'

// Runs in the page: collects the text nodes once and keeps the originals for "Show original".
const COLLECT = `(() => {
  if (window.__abyssTr) { window.__abyssTr.restore(); }
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT|OPTION|CODE|PRE|KBD|SAMP|SVG|MATH|ABYSS-TR)$/
  const nodes = [], texts = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => {
    const p = n.parentElement
    if (!p || SKIP.test(p.tagName) || p.closest('[contenteditable=""],[contenteditable=true],[translate=no],.notranslate')) return NodeFilter.FILTER_REJECT
    const t = n.nodeValue.trim()
    return t.length > 1 && /[\\p{L}]/u.test(t) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
  } })
  let total = 0
  for (let n = walk.nextNode(); n && nodes.length < 3000 && total < 120000; n = walk.nextNode()) { nodes.push(n); texts.push(n.nodeValue.trim()); total += n.nodeValue.length }
  const orig = nodes.map((n) => n.nodeValue)
  const host = document.createElement('abyss-tr')
  const root = host.attachShadow({ mode: 'closed' })
  root.innerHTML = '<style>.b{position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:12px;background:#0d1530;color:#d6e4ff;border:1px solid #22d3ee;font:13px "Segoe UI",system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45)}button{all:unset;cursor:pointer;color:#22d3ee;font-weight:600}button:hover{text-decoration:underline}</style><div class="b"><span class="t">Translating…</span><button class="o" hidden>Show original</button><button class="x">✕</button></div>'
  document.documentElement.appendChild(host)
  const label = root.querySelector('.t'), btn = root.querySelector('.o')
  let showing = 'translated', done = []
  const st = window.__abyssTr = {
    texts,
    apply(start, list) { list.forEach((t, i) => { const k = start + i, n = nodes[k]; if (!n) return; const o = orig[k]; done[k] = o.match(/^\\s*/)[0] + t + o.match(/\\s*$/)[0]; if (showing === 'translated') n.nodeValue = done[k] }) },
    progress(p, lang) { label.textContent = p >= 1 ? 'Translated to ' + lang : 'Translating to ' + lang + '… ' + Math.round(p * 100) + '%'; btn.hidden = p < 1 },
    fail(msg) { label.textContent = msg; btn.hidden = true },
    restore() { nodes.forEach((n, k) => { n.nodeValue = orig[k] }); host.remove(); delete window.__abyssTr }
  }
  btn.onclick = () => { showing = showing === 'translated' ? 'original' : 'translated'; nodes.forEach((n, k) => { n.nodeValue = showing === 'original' ? orig[k] : (done[k] ?? orig[k]) }); btn.textContent = showing === 'original' ? 'Show translation' : 'Show original' }
  root.querySelector('.x').onclick = () => st.restore()
  return texts
})()`

export async function translatePage(wc: WebContents, lang: string, translate: (texts: string[], lang: string) => Promise<string[]>): Promise<number> {
  const texts = (await wc.executeJavaScript(COLLECT, true)) as string[]
  if (!texts.length) { await wc.executeJavaScript(`window.__abyssTr?.fail('Nothing to translate here.')`, true).catch(() => {}); return 0 }
  // chunks of about 3,500 characters, in page order, so the top of the page is translated first
  const chunks: { start: number; list: string[] }[] = []
  let cur: string[] = [], size = 0, start = 0
  texts.forEach((t, i) => {
    if (size + t.length > 3500 && cur.length) { chunks.push({ start, list: cur }); cur = []; size = 0; start = i }
    cur.push(t); size += t.length
  })
  if (cur.length) chunks.push({ start, list: cur })
  let finished = 0
  const L = JSON.stringify(lang)
  const run = async (c: { start: number; list: string[] }) => {
    const out = await translate(c.list, lang)
    if (wc.isDestroyed()) return
    await wc.executeJavaScript(`window.__abyssTr && (window.__abyssTr.apply(${c.start}, ${JSON.stringify(out)}), window.__abyssTr.progress(${++finished / chunks.length}, ${L}))`, true)
  }
  await wc.executeJavaScript(`window.__abyssTr?.progress(0, ${L})`, true)
  try {
    for (let i = 0; i < chunks.length; i += 3) await Promise.all(chunks.slice(i, i + 3).map(run)) // three at a time
  } catch (e: any) {
    if (!wc.isDestroyed()) await wc.executeJavaScript(`window.__abyssTr?.fail(${JSON.stringify("Couldn't translate: " + String(e?.message ?? e).slice(0, 120))})`, true).catch(() => {})
    throw e
  }
  return texts.length
}
