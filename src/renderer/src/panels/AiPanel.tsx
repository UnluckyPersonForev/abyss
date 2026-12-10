// AI side panel: screenshot of the tab (Ctrl+Shift+A) + a question → streamed answer, page stays open.
import { ReactNode, useEffect, useRef, useState } from 'react'
import { call, on } from '../api'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'
import { readActiveTab } from '../readAloud'

type Doc = { title: string; url: string; text: string; kind?: 'page' | 'video transcript'; how?: string; hasCaptions?: boolean }
const errMsg = (e: any) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export interface AiMsg { role: 'user' | 'ai'; text: string; image?: string; error?: boolean }
export interface AiAttach { image?: string; text?: string; page?: { title: string; url: string }; error?: string }
interface AiState { provider: 'claude' | 'gemini'; hasClaude: boolean; hasGemini: boolean; model: string; busy: boolean }

const QUICK = ['Explain this', 'Summarize this page', 'Translate to English', 'Solve / answer this', 'What should I click?']

export default function AiPanel({ msgs, setMsgs, attach, setAttach }: {
  msgs: AiMsg[]; setMsgs: (f: (m: AiMsg[]) => AiMsg[]) => void
  attach: AiAttach | null; setAttach: (a: AiAttach | null) => void
}) {
  const [st, setSt] = useState<AiState | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => { call<AiState>('aiState').then(setSt) }, [])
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
    if (busy || (!text.trim() && !attach?.image && !extra)) return
    sfx.click()
    const image = extra ? undefined : attach?.image
    setMsgs((m) => [...m, { role: 'user', text: extra?.label ?? (text.trim() || 'What is on this screen?'), image }, { role: 'ai', text: '' }])
    setQ('')
    setBusy(true)
    try {
      await call('aiAsk', { text, image, page: extra ? undefined : attach?.page, docs: extra?.docs, video: extra?.video })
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
      setMsgs((m) => [...m, { role: 'ai', text: '_YouTube no longer gives out transcripts automatically. For a full summary, open **…more → Show transcript** under the video and press Summarize video again — or switch to **Gemini**, which watches the video itself. Summarizing from the title and description for now._' }])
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

  if (!st) return null
  const hasKey = st.provider === 'claude' ? st.hasClaude : st.hasGemini

  return (
    <div className="ai-panel">
      <h2><Icon name="spark" /> AI</h2>
      <div className="ai-provider">
        {(['claude', 'gemini'] as const).map((p) => (
          <button key={p} className={st.provider === p ? 'on' : ''} onClick={() => call<AiState>('aiSetProvider', p).then((s) => { setSt(s); setMsgs(() => []) })}>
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
                <p>Press <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd> on any page to send a screenshot of it here, then ask about it.</p>
                <p className="muted">Or right-click an image or selected text → <b>Ask AI</b>. You can also just type.</p>
                <button className="btn" onClick={() => call('aiCapture')}><Icon name="camera" /> Screenshot this tab</button>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={'ai-msg ' + m.role + (m.error ? ' error' : '')}>
                {m.image && <img src={m.image} alt="Screenshot sent to the AI" />}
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
          <div className="ai-tools">
            <button onClick={summarizePage} disabled={busy || !!tool} title="Summarize the page in this tab"><Icon name="doc" size={14} />{tool === 'page' ? 'Reading…' : 'Summarize page'}</button>
            <button onClick={summarizeVideo} disabled={busy || !!tool} title="Summarize the YouTube video in this tab from its transcript"><Icon name="play" size={14} />{tool === 'video' ? 'Getting transcript…' : 'Summarize video'}</button>
            <button onClick={startCompare} disabled={busy || !!tool} title="Compare 2–5 open tabs"><Icon name="columns" size={14} />{tool === 'compare' ? 'Loading tabs…' : 'Compare tabs'}</button>
            <button onClick={readAloud} disabled={!!tool} title="Read this page aloud (Windows voices, free)"><Icon name="sound" size={14} />Read aloud</button>
          </div>
          <div className="ai-input">
            <button className="icon-btn" title="Screenshot this tab (Ctrl+Shift+A)" onClick={() => call('aiCapture')}><Icon name="camera" /></button>
            <textarea
              ref={input}
              rows={1}
              value={q}
              placeholder={attach?.image ? 'Ask about the screenshot…' : 'Ask anything…'}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            />
            {busy
              ? <button className="icon-btn" title="Stop" onClick={() => call('aiStop')}><Icon name="stop" /></button>
              : <button className="icon-btn send" title="Send (Enter)" onClick={() => send()}><Icon name="send" /></button>}
          </div>
          <div className="ai-foot">
            <span className="muted small">{st.model}</span>
            <button className="link small" onClick={() => { call('aiReset'); setMsgs(() => []); setAttach(null) }}>New chat</button>
            <button className="link small" onClick={() => call<AiState>('aiRemoveKey', st.provider).then(setSt)}>Remove key</button>
          </div>
        </>
      )}
    </div>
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

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b>
      : part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code>
      : part.length > 2 && part.startsWith('_') && part.endsWith('_') ? <i key={i}>{part.slice(1, -1)}</i>
      : part
  )
}
