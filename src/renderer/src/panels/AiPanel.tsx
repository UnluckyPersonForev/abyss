// AI side panel: screenshot of the tab (Ctrl+Shift+A) + a question → streamed answer, page stays open.
import { ReactNode, useEffect, useRef, useState } from 'react'
import { call, on } from '../api'
import { sfx } from '../sounds'
import { Icon } from '../components/Icon'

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

  const send = async (text = q) => {
    if (busy || (!text.trim() && !attach?.image)) return
    sfx.click()
    const image = attach?.image
    setMsgs((m) => [...m, { role: 'user', text: text.trim() || 'What is on this screen?', image }, { role: 'ai', text: '' }])
    setQ('')
    setBusy(true)
    try {
      await call('aiAsk', { text, image, page: attach?.page })
      setAttach(null)
    } catch (e: any) {
      const msg = String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      setMsgs((m) => [...m.filter((x, i) => !(i === m.length - 1 && x.role === 'ai' && !x.text)), { role: 'ai', text: msg, error: true }])
    }
    setBusy(false)
  }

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
