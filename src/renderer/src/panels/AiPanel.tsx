// AI side panel: screenshot of the tab (Ctrl+Shift+A) + a question → streamed answer, page stays open.
// The same chat also opens as a full page (abyss://ai). Images, PDFs and text files can be pasted, dropped or picked.
import { ReactNode, useEffect, useRef, useState } from 'react'
import { call, on } from '../api'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import Dropdown from '../components/Dropdown'
import { readActiveTab } from '../readAloud'
import { fromSpec, openThemeStudio, resolveSpecBg, type ThemeSpec } from '../themes'

type Doc = { title: string; url: string; text: string; kind?: 'page' | 'video transcript' | 'file'; how?: string; hasCaptions?: boolean }
const errMsg = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export interface AiMsg { role: 'user' | 'ai'; text: string; image?: string; images?: string[]; files?: string[]; page?: string; error?: boolean; note?: boolean }
type AiFile = { name: string; kind: 'image' | 'pdf' | 'text'; url: string; text?: string }

const TEXT_EXT = /\.(txt|md|csv|tsv|json|xml|html?|css|js|jsx|ts|tsx|py|c|cpp|h|cs|java|go|rs|rb|php|sh|ps1|bat|ya?ml|toml|ini|log|sql)$/i
const readAs = (f: Blob, how: 'url' | 'text') => new Promise<string>((ok, bad) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result))
  r.onerror = () => bad(r.error)
  if (how === 'url') r.readAsDataURL(f)
  else r.readAsText(f)
})
// Big photos are shrunk to 2000 px on the long side so they stay under the API's image size limit;
// formats the APIs don't take (bmp, avif, …) are redrawn as JPEG.
async function toJpegIfNeeded(url: string, force: boolean): Promise<string> {
  const img = new Image()
  img.src = url
  await img.decode()
  const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight))
  if (!force && k === 1 && url.length < 3.5e6) return url
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * k)
  c.height = Math.round(img.naturalHeight * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.88)
}
async function toAiFile(f: File): Promise<AiFile> {
  if (f.type.startsWith('image/')) {
    const ok = /^image\/(png|jpeg|gif|webp)$/.test(f.type)
    return { name: f.name || 'Pasted image', kind: 'image', url: await toJpegIfNeeded(await readAs(f, 'url'), !ok) }
  }
  if (f.type === 'application/pdf') {
    if (f.size > 30e6) throw new Error(f.name + ' is over 30 MB.')
    return { name: f.name, kind: 'pdf', url: await readAs(f, 'url') }
  }
  if (f.type.startsWith('text/') || f.type === 'application/json' || TEXT_EXT.test(f.name)) {
    if (f.size > 2e6) throw new Error(f.name + ' is over 2 MB of text.')
    return { name: f.name, kind: 'text', url: '', text: await readAs(f, 'text') }
  }
  throw new Error(`${f.name}: the AI reads images, PDFs and text files.`)
}
export interface AiAttach { image?: string; text?: string; page?: { title: string; url: string }; error?: string }
interface AiState { provider: 'claude' | 'gemini'; hasClaude: boolean; hasGemini: boolean; model: string; claudeModel: string; effort: string; chatCost: number; busy: boolean }
const MODELS = [['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-haiku-4-5-20251001', 'Haiku 4.5']]
const MODEL_HINT: Record<string, string> = { 'claude-opus-5-5': 'smartest', 'claude-sonnet-5-5': 'fast and smart', 'claude-haiku-4-5-20251001': 'fastest, cheapest' }
const EFFORTS = [['low', 'Low effort', 'quick answers, cheapest'], ['medium', 'Medium effort', 'good for most things'], ['high', 'High effort', 'thinks longer on hard tasks'], ['xhigh', 'Extra high effort', 'hardest problems'], ['max', 'Max effort', 'thinks as long as it needs, costs most']]

const QUICK = ['Explain this', 'Summarize this page', 'Translate to English', 'Solve / answer this', 'What should I click?']

type GTab = { id: number; title: string; url: string }
const gKind = (url: string) => /docs\.google\.com\/(document|presentation|spreadsheets)\//.exec(url)?.[1]
const gLabel = (url: string) => ({ presentation: 'slides', document: 'doc', spreadsheets: 'sheet' } as Record<string, string>)[gKind(url) ?? ''] ?? 'file'

const PAGE_KEY = 'abyss.ai.usePage'
const loadUsePage = () => { try { return localStorage.getItem(PAGE_KEY) !== '0' } catch { return true } }

export default function AiPanel({ msgs, setMsgs, attach, setAttach, full, onExpand, gTabs = [], pageTab, confirm, onConfirm, canvasTab }: {
  msgs: AiMsg[]; setMsgs: (f: (m: AiMsg[]) => AiMsg[]) => void
  attach: AiAttach | null; setAttach: (a: AiAttach | null) => void
  full?: boolean // shown as the abyss://ai page instead of the side panel
  onExpand?: () => void
  gTabs?: GTab[] // Google Docs / Slides / Sheets tabs the AI can read whole (side panel: just the active one)
  pageTab?: GTab // side panel: the web page in the active tab, sent with the question
  confirm?: { id: number; question: string } | null // agent asks before a risky click
  onConfirm?: (ok: boolean) => void
  canvasTab?: GTab // an open Canvas (school) tab: the active one in the side panel
}) {
  // The page goes with the first question asked on it; later questions on the same page use the chat history.
  const [usePage, setUsePage] = useState(loadUsePage)
  const sentPage = useRef('')
  const toggleUsePage = () => { const v = !usePage; setUsePage(v); try { localStorage.setItem(PAGE_KEY, v ? '1' : '0') } catch { /* private window */ } }
  const [chatsKey, setChatsKey] = useState(0) // bumps the chat list after a save
  const [current, setCurrent] = useState('')
  const dirty = useRef(false)

  const [st, setSt] = useState<AiState | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  // Save the chat once each answer is complete.
  useEffect(() => {
    if (busy || !dirty.current || !msgs.length) return
    dirty.current = false
    call<string>('aiSaveChat', msgs).then((id) => { setCurrent(id); setChatsKey((k) => k + 1) }).catch(() => {})
  }, [busy, msgs])
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<AiFile[]>([])
  const [fileErr, setFileErr] = useState('')
  const [dragging, setDragging] = useState(false)

  const addFiles = async (fl: File[]) => {
    setFileErr('')
    for (const f of fl) {
      try {
        const a = await toAiFile(f)
        setFiles((l) => [...l, a])
      } catch (e) { setFileErr(errMsg(e)) }
    }
    input.current?.focus()
  }
  const onPaste = (e: React.ClipboardEvent) => {
    const fl = Array.from(e.clipboardData.files)
    if (!fl.length) return
    e.preventDefault()
    addFiles(fl)
  }
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const fl = Array.from(e.dataTransfer.files)
    if (fl.length) return addFiles(fl)
    // An image dragged out of a web page arrives as its address: fetch it in the main process.
    const html = e.dataTransfer.getData('text/html')
    const src = /<img[^>]+src="([^"]+)"/i.exec(html)?.[1]?.replace(/&amp;/g, '&') || e.dataTransfer.getData('text/uri-list').split('\n')[0].trim()
    if (!src) return
    setFileErr('')
    try {
      const url = src.startsWith('data:image/') ? src : await call<string>('aiFetchImage', src)
      const name = src.startsWith('data:') ? 'Dropped image' : decodeURIComponent(src.split('?')[0].split('/').pop() || 'Image')
      setFiles((l) => [...l, { name, kind: 'image', url }])
    } catch (err) { setFileErr(errMsg(err)) }
  }
  // A file dropped anywhere else must not navigate the browser window to it.
  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop) }
  }, [])

  useEffect(() => { call<AiState>('aiState').then((s) => { setSt(s); if (s.busy) { setBusy(true); dirty.current = true } }) }, [])
  // A task started on the full AI page carries on here when the agent switches tabs.
  useEffect(() => {
    return on('ai-busy', (b: boolean) => { setBusy(b); if (b) dirty.current = true })
  }, [])
  useEffect(() => {
    if (attach?.text) { setQ((v) => (v ? v + '\n' : '') + '"' + attach.text + '"\n'); setAttach({ ...attach, text: undefined }) }
    input.current?.focus()
  }, [attach])
  useEffect(() => {
    return on('ai-delta', (t: string) => setMsgs((m) => {
      const last = m[m.length - 1]
      return last?.role === 'ai' ? [...m.slice(0, -1), { ...last, text: last.text + t }] : [...m, { role: 'ai', text: t }]
    }))
  }, [])
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [msgs])

  const [picking, setPicking] = useState<{ id: number; title: string; on: boolean }[] | null>(null)
  const [tool, setTool] = useState('')

  const send = async (text = q, extra?: { docs: Doc[]; label: string; video?: string }) => {
    if (busy && !extra) {
      // while it works, a message is an extra instruction for the task in progress
      if (!text.trim()) return
      const ok = await call<boolean>('aiNote', text.trim()).catch(() => false)
      // the note goes in where the chat is now; an empty "typing" bubble moves below it
      if (ok) {
        sfx.click()
        setMsgs((m) => [...m.filter((x, i) => !(i === m.length - 1 && x.role === 'ai' && !x.text)), { role: 'user', text: text.trim(), note: true }, { role: 'ai', text: '' }])
        setQ('')
      }
      return
    }
    if (busy || (!text.trim() && !attach?.image && !files.length && !extra)) return
    sfx.click()
    const image = extra ? undefined : attach?.image
    const sent = extra ? [] : files
    const att = sent.filter((f) => f.kind !== 'text').map((f) => f.url)
    const fileDocs: Doc[] = sent.filter((f) => f.kind === 'text').map((f) => ({ title: f.name, url: 'file:' + f.name, text: f.text ?? '', kind: 'file' }))
    if (!text.trim() && !image && sent.length) text = 'Look at what I attached and tell me what matters in it.'
    const withPage = !full && !extra && !image && usePage && !!pageTab && pageTab.url !== sentPage.current
    setMsgs((m) => [...m, {
      role: 'user', text: extra?.label ?? (text.trim() || 'What is on this screen?'), image, page: withPage ? pageTab!.title : undefined,
      images: sent.filter((f) => f.kind === 'image').map((f) => f.url),
      files: sent.filter((f) => f.kind !== 'image').map((f) => f.name)
    }, { role: 'ai', text: '' }])
    setQ('')
    setFiles([])
    setBusy(true)
    dirty.current = true
    try {
      if (withPage) {
        try {
          if (gKind(pageTab!.url)) { // the whole Google file, not just what is on screen
            const g = await call<{ title: string; text?: string; pdf?: string }>('aiGoogleFile', pageTab!.id)
            if (g.pdf) att.push(g.pdf)
            else fileDocs.push({ title: g.title, url: pageTab!.url, text: g.text ?? '' })
          } else fileDocs.push(await call<Doc>('pageContent', pageTab!.id))
          sentPage.current = pageTab!.url
        } catch { /* answer without the page */ }
      }
      await call('aiAsk', { text, image, att, page: extra ? undefined : attach?.page, docs: [...(extra?.docs ?? []), ...fileDocs], video: extra?.video })
      if (!extra) setAttach(null)
    } catch (e: any) {
      const msg = String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      setMsgs((m) => [...m.filter((x, i) => !(i === m.length - 1 && x.role === 'ai' && !x.text)), { role: 'ai', text: msg, error: true }])
    }
    setBusy(false)
  }

  // One-click tools: fetch the content in the main process, then ask.
  const runTool = async (name: string, fn: () => Promise<void>) => {
    if (busy) return
    setTool(name)
    try { await fn() } catch (e) { setMsgs((m) => [...m, { role: 'ai', text: errMsg(e), error: true }]) }
    setTool('')
  }
  const summarizePage = () => runTool('page', async () => {
    const d = await call<Doc>('pageContent')
    await send('Summarize this page for me: the main point first, then the key details as a short list.', { docs: [d], label: 'Summarize this page: ' + d.title })
  })
  const summarizeVideo = () => runTool('video', async () => {
    const d = await call<Doc>('videoContent')
    const ask = 'Summarize this video: what it is about in one or two sentences, then the key points in order, with timestamps where you can.'
    if (st?.provider === 'gemini') {
      // Gemini watches the video itself from the link
      await send(ask, { docs: d.how === 'description' ? [] : [d], label: 'Summarize this video: ' + d.title, video: d.url })
      return
    }
    if (d.how === 'description') {
      setMsgs((m) => [...m, { role: 'ai', text: '_This video has no transcript, so the summary comes from its title and description only. Switch to **Gemini** to have the video itself watched._' }])
      if (!d.text) throw new Error('This video has no description either.')
    }
    await send(ask + (d.how === 'description' ? ' Only the title and description are available, so say so and keep it short.' : ''), { docs: [d], label: 'Summarize this video: ' + d.title })
  })
  const startCompare = () => runTool('compare', async () => {
    const tabs = await call<{ id: number; title: string }[]>('tabsForCompare')
    if (tabs.length < 2) throw new Error('Open at least two web pages in this Space to compare them.')
    setPicking(tabs.map((t, i) => ({ id: t.id, title: t.title, on: i < 3 })))
  })
  const runCompare = () => runTool('compare', async () => {
    const ids = (picking ?? []).filter((t) => t.on).map((t) => t.id)
    setPicking(null)
    if (ids.length < 2) throw new Error('Pick at least two tabs.')
    const docs = await call<Doc[]>('compareContent', ids)
    await send('Compare these pages. Start with a one-line verdict, then a short table of the differences that matter, then which one fits which need.', { docs, label: 'Compare ' + docs.length + ' tabs: ' + docs.map((d) => d.title).join(' · ') })
  })
  const readAloud = () => runTool('read', () => readActiveTab())
  // Canvas (school): the data comes from Canvas's own API, signed in as the Canvas tab.
  const canvasDue = () => runTool('cdue', async () => {
    const t = await call<string>('canvasDue', canvasTab?.id)
    await send("Here is my Canvas to-do list. Make me a plan: first anything overdue or missing, then what is due day by day with a rough time for each, and finish with what I should do today.",
      { docs: [{ title: 'Canvas to-do', url: canvasTab?.url ?? '', text: t }], label: "Canvas: what's due" })
  })
  const canvasGrades = () => runTool('cgrades', async () => {
    const t = await call<string>('canvasGrades', canvasTab?.id)
    await send('Here are my Canvas grades and missing work. List each course with its grade, point out the courses that need attention, and which missing assignments would raise my grade the most if I hand them in.',
      { docs: [{ title: 'Canvas grades', url: canvasTab?.url ?? '', text: t }], label: 'Canvas: my grades' })
  })
  const canvasAssignment = () => runTool('cassign', async () => {
    const a = await call<{ title: string; text: string }>('canvasAssignment', canvasTab!.id)
    await send('Explain this assignment in plain words: what exactly I have to hand in, how it is graded (go through the rubric), when it is due, and a step-by-step plan with rough times.',
      { docs: [{ title: a.title, url: canvasTab!.url, text: a.text }], label: 'Explain assignment: ' + a.title })
  })
  const onAssignment = !!canvasTab && /\/courses\/\d+\/assignments\/\d+/.test(canvasTab.url)

  // Whole Google file as an attachment: every slide / page without scrolling through it.
  const attachGoogle = (t: GTab) => runTool('g' + t.id, async () => {
    const g = await call<{ title: string; text?: string; pdf?: string; what: string }>('aiGoogleFile', t.id)
    const name = g.title + (g.pdf ? '.pdf' : '.txt')
    setFiles((l) => [...l.filter((f) => f.name !== name), g.pdf ? { name, kind: 'pdf', url: g.pdf } : { name, kind: 'text', url: '', text: g.text }])
    setFileErr('')
    input.current?.focus()
  })

  const newChat = () => { call('aiReset'); setMsgs(() => []); setAttach(null); setFiles([]); sentPage.current = ''; setCurrent('') }
  const openChat = async (id: string) => {
    if (busy) return
    const r = await call<{ msgs: AiMsg[]; state: AiState; current: string }>('aiOpenChat', id)
    setMsgs(() => r.msgs); setSt(r.state); setCurrent(r.current); setAttach(null); setFiles([]); sentPage.current = ''
  }

  if (!st) return null
  const hasKey = st.provider === 'claude' ? st.hasClaude : st.hasGemini

  const body = (
    <div className={'ai-panel' + (full ? ' full' : '')} onPaste={onPaste} onDrop={onDrop}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false) }}>
      <h2><Icon name="spark" /> AI
        {onExpand && <button className="icon-btn ai-expand" title="Open AI as a full page" onClick={onExpand}><Icon name="popout" size={15} /></button>}
      </h2>
      {dragging && <div className="ai-drop"><Icon name="clip" size={26} /><b>Drop to attach</b><span>Images, PDFs and text files</span></div>}
      <div className="ai-provider">
        {(['claude', 'gemini'] as const).map((p) => (
          <button key={p} className={st.provider === p ? 'on' : ''} onClick={() => call<AiState>('aiSetProvider', p).then((s) => { setSt(s); setMsgs(() => []); sentPage.current = ''; setCurrent('') })}>
            {p === 'claude' ? 'Claude' : 'Gemini (free)'}
          </button>
        ))}
      </div>

      {!hasKey ? (
        <KeySetup st={st} onDone={setSt} />
      ) : (
        <>
          <div className="ai-list" ref={list}>
            {!msgs.length && (
              <div className="ai-empty">
                {full ? (
                  <>
                    <p>Ask anything. Paste (<kbd>Ctrl</kbd> + <kbd>V</kbd>) or drop images, PDFs and text files here.</p>
                    <p className="muted">Drag an image straight out of another tab, or attach several files at once.</p>
                    <button className="btn" onClick={() => picker.current?.click()}><Icon name="clip" /> Attach files</button>
                  </>
                ) : (
                  <>
                    <p>Press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd> on any page to send a screenshot of it here, then ask about it.</p>
                    <p className="muted">Paste or drop an image here, or right-click an image or selected text → <b>Ask AI</b>.</p>
                    <button className="btn" onClick={() => call('aiCapture')}><Icon name="camera" /> Screenshot this tab</button>
                  </>
                )}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={'ai-msg ' + m.role + (m.error ? ' error' : '') + (m.note ? ' note' : '')}>
                {m.note && <small className="ai-note-tag">Added while it was working</small>}
                {m.image && <img src={m.image} alt="Screenshot sent to the AI" />}
                {!!m.images?.length && <div className="ai-imgs">{m.images.map((u, j) => <img key={j} src={u} alt="Image sent to the AI" />)}</div>}
                {m.page && <div className="ai-chips"><span><Icon name="globe" size={12} />{m.page}</span></div>}
                {!!m.files?.length && <div className="ai-chips">{m.files.map((n, j) => <span key={j}><Icon name="doc" size={12} />{n}</span>)}</div>}
                {m.role === 'ai' && !m.text ? <span className="ai-typing"><i /><i /><i /></span> : <Rich text={m.text} />}
              </div>
            ))}
          </div>

          {attach?.error && <p className="error">{attach.error}</p>}
          {attach?.image && (
            <div className="ai-attach">
              <img src={attach.image} alt="" />
              <span>{attach.page?.title ?? 'Image'}</span>
              <button className="icon-btn" title="Remove screenshot" onClick={() => setAttach(null)}><Icon name="x" size={14} /></button>
            </div>
          )}
          {fileErr && <p className="error">{fileErr}</p>}
          {files.length > 0 && (
            <div className="ai-files">
              {files.map((f, i) => (
                <div key={i} className="ai-file" title={f.name}>
                  {f.kind === 'image' ? <img src={f.url} alt="" /> : <span className="ai-file-ico"><Icon name="doc" size={18} /><small>{f.kind === 'pdf' ? 'PDF' : 'TXT'}</small></span>}
                  <button title="Remove" onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}><Icon name="x" size={11} /></button>
                </div>
              ))}
            </div>
          )}
          {attach?.image && (
            <div className="ai-quick">
              {QUICK.map((t) => <button key={t} onClick={() => send(t)} disabled={busy}>{t}</button>)}
            </div>
          )}
          {picking && (
            <div className="ai-pick">
              <b>Compare which tabs? (2–5)</b>
              {picking.map((t) => (
                <label key={t.id}><input type="checkbox" checked={t.on} onChange={(e) => setPicking(picking.map((x) => (x.id === t.id ? { ...x, on: e.target.checked } : x)))} /> {t.title}</label>
              ))}
              <div className="sc-actions"><button className="btn" onClick={() => setPicking(null)}>Cancel</button><button className="btn primary" onClick={runCompare}>Compare</button></div>
            </div>
          )}
          {canvasTab && (
            <div className="ai-canvas">
              <span className="ai-canvas-h"><Icon name="doc" size={12} /> Canvas</span>
              <div>
                <button onClick={canvasDue} disabled={busy || !!tool}>{tool === 'cdue' ? 'Checking…' : "What's due"}</button>
                <button onClick={canvasGrades} disabled={busy || !!tool}>{tool === 'cgrades' ? 'Checking…' : 'My grades'}</button>
                {onAssignment && <button onClick={canvasAssignment} disabled={busy || !!tool}>{tool === 'cassign' ? 'Reading…' : 'Explain this assignment'}</button>}
              </div>
            </div>
          )}
          {gTabs.length > 0 && (
            <div className="ai-google">
              {gTabs.map((t) => (
                <button key={t.id} onClick={() => attachGoogle(t)} disabled={busy || !!tool} title={'Give the AI the whole ' + gLabel(t.url) + ': ' + t.title}>
                  <Icon name="doc" size={14} />
                  <span>{tool === 'g' + t.id ? 'Downloading…' : `Attach whole ${gLabel(t.url)}${full ? ': ' + t.title.replace(/ - Google (Docs|Slides|Sheets)$/, '') : ''}`}</span>
                </button>
              ))}
            </div>
          )}
          <div className={'ai-tools' + (full ? ' full' : '')}>
            {!full && <button onClick={summarizePage} disabled={busy || !!tool} title="Summarize the page in this tab"><Icon name="doc" size={14} />{tool === 'page' ? 'Reading…' : 'Summarize page'}</button>}
            {!full && <button onClick={summarizeVideo} disabled={busy || !!tool} title="Summarize the YouTube video in this tab from its transcript"><Icon name="play" size={14} />{tool === 'video' ? 'Getting transcript…' : 'Summarize video'}</button>}
            <button onClick={startCompare} disabled={busy || !!tool} title="Compare 2–5 open tabs"><Icon name="columns" size={14} />{tool === 'compare' ? 'Loading tabs…' : 'Compare tabs'}</button>
            {!full && <button onClick={readAloud} disabled={!!tool} title="Read this page aloud (Windows voices, free)"><Icon name="sound" size={14} />Read aloud</button>}
          </div>
          {confirm && (
            <div className="ai-confirm">
              <b>The AI wants to: {confirm.question}</b>
              <div className="sc-actions">
                <button className="btn" onClick={() => onConfirm?.(false)}>Don't allow</button>
                <button className="btn primary" onClick={() => onConfirm?.(true)}>Allow</button>
              </div>
            </div>
          )}
          {!full && pageTab && !attach?.image && (
            <button className={'ai-pagechip' + (usePage ? ' on' : '')} onClick={toggleUsePage}
              title={usePage ? 'Your question includes this page (click to stop)' : 'Click to include this page with your question'}>
              <Icon name={usePage ? 'check' : 'globe'} size={12} />
              <span>{usePage ? 'Reading this page' : 'Page not included'}: <b>{pageTab.title}</b></span>
            </button>
          )}
          {q.startsWith('/') && !q.includes(' ') && <SkillHint q={q} pick={(n) => { setQ('/' + n + ' '); input.current?.focus() }} />}
          <div className="ai-input">
            {!full && <button className="icon-btn" title="Screenshot this tab (Ctrl+Shift+A)" onClick={() => call('aiCapture')}><Icon name="camera" /></button>}
            <button className="icon-btn" title="Attach images, PDFs or text files (you can also paste or drop them)" onClick={() => picker.current?.click()}><Icon name="clip" /></button>
            <input ref={picker} type="file" multiple hidden accept="image/*,application/pdf,text/*,.md,.csv,.json,.log,.py,.js,.ts,.yaml,.yml,.xml"
              onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
            <textarea
              ref={input}
              rows={1}
              value={q}
              placeholder={busy ? 'Add to what it is doing…' : attach?.image ? 'Ask about the screenshot…' : files.length ? 'Ask about the attached files…' : 'Ask or tell it what to do…'}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            />
            {busy && <button className="icon-btn" title="Stop" onClick={() => call('aiStop')}><Icon name="stop" /></button>}
            <button className="icon-btn send" title={busy ? 'Add to what it is doing (Enter)' : 'Send (Enter)'} onClick={() => send()}><Icon name="send" /></button>
          </div>
          <div className="ai-foot">
            {st.provider === 'claude' ? (
              <div className="ai-modelrow">
                <Dropdown value={st.claudeModel} title="Claude model" onChange={(v) => call<AiState>('aiSetModel', v).then(setSt)}
                  choices={MODELS.map(([id, label]) => ({ value: id, label, hint: MODEL_HINT[id] }))} />
                {!st.claudeModel.includes('haiku') && (
                  <Dropdown value={st.effort} title="How hard Claude thinks: higher is smarter on hard tasks but slower and costs more"
                    onChange={(v) => call<AiState>('aiSetEffort', v).then(setSt)}
                    choices={EFFORTS.map(([id, label, hint]) => ({ value: id, label, hint }))} />
                )}
              </div>
            ) : <span className="muted small">{st.model}</span>}
            {st.provider === 'claude' ? <Spend busy={busy} /> : <span className="muted small" title="Google's free tier: no charge, but a daily request limit">Free tier · no cost</span>}
            <button className="link small" onClick={newChat}>New chat</button>
            {onExpand && <button className="link small" title="Your saved chats, on the full AI page" onClick={onExpand}>Chats</button>}
            <button className="link small" onClick={() => call<AiState>('aiRemoveKey', st.provider).then(setSt)}>Remove key</button>
          </div>
        </>
      )}
    </div>
  )
  return full ? <div className="ai-full"><ChatList current={current} refresh={chatsKey} onOpen={openChat} onNew={newChat} busy={busy} />{body}</div> : body
}

type SpendInfo = { chat: number; today: number; month: number; all: number; byModel: Record<string, number>; resets: string; since: string }
const usd = (v: number) => (v > 0 && v < 0.001 ? '<$0.001' : '$' + v.toFixed(v < 1 ? 3 : 2))
const MODEL_NAME: Record<string, string> = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-4-5-20251001': 'Haiku 4.5' }
// What Claude has cost through Abyss: this chat and this month in the footer, more on click.
function Spend({ busy }: { busy: boolean }) {
  const [s, setS] = useState<SpendInfo | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => { if (!busy) call<SpendInfo>('aiSpend').then(setS) }, [busy])
  if (!s) return null
  const resets = new Date(s.resets).toLocaleDateString([], { month: 'short', day: 'numeric' })
  return (
    <span className="ai-spend">
      <button className="link small" title="What Claude has cost through Abyss" onClick={() => setOpen((v) => !v)}>{usd(s.chat)} chat · {usd(s.month)} month</button>
      {open && (
        <div className="ai-spend-pop" onMouseLeave={() => setOpen(false)}>
          <div><span>This chat</span><b>{usd(s.chat)}</b></div>
          <div><span>Today</span><b>{usd(s.today)}</b></div>
          <div><span>This month</span><b>{usd(s.month)}</b></div>
          <div><span>Since {new Date(s.since + 'T00:00').toLocaleDateString([], { month: 'short', day: 'numeric' })}</span><b>{usd(s.all)}</b></div>
          {Object.keys(s.byModel).length > 1 && Object.entries(s.byModel).map(([m, v]) => <div key={m} className="sub"><span>{MODEL_NAME[m] ?? m}</span><b>{usd(v)}</b></div>)}
          <p className="muted small">Your monthly spending limit resets on <b>{resets}</b>. Prepaid credits don't reset; they last until used.</p>
          <p className="muted small">Counts only what Abyss used. <button className="link small" onClick={() => call('newTab', 'https://platform.claude.com/settings/billing')}>See your balance</button></p>
        </div>
      )}
    </span>
  )
}

type ChatRow = { id: string; title: string; updated: number; provider: string; hit?: string }
const when = (t: number) => {
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

// Saved chats on the full AI page: newest first, searchable by any word in them.
function ChatList({ current, refresh, onOpen, onNew, busy }: { current: string; refresh: number; onOpen: (id: string) => void; onNew: () => void; busy: boolean }) {
  const [tab, setTab] = useState<'chats' | 'skills' | 'watches'>('chats')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<ChatRow[]>([])
  const [n, setN] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => call<{ current: string; chats: ChatRow[] }>('aiChats', q).then((r) => setRows(r.chats)), q ? 150 : 0)
    return () => clearTimeout(t)
  }, [q, refresh, n])
  return (
    <aside className="ai-history">
      <div className="ai-provider ai-histtabs">
        <button className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}>Chats</button>
        <button className={tab === 'skills' ? 'on' : ''} onClick={() => setTab('skills')}>Skills</button>
        <button className={tab === 'watches' ? 'on' : ''} onClick={() => setTab('watches')}>Watches</button>
      </div>
      {tab === 'watches' ? <Watches /> : tab === 'skills' ? <Skills refresh={refresh} /> : <>
      <button className="btn primary wide" onClick={onNew} disabled={busy}><Icon name="plus" size={14} /> New chat</button>
      <label className="ai-search"><Icon name="search" size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" /></label>
      <div className="ai-chats">
        {!rows.length && <p className="muted small">{q ? 'No chat mentions that.' : 'Your chats are saved here.'}</p>}
        {rows.map((c) => (
          <div key={c.id} role="button" tabIndex={0} className={'ai-chat' + (c.id === current ? ' on' : '')} onClick={() => onOpen(c.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(c.id)}>
            <b>{c.title}</b>
            <span>{c.hit ? '…' + c.hit + '…' : when(c.updated) + ' · ' + (c.provider === 'claude' ? 'Claude' : 'Gemini')}</span>
            <button title="Delete chat" onClick={(e) => { e.stopPropagation(); call('aiDeleteChat', c.id).then(() => { if (c.id === current) onNew(); setN((x) => x + 1) }) }}><Icon name="trash" size={13} /></button>
          </div>
        ))}
      </div>
      </>}
    </aside>
  )
}

type WatchRow = { id: string; url: string; title: string; condition: string; every: number; status: string; note?: string; lastCheck: number }
// Pages the AI is watching for the user ("tell me when this drops under $500").
function Watches() {
  const [rows, setRows] = useState<WatchRow[]>([])
  const [n, setN] = useState(0)
  useEffect(() => { call<WatchRow[]>('watchList').then(setRows); const t = setInterval(() => setN((x) => x + 1), 30000); return () => clearInterval(t) }, [n])
  const again = () => setN((x) => x + 1)
  const when = (t: number) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'not yet')
  return (
    <>
      <p className="muted small">Ask the AI to watch a page, e.g. “tell me when this drops under $500”. It checks while Abyss is open and only asks the AI when the page changes.</p>
      <div className="ai-chats">
        {!rows.length && <p className="muted small">Nothing watched yet.</p>}
        {rows.map((w) => (
          <div key={w.id} className={'ai-watch ' + w.status}>
            <b title={w.url} onClick={() => call('newTab', w.url)}>{w.title}</b>
            <span>{w.condition}</span>
            <small>{w.status === 'done' ? '✓ Happened: ' + (w.note ?? '') : w.status === 'paused' ? 'Paused' : `Every ${w.every} min · checked ${when(w.lastCheck)}${w.note ? ' · ' + w.note : ''}`}</small>
            <div className="ai-watch-act">
              {w.status !== 'done' && <button className="link small" onClick={() => call('watchPause', w.id, w.status !== 'paused').then(again)}>{w.status === 'paused' ? 'Resume' : 'Pause'}</button>}
              {w.status === 'watching' && <button className="link small" onClick={() => call('watchCheck', w.id).then(again)}>Check now</button>}
              <button className="link small" onClick={() => call('watchRemove', w.id).then(again)}>Remove</button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

type SkillRow = { name: string; description: string; instructions: string }
function SkillHint({ q, pick }: { q: string; pick: (name: string) => void }) {
  const [rows, setRows] = useState<SkillRow[]>([])
  useEffect(() => { call<SkillRow[]>('skillsList').then(setRows) }, [])
  const hits = rows.filter((s) => s.name.startsWith(q.slice(1).toLowerCase())).slice(0, 6)
  if (!hits.length) return null
  return (
    <div className="ai-skillhint">
      {hits.map((s) => <button key={s.name} onClick={() => pick(s.name)}><b>/{s.name}</b><span>{s.description}</span></button>)}
    </div>
  )
}
// Skills: instructions the AI saved (or you wrote) to reuse; run one by typing /name in the chat.
function Skills({ refresh }: { refresh: number }) {
  const [rows, setRows] = useState<SkillRow[]>([])
  const [open, setOpen] = useState<SkillRow | null>(null)
  const [n, setN] = useState(0)
  useEffect(() => { call<SkillRow[]>('skillsList').then(setRows) }, [refresh, n])
  const save = async () => {
    if (!open) return
    await call('skillSave', open.name, open.description, open.instructions)
    setOpen(null); setN((x) => x + 1)
  }
  if (open) return (
    <div className="ai-skill-edit">
      <input value={open.name} placeholder="name, e.g. weekly-canvas" onChange={(e) => setOpen({ ...open, name: e.target.value })} />
      <input value={open.description} placeholder="One line: what it does, when to use it" onChange={(e) => setOpen({ ...open, description: e.target.value })} />
      <textarea value={open.instructions} placeholder="The steps the AI should follow" onChange={(e) => setOpen({ ...open, instructions: e.target.value })} />
      <div className="sc-actions">
        <button className="btn" onClick={() => setOpen(null)}>Cancel</button>
        <button className="btn primary" disabled={!open.name.trim() || !open.instructions.trim()} onClick={save}>Save</button>
      </div>
    </div>
  )
  return (
    <>
      <button className="btn primary wide" onClick={() => setOpen({ name: '', description: '', instructions: '' })}><Icon name="plus" size={14} /> New skill</button>
      <p className="muted small">The AI saves skills when you teach it a way of doing something. Run one with <b>/name</b> in the chat.</p>
      <div className="ai-chats">
        {!rows.length && <p className="muted small">No skills yet. Try: “remember how to check my Canvas every Monday”.</p>}
        {rows.map((s) => (
          <div key={s.name} role="button" tabIndex={0} className="ai-chat" onClick={() => setOpen(s)} onKeyDown={(e) => e.key === 'Enter' && setOpen(s)}>
            <b>/{s.name}</b>
            <span>{s.description}</span>
            <button title="Delete skill" onClick={(e) => { e.stopPropagation(); call('skillDelete', s.name).then(() => setN((x) => x + 1)) }}><Icon name="trash" size={13} /></button>
          </div>
        ))}
      </div>
    </>
  )
}

function KeySetup({ st, onDone }: { st: AiState; onDone: (s: AiState) => void }) {
  const [key, setKey] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const claude = st.provider === 'claude'
  const save = async () => {
    setErr(''); setBusy(true)
    try { onDone(await call<AiState>('aiSetKey', st.provider, key)) } catch (e: any) { setErr(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) }
    setBusy(false)
  }
  return (
    <div className="ai-setup">
      {claude ? (
        <ol>
          <li>Open <b>console.anthropic.com</b> → <b>API keys</b> → <b>Create key</b>.</li>
          <li>Paste it below. It is stored encrypted on this PC only.</li>
          <li>About 1–2 cents per screenshot question (Claude Opus 5.5).</li>
        </ol>
      ) : (
        <ol>
          <li>Open <b>aistudio.google.com</b> → <b>Get API key</b> (free, no card).</li>
          <li>Paste it below. It is stored encrypted on this PC only.</li>
          <li>Free tier has a per-minute limit; Google may use free-tier chats to improve its models.</li>
        </ol>
      )}
      <label className="field">
        <span>{claude ? 'Anthropic API key' : 'Google AI Studio key'}</span>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={claude ? 'sk-ant-…' : 'AIza…'} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      <button className="btn primary wide" disabled={busy} onClick={save}>{busy ? 'Checking…' : 'Save key'}</button>
      {err && <p className="error">{err}</p>}
    </div>
  )
}

// Minimal, safe formatting for answers: paragraphs, lists, **bold**, `code`, ``` blocks.
function Rich({ text }: { text: string }) {
  const out: ReactNode[] = []
  const blocks = text.split(/```/)
  blocks.forEach((b, bi) => {
    if (bi % 2 && /^abyss-theme\b/.test(b)) { out.push(<ThemeCard key={'t' + bi} json={b.replace(/^abyss-theme\s*/, '')} />); return }
    if (bi % 2) { out.push(<pre key={'c' + bi}>{b.replace(/^\w*\n/, '')}</pre>); return }
    let listItems: ReactNode[] = []
    const flush = (k: string) => { if (listItems.length) { out.push(<ul key={k}>{listItems}</ul>); listItems = [] } }
    b.split('\n').forEach((line, li) => {
      const k = bi + '-' + li
      const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)/.exec(line)
      if (m) { listItems.push(<li key={k}>{inline(m[1])}</li>); return }
      flush('l' + k)
      if (/^#{1,4}\s/.test(line)) out.push(<p key={k} className="ai-h">{inline(line.replace(/^#+\s/, ''))}</p>)
      else if (line.trim()) out.push(<p key={k}>{inline(line)}</p>)
    })
    flush('end' + bi)
  })
  return <div className="rich">{out}</div>
}

// A theme the AI made in chat: swatches plus Apply / Edit. Same card, same id, so Apply twice doesn't duplicate it.
function ThemeCard({ json }: { json: string }) {
  const [done, setDone] = useState<boolean | null>(false)
  let spec: ThemeSpec | null = null
  try { spec = JSON.parse(json) } catch { /* still streaming */ }
  if (!spec?.colors) return <div className="ai-theme"><span className="muted small">Designing a theme…</span></div>
  let h = 0
  for (const ch of json) h = (h * 31 + ch.charCodeAt(0)) | 0
  const t = fromSpec(spec, 'custom-ai-' + (h >>> 0).toString(36))
  const v = t.vars
  return (
    <div className="ai-theme" style={{ background: v['--bg'], color: v['--text'], borderColor: v['--line'], fontFamily: v['--font'] }}>
      <div className="ai-theme-top">
        <span className="swatch" style={{ background: v['--grad'] }} />
        <b>{t.name}</b>
        <small style={{ color: v['--muted'] }}>{t.tagline}</small>
      </div>
      {spec.background && <small style={{ color: v['--muted'] }}>+ its own new-tab background{spec.background.svg ? ' (drawn by the AI)' : spec.background.image_url ? ' (a picture)' : ''}</small>}
      <div className="ai-theme-sw">
        {['--bg', '--bg-2', '--panel', '--panel-2', '--line', '--text', '--muted', '--accent', '--accent-2'].map((k) => <i key={k} title={k.slice(2)} style={{ background: v[k] }} />)}
      </div>
      <div className="ai-theme-act">
        <button className="btn primary" disabled={done === null} onClick={async () => {
          setDone(null) // downloading a background picture can take a moment
          const full = fromSpec(await resolveSpecBg(spec!), t.id)
          await call('themeSave', full, true)
          setDone(true)
        }}>{done ? 'Applied ✓' : done === null ? 'Applying…' : 'Apply'}</button>
        <button className="btn" onClick={() => openThemeStudio({ spec })}>Edit</button>
      </div>
    </div>
  )
}

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b>
      : part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code>
      : part.length > 2 && part.startsWith('_') && part.endsWith('_') ? <i key={i}>{part.slice(1, -1)}</i>
      : part
  )
}
