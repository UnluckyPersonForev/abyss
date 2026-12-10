// Password manager. Secrets are encrypted with Windows (safeStorage → DPAPI) and only decrypted
// to fill the site they were saved for (checked against the requesting frame's origin) or when the
// user reveals/copies one in the Passwords panel.
import { safeStorage } from 'electron'
import { getDb } from './store'

export interface Login { id: number; origin: string; username: string; updated: number; used: number }

const db = () => getDb()
const enc = (s: string) => safeStorage.encryptString(s)
const dec = (b: Uint8Array) => safeStorage.decryptString(Buffer.from(b))

export function originOf(url: string): string | null {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.origin : null
  } catch {
    return null
  }
}

export function forOrigin(origin: string): Login[] {
  return db().prepare('SELECT id, origin, username, updated, used FROM passwords WHERE origin = ? ORDER BY used DESC, updated DESC')
    .all(origin) as unknown as Login[]
}

export function list(q = ''): Login[] {
  const like = '%' + q.trim() + '%'
  return db().prepare(`SELECT id, origin, username, updated, used FROM passwords
    WHERE ? = '' OR origin LIKE ? OR username LIKE ? ORDER BY origin, username`).all(q.trim(), like, like) as unknown as Login[]
}

/** 'new' | 'update' (different password for a saved username) | 'same' (nothing to do) */
export function compare(origin: string, username: string, password: string): 'new' | 'update' | 'same' {
  const row = db().prepare('SELECT secret FROM passwords WHERE origin = ? AND username = ?').get(origin, username) as { secret: Uint8Array } | undefined
  if (!row) return 'new'
  try { return dec(row.secret) === password ? 'same' : 'update' } catch { return 'update' }
}

export function save(origin: string, username: string, password: string): void {
  const now = Date.now()
  db().prepare(`INSERT INTO passwords(origin, username, secret, created, updated, used) VALUES(?, ?, ?, ?, ?, ?)
    ON CONFLICT(origin, username) DO UPDATE SET secret = excluded.secret, updated = excluded.updated`)
    .run(origin, username, enc(password), now, now, now)
}

export function get(id: number): { origin: string; username: string; password: string } | null {
  const row = db().prepare('SELECT origin, username, secret FROM passwords WHERE id = ?').get(id) as { origin: string; username: string; secret: Uint8Array } | undefined
  if (!row) return null
  return { origin: row.origin, username: row.username, password: dec(row.secret) }
}

export function markUsed(id: number): void {
  db().prepare('UPDATE passwords SET used = ? WHERE id = ?').run(Date.now(), id)
}

export function update(id: number, username: string, password?: string): void {
  if (password) db().prepare('UPDATE passwords SET username = ?, secret = ?, updated = ? WHERE id = ?').run(username, enc(password), Date.now(), id)
  else db().prepare('UPDATE passwords SET username = ?, updated = ? WHERE id = ?').run(username, Date.now(), id)
}

export function remove(id: number): void {
  db().prepare('DELETE FROM passwords WHERE id = ?').run(id)
}

export function neverSave(origin: string): void {
  db().prepare('INSERT OR IGNORE INTO never_save(origin) VALUES(?)').run(origin)
}

export function isNever(origin: string): boolean {
  return !!db().prepare('SELECT 1 FROM never_save WHERE origin = ?').get(origin)
}

export function count(): number {
  return ((db().prepare('SELECT count(*) AS n FROM passwords').get() as any)?.n as number) ?? 0
}

// ---- CSV (Chrome / Edge / Brave / Opera export format: name,url,username,password,note) ----
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((x) => x !== ''))
}

export function importCsv(text: string): { added: number; skipped: number } {
  const rows = parseCsv(text.replace(/^﻿/, ''))
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase())
  const col = (names: string[]) => head.findIndex((h) => names.includes(h))
  const iUrl = col(['url', 'origin', 'website', 'login_uri']), iUser = col(['username', 'login', 'login_username', 'email'])
  const iPass = col(['password', 'login_password'])
  if (iUrl < 0 || iPass < 0) throw new Error("That CSV has no url/password columns. Export it from the browser's password settings.")
  let added = 0, skipped = 0
  for (const r of rows) {
    const origin = originOf(r[iUrl] ?? '')
    const pass = r[iPass] ?? ''
    if (!origin || !pass) { skipped++; continue }
    save(origin, iUser >= 0 ? r[iUser] ?? '' : '', pass)
    added++
  }
  return { added, skipped }
}

export function exportCsv(): string {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)
  const rows = db().prepare('SELECT origin, username, secret FROM passwords ORDER BY origin').all() as { origin: string; username: string; secret: Uint8Array }[]
  return ['name,url,username,password', ...rows.map((r) => [new URL(r.origin).hostname, r.origin + '/', r.username, dec(r.secret)].map(esc).join(','))].join('\r\n')
}
