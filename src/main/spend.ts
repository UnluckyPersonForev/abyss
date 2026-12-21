// What Abyss's AI has cost on the user's Anthropic key, counted from the token usage in every answer.
// (A normal API key can't read the account balance; an individual Console account can't make an Admin key.)
import { readJson, writeJson } from './store'

// USD per million tokens: input, output, cache write (5 min), cache write (1 h), cache read
const PRICE: Record<string, [number, number, number, number, number]> = {
  'claude-opus-5-5': [4, 20, 5, 8, 0.2],
  'claude-sonnet-5-5': [2, 10, 2.5, 4, 0.2],
  'claude-haiku-4-5': [1, 5, 1.25, 2, 0.1]
}
const priceOf = (model: string) => PRICE[Object.keys(PRICE).find((k) => model.startsWith(k)) ?? 'claude-opus-5-5']

export interface Usage {
  input_tokens?: number | null; output_tokens?: number | null
  cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null
}
interface Day { usd: number; byModel: Record<string, number> }
interface Book { days: Record<string, Day> }
const FILE = 'ai-spend.json'
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function cost(model: string, u: Usage): number {
  const [i, o, w5, w1, r] = priceOf(model)
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
  const w5m = u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens ?? 0) - w1h)
  return ((u.input_tokens ?? 0) * i + (u.output_tokens ?? 0) * o + w5m * w5 + w1h * w1 + (u.cache_read_input_tokens ?? 0) * r) / 1e6
}

/** Records one answer and returns what it cost (USD). */
export function record(model: string, u: Usage): number {
  const usd = cost(model, u)
  const book = readJson<Book>(FILE, { days: {} })
  const d = (book.days[dayKey()] ??= { usd: 0, byModel: {} })
  d.usd += usd
  d.byModel[model] = (d.byModel[model] ?? 0) + usd
  writeJson(FILE, book)
  return usd
}

export function summary() {
  const book = readJson<Book>(FILE, { days: {} })
  const now = new Date()
  const today = dayKey(now)
  const month = today.slice(0, 7)
  let monthUsd = 0, allUsd = 0
  const byModel: Record<string, number> = {}
  for (const [k, d] of Object.entries(book.days)) {
    allUsd += d.usd
    if (k.startsWith(month)) {
      monthUsd += d.usd
      for (const [m, v] of Object.entries(d.byModel)) byModel[m] = (byModel[m] ?? 0) + v
    }
  }
  // Anthropic's monthly spending limit starts over on the 1st (prepaid credits themselves don't reset)
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  return { today: book.days[today]?.usd ?? 0, month: monthUsd, all: allUsd, byModel, resets: next.toISOString(), since: Object.keys(book.days).sort()[0] ?? today }
}
