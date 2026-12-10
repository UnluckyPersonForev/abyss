// Local storage: SQLite (built into Node) for history/bookmarks, JSON for settings & session.
import { app, safeStorage } from 'electron'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'fs'
import { join } from 'path'
import type { Settings, Suggestion } from '../shared/types'

const dir = () => app.getPath('userData')
let db: DatabaseSync

export function openDb(): void {
  mkdirSync(dir(), { recursive: true })
  db = new DatabaseSync(join(dir(), 'abyss.db'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS history (
      url TEXT PRIMARY KEY, title TEXT, visits INTEGER DEFAULT 1, last INTEGER);
    CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts5(url, title, content='history', content_rowid='rowid');
    CREATE TRIGGER IF NOT EXISTS h_ai AFTER INSERT ON history BEGIN
      INSERT INTO history_fts(rowid, url, title) VALUES (new.rowid, new.url, new.title); END;
    CREATE TRIGGER IF NOT EXISTS h_ad AFTER DELETE ON history BEGIN
      INSERT INTO history_fts(history_fts, rowid, url, title) VALUES('delete', old.rowid, old.url, old.title); END;
    CREATE TRIGGER IF NOT EXISTS h_au AFTER UPDATE ON history BEGIN
      INSERT INTO history_fts(history_fts, rowid, url, title) VALUES('delete', old.rowid, old.url, old.title);
      INSERT INTO history_fts(rowid, url, title) VALUES (new.rowid, new.url, new.title); END;
    CREATE TABLE IF NOT EXISTS bookmarks (url TEXT PRIMARY KEY, title TEXT, added INTEGER);
    CREATE TABLE IF NOT EXISTS stats (k TEXT PRIMARY KEY, v INTEGER);
  `)
}

const skipHistory = (url: string) => !/^https?:/i.test(url)

export function addVisit(url: string, title: string): void {
  if (skipHistory(url)) return
  db.prepare(`INSERT INTO history(url, title, visits, last) VALUES(?, ?, 1, ?)
    ON CONFLICT(url) DO UPDATE SET visits = visits + 1, last = excluded.last,
    title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE title END`).run(url, title, Date.now())
}

export function addImported(url: string, title: string, visits: number, last: number): void {
  db.prepare(`INSERT INTO history(url, title, visits, last) VALUES(?, ?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET visits = MAX(visits, excluded.visits), last = MAX(last, excluded.last),
    title = CASE WHEN title = '' OR title IS NULL THEN excluded.title ELSE title END`).run(url, title, visits, last)
}

export function addImportedBookmark(url: string, title: string): boolean {
  return db.prepare('INSERT OR IGNORE INTO bookmarks(url, title, added) VALUES(?, ?, ?)').run(url, title, Date.now()).changes > 0
}

export function setTitle(url: string, title: string): void {
  if (skipHistory(url) || !title) return
  db.prepare('UPDATE history SET title = ? WHERE url = ?').run(title, url)
}

export function suggest(q: string, limit = 6): Suggestion[] {
  const terms = q.trim().split(/\s+/).filter(Boolean).map((t) => '"' + t.replace(/"/g, '') + '"*')
  if (!terms.length) return []
  const rows = db.prepare(`SELECT h.url, h.title, (b.url IS NOT NULL) AS bm FROM history_fts f
      JOIN history h ON h.rowid = f.rowid LEFT JOIN bookmarks b ON b.url = h.url
      WHERE history_fts MATCH ? ORDER BY bm DESC, h.visits DESC, h.last DESC LIMIT ?`)
    .all(terms.join(' '), limit) as { url: string; title: string; bm: number }[]
  return rows.map((r) => ({ url: r.url, title: r.title || r.url, kind: r.bm ? 'bookmark' : 'history' }))
}

export function topSites(limit = 8): { url: string; title: string }[] {
  return db.prepare('SELECT url, title FROM history ORDER BY visits DESC, last DESC LIMIT ?').all(limit) as any
}

export function recentHistory(limit = 200): { url: string; title: string; last: number }[] {
  return db.prepare('SELECT url, title, last FROM history ORDER BY last DESC LIMIT ?').all(limit) as any
}

export function clearHistory(): void {
  db.exec("DELETE FROM history; INSERT INTO history_fts(history_fts) VALUES('rebuild');")
}

export function toggleBookmark(url: string, title: string): boolean {
  const has = db.prepare('SELECT 1 FROM bookmarks WHERE url = ?').get(url)
  if (has) db.prepare('DELETE FROM bookmarks WHERE url = ?').run(url)
  else db.prepare('INSERT INTO bookmarks(url, title, added) VALUES(?, ?, ?)').run(url, title, Date.now())
  return !has
}

export function isBookmarked(url: string): boolean {
  return !!db.prepare('SELECT 1 FROM bookmarks WHERE url = ?').get(url)
}

export function bookmarks(): { url: string; title: string }[] {
  return db.prepare('SELECT url, title FROM bookmarks ORDER BY added DESC').all() as any
}

export function bumpStat(k: string, by: number): void {
  db.prepare('INSERT INTO stats(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = v + excluded.v').run(k, by)
}

export function stat(k: string): number {
  return ((db.prepare('SELECT v FROM stats WHERE k = ?').get(k) as any)?.v as number) ?? 0
}

// ---- JSON files ----
export function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(join(dir(), name), 'utf8')) as T
  } catch {
    return fallback
  }
}

export function writeJson(name: string, data: unknown): void {
  const p = join(dir(), name)
  writeFileSync(p + '.tmp', JSON.stringify(data, null, 2))
  renameSync(p + '.tmp', p)
}

// Secrets (VPN keys) are encrypted with Windows DPAPI via safeStorage.
export function readSecret<T>(name: string): T | null {
  const p = join(dir(), name)
  if (!existsSync(p)) return null
  try {
    return JSON.parse(safeStorage.decryptString(readFileSync(p))) as T
  } catch {
    return null
  }
}

export function writeSecret(name: string, data: unknown): void {
  writeFileSync(join(dir(), name), safeStorage.encryptString(JSON.stringify(data)))
}

export const defaultSettings: Settings = {
  theme: 'abyss',
  sounds: true,
  sidebarCollapsed: false,
  tabLayout: 'top',
  welcomed: false,
  hiddenTiles: [],
  shortcuts: [],
  searchEngine: 'duckduckgo',
  adblock: true,
  allowlist: [],
  limits: {
    ramOn: false, ramMB: 4096,
    cpuOn: false, cpuPct: 50,
    netOn: false, netKBs: 5000,
    sleepAfterMin: 30,
    gameMode: true
  }
}

export function loadSettings(): Settings {
  const s = readJson<Partial<Settings>>('settings.json', {})
  return { ...defaultSettings, ...s, limits: { ...defaultSettings.limits, ...(s.limits || {}) } }
}
