// Built-in AI side panel. One chat at a time, one request per question, no tools.
// Providers: Claude (user's Anthropic API key) or Gemini (free Google AI Studio key).
// Keys are DPAPI-encrypted on this PC; the chat lives in memory only.
import Anthropic from '@anthropic-ai/sdk'
import { readSecret, writeSecret } from './store'

export type Provider = 'claude' | 'gemini'
interface Keys { provider: Provider; claude?: string; gemini?: string }
export interface AiState { provider: Provider; hasClaude: boolean; hasGemini: boolean; model: string; busy: boolean }

const CLAUDE_MODEL = 'claude-opus-5-5'
const SECRET = 'ai.key'

const SYSTEM = `You are the assistant built into the Abyss web browser, shown in a narrow side panel next to the page the user is looking at.
When the user attaches a screenshot, it shows exactly what is on their screen; the page title and address come with it.
Answer what they asked about what is visible, in the language they wrote in. Lead with the direct answer, then add a few short lines or a short list only if they help.
If part of the screenshot is too small or cut off to read, say which part instead of guessing.`

let keys: Keys = readSecret<Keys>(SECRET) ?? { provider: 'claude' }
let claudeHistory: Anthropic.Beta.BetaMessageParam[] = []
let geminiHistory: { role: 'user' | 'model'; parts: unknown[] }[] = []
let geminiModel = ''
let abort: (() => void) | null = null
let busy = false

export const aiState = (): AiState => ({
  provider: keys.provider,
  hasClaude: !!keys.claude,
  hasGemini: !!keys.gemini,
  model: keys.provider === 'claude' ? 'Claude Opus 5.5' : geminiModel ? prettyGemini(geminiModel) : 'Gemini (free)',
  busy
})

const prettyGemini = (m: string) => m.replace(/^models\//, '').replace(/-/g, ' ').replace(/\bgemini\b/i, 'Gemini')

export function setProvider(p: Provider): AiState {
  keys = { ...keys, provider: p }
  writeSecret(SECRET, keys)
  reset()
  return aiState()
}

export async function setKey(p: Provider, key: string): Promise<AiState> {
  key = key.trim()
  if (!key) throw new Error('Paste a key first.')
  if (p === 'claude') {
    if (!key.startsWith('sk-ant-')) throw new Error('An Anthropic API key starts with "sk-ant-". Create one at console.anthropic.com → API keys.')
    try {
      await new Anthropic({ apiKey: key }).models.retrieve(CLAUDE_MODEL)
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new Error('Anthropic did not accept that key.')
      if (e instanceof Anthropic.PermissionDeniedError) throw new Error('That key has no access to Claude Opus 5.5.')
      if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach Anthropic. Check your internet (or the VPN) and try again.")
      throw e
    }
  } else {
    geminiModel = await pickGeminiModel(key)
  }
  keys = { ...keys, provider: p, [p]: key }
  writeSecret(SECRET, keys)
  reset()
  return aiState()
}

export function removeKey(p: Provider): AiState {
  const next = { ...keys }
  delete next[p]
  keys = next
  writeSecret(SECRET, keys)
  reset()
  return aiState()
}

export function reset(): void {
  abort?.()
  claudeHistory = []
  geminiHistory = []
}

export function stop(): void {
  abort?.()
}

export interface Ask {
  text: string
  image?: string // data:image/jpeg;base64,...
  page?: { title: string; url: string }
  docs?: { title: string; url: string; text: string; kind?: 'page' | 'video transcript' }[] // pages/transcripts to work from
  video?: string // YouTube link: Gemini watches the video itself; Claude ignores it and uses docs
}

/** Streams the answer through onDelta. Resolves when the answer is complete. */
export async function ask(q: Ask, onDelta: (t: string) => void): Promise<void> {
  if (busy) throw new Error('Still answering the last question.')
  const key = keys[keys.provider]
  if (!key) throw new Error('Add an API key first.')
  // Documents go first, the question last (long-context prompts work best that way).
  const docs = (q.docs ?? []).map((d, n) =>
    `<document index="${n + 1}" kind="${d.kind ?? 'page'}">\n<title>${d.title}</title>\n<url>${d.url}</url>\n<text>\n${d.text}\n</text>\n</document>`).join('\n\n')
  const prompt = (docs ? docs + '\n\n' : '') +
    (q.page && q.image ? `Page: ${q.page.title}\nAddress: ${q.page.url}\n\n` : '') + (q.text.trim() || 'What is on this screen? Explain the important part.')
  const img = q.image ? /^data:(image\/\w+);base64,(.*)$/.exec(q.image) : null
  busy = true
  try {
    if (keys.provider === 'claude') await askClaude(key, prompt, img, onDelta)
    else await askGemini(key, prompt, img, onDelta, q.video)
  } finally {
    busy = false
    abort = null
  }
}

async function askClaude(apiKey: string, prompt: string, img: RegExpExecArray | null, onDelta: (t: string) => void) {
  const client = new Anthropic({ apiKey })
  const content: Anthropic.Beta.BetaContentBlockParam[] = []
  if (img) content.push({ type: 'image', source: { type: 'base64', media_type: img[1] as 'image/jpeg', data: img[2] } })
  content.push({ type: 'text', text: prompt })
  const user: Anthropic.Beta.BetaMessageParam = { role: 'user', content }
  const stream = client.beta.messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // a safety decline is retried on Anthropic's recommended fallback model
    output_config: { effort: 'medium' },
    system: SYSTEM,
    messages: [...claudeHistory, user]
  })
  abort = () => stream.abort()
  stream.on('text', (t) => onDelta(t))
  let final: Anthropic.Beta.BetaMessage
  try {
    final = await stream.finalMessage()
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) return
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Anthropic rejected the API key. Add it again in the AI panel.')
    if (e instanceof Anthropic.RateLimitError) throw new Error('Rate limited by Anthropic. Wait a moment and ask again.')
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach Anthropic. Check your internet and try again.")
    if (e instanceof Anthropic.APIError) throw new Error(`Anthropic error ${e.status}: ${e.message}`)
    throw e
  }
  if (final.stop_reason === 'refusal') {
    onDelta('\n\n_Claude declined to answer this one._')
    return // keep history unchanged: the refused turn is not part of the chat
  }
  // Append-only history, full content (thinking blocks included) so later turns stay valid.
  claudeHistory.push(user, { role: 'assistant', content: final.content })
  if (final.stop_reason === 'max_tokens') onDelta('\n\n_(answer cut off — ask "continue")_')
}

// ---- Gemini over REST (free tier with an AI Studio key) ----
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'

async function pickGeminiModel(key: string): Promise<string> {
  const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } })
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new Error('Google did not accept that key. Get a free one at aistudio.google.com → Get API key.')
  if (!r.ok) throw new Error('Google AI error ' + r.status)
  const { models = [] } = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }
  const usable = models
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => m.name)
    .filter((n) => /gemini/i.test(n) && /flash/i.test(n) && !/lite|image|tts|audio|live|embedding|thinking-exp|preview/i.test(n))
  const ver = (n: string) => parseFloat(/gemini-(\d+(?:\.\d+)?)/i.exec(n)?.[1] ?? '0')
  usable.sort((a, b) => ver(b) - ver(a) || a.length - b.length)
  if (!usable[0]) throw new Error('No free Gemini Flash model is available for this key.')
  return usable[0]
}

async function askGemini(key: string, prompt: string, img: RegExpExecArray | null, onDelta: (t: string) => void, video?: string) {
  if (!geminiModel) geminiModel = await pickGeminiModel(key)
  const parts: unknown[] = []
  if (img) parts.push({ inline_data: { mime_type: img[1], data: img[2] } })
  if (video) parts.push({ file_data: { file_uri: video } }) // public YouTube videos are understood natively
  parts.push({ text: prompt })
  const user = { role: 'user' as const, parts }
  const ctl = new AbortController()
  abort = () => ctl.abort()
  let r: Response
  try {
    r = await fetch(`${GEMINI}/${geminiModel}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [...geminiHistory, user] })
    })
  } catch (e: any) {
    if (e?.name === 'AbortError') return
    throw new Error("Couldn't reach Google AI. Check your internet and try again.")
  }
  if (r.status === 429) throw new Error('The free Gemini limit is used up for now. Wait a minute, or switch to Claude.')
  if (!r.ok || !r.body) throw new Error('Google AI error ' + r.status + ': ' + (await r.text()).slice(0, 200))
  let answer = ''
  let buf = ''
  const dec = new TextDecoder()
  const reader = r.body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line.startsWith('data:')) continue
        try {
          const j = JSON.parse(line.slice(5))
          for (const p of j.candidates?.[0]?.content?.parts ?? []) if (p.text && !p.thought) { answer += p.text; onDelta(p.text) }
          if (j.candidates?.[0]?.finishReason === 'SAFETY') onDelta('\n\n_Gemini declined to answer this one._')
        } catch { /* partial line */ }
      }
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') return
    throw e
  }
  if (answer) geminiHistory.push(user, { role: 'model', parts: [{ text: answer }] })
}
