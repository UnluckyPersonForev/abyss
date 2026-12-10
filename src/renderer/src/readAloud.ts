// Read a page aloud with the voices built into Windows (speechSynthesis). No AI, no key, offline.
// Long text is spoken sentence by sentence: Chromium cuts off very long single utterances.
import { call } from './api'

export interface ReadState { active: boolean; paused: boolean; title: string; rate: number; progress: number }

let state: ReadState = { active: false, paused: false, title: '', rate: 1, progress: 0 }
const subs = new Set<(s: ReadState) => void>()
const emit = (p: Partial<ReadState>) => { state = { ...state, ...p }; subs.forEach((f) => f(state)) }
export const subscribe = (f: (s: ReadState) => void) => { subs.add(f); f(state); return () => { subs.delete(f) } }

let chunks: string[] = []
let index = 0
let lang = ''
let run = 0

function split(text: string): string[] {
  const parts = text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [text]
  const out: string[] = []
  let cur = ''
  for (const p of parts) {
    if ((cur + p).length > 220 && cur) { out.push(cur.trim()); cur = '' }
    cur += p
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices()
  const want = (lang || navigator.language || 'en').slice(0, 2).toLowerCase()
  const same = voices.filter((v) => v.lang.toLowerCase().startsWith(want))
  return same.find((v) => /natural|online|neural/i.test(v.name)) ?? same.find((v) => v.default) ?? same[0] ?? voices.find((v) => v.default)
}

function speakNext(token: number) {
  if (token !== run) return
  if (index >= chunks.length) { stop(); return }
  const u = new SpeechSynthesisUtterance(chunks[index])
  const v = pickVoice()
  if (v) { u.voice = v; u.lang = v.lang }
  u.rate = state.rate
  u.onend = () => { if (token !== run) return; index++; emit({ progress: index / chunks.length }); speakNext(token) }
  u.onerror = () => { if (token !== run) return; index++; speakNext(token) }
  speechSynthesis.speak(u)
}

export async function readActiveTab(): Promise<void> {
  const page = await call<{ title: string; text: string; lang?: string }>('pageContent')
  if (!page.text.trim()) throw new Error('No readable text on this page.')
  stop()
  chunks = split(page.text)
  index = 0
  lang = page.lang ?? ''
  run++
  emit({ active: true, paused: false, title: page.title, progress: 0 })
  if (!speechSynthesis.getVoices().length) await new Promise((r) => { speechSynthesis.onvoiceschanged = r; setTimeout(r, 1000) })
  speakNext(run)
}

export function togglePause(): void {
  if (!state.active) return
  if (state.paused) { speechSynthesis.resume(); emit({ paused: false }) }
  else { speechSynthesis.pause(); emit({ paused: true }) }
}

export function setRate(rate: number): void {
  emit({ rate })
  if (!state.active) return
  // restart the current sentence at the new speed
  run++
  speechSynthesis.cancel()
  emit({ paused: false })
  speakNext(run)
}

export function skip(dir: 1 | -1): void {
  if (!state.active) return
  index = Math.max(0, Math.min(chunks.length - 1, index + dir))
  run++
  speechSynthesis.cancel()
  emit({ paused: false, progress: index / chunks.length })
  speakNext(run)
}

export function stop(): void {
  run++
  speechSynthesis.cancel()
  emit({ active: false, paused: false, progress: 0 })
}
