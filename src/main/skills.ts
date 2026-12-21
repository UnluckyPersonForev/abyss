// AI skills: named instructions the AI (or the user) writes once and reuses, like Claude Code skills.
// One Markdown file per skill in userData/ai-skills, with a name and a one-line description on top.
// Only the names and descriptions go into every chat; the instructions are loaded when a task needs them.
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'

export interface Skill { name: string; description: string; instructions: string; updated: number }

const dir = () => { const d = join(app.getPath('userData'), 'ai-skills'); mkdirSync(d, { recursive: true }); return d }
export const slug = (name: string) => String(name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50)

function parse(file: string): Skill | null {
  try {
    const raw = readFileSync(join(dir(), file), 'utf8')
    const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw.replace(/\r\n/g, '\n'))
    if (!m) return null
    const head = Object.fromEntries(m[1].split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]))
    return { name: head.name || file.replace(/\.md$/, ''), description: head.description || '', instructions: m[2].trim(), updated: Number(head.updated) || 0 }
  } catch {
    return null
  }
}

export function list(): Skill[] {
  return readdirSync(dir()).filter((f) => f.endsWith('.md')).map(parse).filter((s): s is Skill => !!s).sort((a, b) => a.name.localeCompare(b.name))
}

export function get(name: string): Skill | null {
  const f = slug(name) + '.md'
  return existsSync(join(dir(), f)) ? parse(f) : null
}

/** Creates or replaces a skill. */
export function save(name: string, description: string, instructions: string): Skill {
  const n = slug(name)
  if (!n) throw new Error('A skill needs a name.')
  if (!String(instructions ?? '').trim()) throw new Error('A skill needs instructions.')
  const s: Skill = { name: n, description: String(description ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), instructions: String(instructions).trim().slice(0, 20000), updated: Date.now() }
  writeFileSync(join(dir(), n + '.md'), `---\nname: ${s.name}\ndescription: ${s.description}\nupdated: ${s.updated}\n---\n${s.instructions}\n`)
  return s
}

export function remove(name: string): boolean {
  const p = join(dir(), slug(name) + '.md')
  if (!existsSync(p)) return false
  rmSync(p)
  return true
}

/** The index that goes into every chat. */
export function index(): string {
  const all = list()
  return all.length ? all.map((s) => `- ${s.name}: ${s.description}`).join('\n') : '(none yet)'
}
