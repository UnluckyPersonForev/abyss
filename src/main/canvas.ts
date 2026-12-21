// Canvas LMS (school): read the student's own data through Canvas's REST API, signed in as the
// Canvas tab already is (the request runs inside that tab, so its cookies apply). Read-only.
import type { WebContents } from 'electron'

export const isCanvas = (url: string) => /^https:\/\/[^/]+\.instructure\.com\//i.test(url)
export const assignmentIn = (url: string) => /\/courses\/(\d+)\/assignments\/(\d+)/.exec(url)

/** GET a Canvas API path from inside the Canvas tab; follows up to `pages` pages of results. */
export async function api(wc: WebContents, path: string, pages = 5): Promise<any> {
  if (!/^\/api\/v1\//.test(path)) throw new Error('Canvas paths start with /api/v1/.')
  const js = (p: string) => `(async () => {
    const r = await fetch(${JSON.stringify(p)}, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    return { ok: r.ok, status: r.status, link: r.headers.get('link') || '', text: await r.text() }
  })()`
  let next: string | null = path
  let all: any[] | null = null
  for (let i = 0; next && i < pages; i++) {
    const r = await wc.executeJavaScript(js(next), true) as { ok: boolean; status: number; link: string; text: string }
    if (r.status === 401) throw new Error('Canvas says you are not signed in. Sign in in the Canvas tab and try again.')
    if (!r.ok) throw new Error(`Canvas error ${r.status} for ${next}`)
    const data = JSON.parse(r.text.replace(/^while\(1\);/, '')) // Canvas guards cookie-authenticated JSON this way
    if (!Array.isArray(data)) return data
    all = [...(all ?? []), ...data]
    const m = /<([^>]+)>;\s*rel="next"/.exec(r.link)
    next = m ? new URL(m[1]).pathname + new URL(m[1]).search : null
  }
  return all ?? []
}

const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'no due date')
const text = (html?: string | null) => String(html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim()

function status(s: any): string {
  if (!s) return ''
  if (s.excused) return 'excused'
  if (s.graded) return 'graded'
  if (s.missing) return 'MISSING'
  if (s.submitted) return s.late ? 'submitted late' : 'submitted'
  return 'not submitted'
}

/** To-do for the next two weeks (and the past week's missing work), as lines for the AI. */
export async function due(wc: WebContents): Promise<string> {
  const now = new Date()
  const from = new Date(now.getTime() - 7 * 864e5).toISOString()
  const to = new Date(now.getTime() + 14 * 864e5).toISOString()
  const items = await api(wc, `/api/v1/planner/items?start_date=${from}&end_date=${to}&per_page=100`) as any[]
  const lines = items
    .filter((i) => i.plannable_type !== 'announcement')
    .map((i) => {
      const p = i.plannable ?? {}
      const when = p.due_at ?? p.todo_date ?? i.plannable_date
      const st = status(i.submissions)
      if (new Date(when) < now && st !== 'MISSING' && st !== 'not submitted') return null // done and past: not news
      return `- ${day(when)} | ${i.context_name ?? ''} | ${i.plannable_type.replace('_', ' ')}: ${p.title ?? p.name}${p.points_possible ? ` (${p.points_possible} pts)` : ''}${st ? ' | ' + st : ''}`
    })
    .filter(Boolean)
  return `Today is ${now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}.\nCanvas to-do list (past week to two weeks ahead):\n${lines.join('\n') || '(nothing listed)'}`
}

/** Current grade per course plus missing work. */
export async function grades(wc: WebContents): Promise<string> {
  const courses = await api(wc, '/api/v1/users/self/courses?include[]=total_scores&include[]=current_grading_period_scores&enrollment_state=active&per_page=100') as any[]
  const rows = courses.map((c) => {
    const e = (c.enrollments ?? []).find((x: any) => x.type === 'student') ?? {}
    const score = e.current_period_computed_current_score ?? e.computed_current_score
    const grade = e.current_period_computed_current_grade ?? e.computed_current_grade
    return `- ${c.name}: ${score != null ? score + '%' : 'no grade yet'}${grade ? ' (' + grade + ')' : ''}`
  })
  const missing = await api(wc, '/api/v1/users/self/missing_submissions?include[]=course&filter[]=submittable&per_page=100').catch(() => []) as any[]
  const miss = missing.map((m) => `- ${m.course?.name ?? ''}: ${m.name} — was due ${day(m.due_at)}${m.points_possible ? `, ${m.points_possible} pts` : ''}`)
  return `Current grades:\n${rows.join('\n') || '(no active courses)'}\n\nMissing work:\n${miss.join('\n') || '(none)'}`
}

/** One assignment in full: instructions, rubric, due dates and the student's submission state. */
export async function assignment(wc: WebContents, course: string, id: string): Promise<{ title: string; text: string }> {
  const [a, c] = await Promise.all([
    api(wc, `/api/v1/courses/${course}/assignments/${id}?include[]=submission`),
    api(wc, `/api/v1/courses/${course}`).catch(() => ({}))
  ])
  const rubric = (a.rubric ?? []).map((r: any) => `- ${r.description} (${r.points} pts)${r.long_description ? ': ' + text(r.long_description) : ''}\n${(r.ratings ?? []).map((x: any) => `    · ${x.points} pts: ${x.description}${x.long_description ? ' — ' + text(x.long_description) : ''}`).join('\n')}`).join('\n')
  const s = a.submission
  return {
    title: a.name,
    text: [
      `Course: ${c.name ?? course}`,
      `Assignment: ${a.name}`,
      `Due: ${day(a.due_at)}${a.lock_at ? ` (closes ${day(a.lock_at)})` : ''}`,
      `Points: ${a.points_possible ?? '—'}`,
      `How to hand in: ${(a.submission_types ?? []).join(', ').replace(/_/g, ' ')}${a.allowed_extensions?.length ? ' (files: ' + a.allowed_extensions.join(', ') + ')' : ''}`,
      s ? `My submission: ${status({ ...s, submitted: !!s.submitted_at, graded: s.workflow_state === 'graded' })}${s.score != null ? `, score ${s.score}` : ''}` : '',
      '',
      'Instructions:',
      text(a.description) || '(no instructions written in Canvas)',
      rubric ? '\nRubric:\n' + rubric : ''
    ].filter((l) => l !== null).join('\n').slice(0, 40000)
  }
}
