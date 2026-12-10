// Import bookmarks and history from Chromium browsers installed on this PC.
// History files are locked while the other browser runs, so we read a temporary copy.
// Passwords can't be read directly (Chrome/Edge encrypt them per app) → CSV import in the password manager.
import { app } from 'electron'
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync } from 'fs'
import { join } from 'path'
import { addImported, addImportedBookmark } from './store'

export interface Source { id: string; browser: string; profile: string; dir: string; bookmarks: boolean; history: boolean }

const L = process.env.LOCALAPPDATA ?? ''
const R = process.env.APPDATA ?? ''
const ROOTS: { browser: string; dir: string; single?: boolean }[] = [
  { browser: 'Chrome', dir: join(L, 'Google', 'Chrome', 'User Data') },
  { browser: 'Edge', dir: join(L, 'Microsoft', 'Edge', 'User Data') },
  { browser: 'Brave', dir: join(L, 'BraveSoftware', 'Brave-Browser', 'User Data') },
  { browser: 'Vivaldi', dir: join(L, 'Vivaldi', 'User Data') },
  { browser: 'Opera', dir: join(R, 'Opera Software', 'Opera Stable'), single: true },
  { browser: 'Opera GX', dir: join(R, 'Opera Software', 'Opera GX Stable'), single: true }
]

export function sources(): Source[] {
  const out: Source[] = []
  for (const r of ROOTS) {
    if (!existsSync(r.dir)) continue
    const profiles: { dir: string; name: string }[] = []
    if (r.single) {
      // Opera keeps the profile in the root (newer builds: "Default" subfolder)
      profiles.push({ dir: existsSync(join(r.dir, 'Default', 'History')) ? join(r.dir, 'Default') : r.dir, name: 'Default' })
    } else {
      let names: Record<string, { name?: string }> = {}
      try { names = JSON.parse(readFileSync(join(r.dir, 'Local State'), 'utf8')).profile?.info_cache ?? {} } catch { /* none */ }
      for (const d of readdirSync(r.dir)) {
        if (d !== 'Default' && !/^Profile \d+$/.test(d)) continue
        const clean = (names[d]?.name || '').replace(/data:\S*/g, '').trim().slice(0, 40)
        profiles.push({ dir: join(r.dir, d), name: clean || d })
      }
      // Two profiles called "Work" → show which folder each one is.
      for (const p of profiles) if (profiles.filter((q) => q.name === p.name).length > 1) p.name += ` (${p.dir.split(/[\\/]/).pop()})`
    }
    for (const p of profiles) {
      const bookmarks = existsSync(join(p.dir, 'Bookmarks'))
      const history = existsSync(join(p.dir, 'History'))
      if (bookmarks || history) out.push({ id: r.browser + '|' + p.dir, browser: r.browser, profile: p.name, dir: p.dir, bookmarks, history })
    }
  }
  return out
}

interface BmNode { type?: string; url?: string; name?: string; children?: BmNode[] }

export function importFrom(id: string, what: { bookmarks: boolean; history: boolean }): { bookmarks: number; history: number; note?: string } {
  const src = sources().find((s) => s.id === id)
  if (!src) throw new Error('That browser profile is no longer there.')
  let bookmarks = 0
  let history = 0
  let note: string | undefined

  if (what.bookmarks && src.bookmarks) {
    const roots = JSON.parse(readFileSync(join(src.dir, 'Bookmarks'), 'utf8')).roots ?? {}
    const walk = (n: BmNode) => {
      if (n.type === 'url' && n.url && /^https?:/i.test(n.url)) { if (addImportedBookmark(n.url, n.name || n.url)) bookmarks++ }
      for (const c of n.children ?? []) walk(c)
    }
    for (const k of Object.keys(roots)) if (roots[k] && typeof roots[k] === 'object') walk(roots[k])
  }

  if (what.history && src.history) {
    const tmp = join(app.getPath('temp'), `abyss-import-${Date.now()}.db`)
    try {
      copyFileSync(join(src.dir, 'History'), tmp)
    } catch {
      note = `Close ${src.browser} and try again to import history (it locks the file while open).`
    }
    if (!note) {
      try {
        const db = new DatabaseSync(tmp, { readOnly: true })
        const rows = db.prepare(`SELECT url, title, visit_count AS visits, (last_visit_time / 1000 - 11644473600000) AS t FROM urls
          WHERE hidden = 0 AND url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT 20000`).all() as { url: string; title: string; visits: number; t: number }[]
        db.close()
        // Chromium time = microseconds since 1601-01-01
        for (const r of rows) addImported(r.url, r.title || '', r.visits || 1, Number(r.t))
        history = rows.length
      } finally {
        try { rmSync(tmp, { force: true }) } catch { /* temp */ }
      }
    }
  }
  return { bookmarks, history, note }
}
