// Agent mode: tools that let the AI operate the user's tabs — read a page as a numbered list of
// controls, click, type, press keys, scroll, open and switch tabs, take a screenshot.
// Clicks and keys go in as real input events (sendInputEvent / insertText), so sites built on
// React, Gmail or Google Docs react as they would to the user. Risky clicks wait for the user.
import type { WebContents } from 'electron'
import * as canvas from './canvas'
import * as skills from './skills'

export interface AgentTab { id: number; title: string; url: string; active: boolean }
/** What the agent needs from the browser (implemented in browser.ts). */
export interface AgentHost {
  tabs(): AgentTab[]
  /** Brings the tab to the front (so the user sees what happens) and returns its live page. */
  show(id: number): Promise<WebContents>
  open(url: string): Promise<number>
  navigate(id: number, url: string): void
  confirm(question: string): Promise<boolean>
  /** The page of an open Canvas (school) tab, for read-only API calls. */
  canvas(): Promise<WebContents>
  /** The browser's own features (settings, tabs, spaces, profiles, themes, VPN, history…); returns a short report. */
  browser(action: string, a: Record<string, any>): Promise<string>
  /** Pictures: search the web, look at one, edit one into a saved picture. */
  imageSearch(query: string, count: number, wide: boolean): Promise<string>
  imageView(src: { url?: string; file?: string }): Promise<string> // data: URL, small
  imageEdit(src: { url?: string; file?: string }, ops: Record<string, unknown>): Promise<{ file: string; preview: string; width: number; height: number }>
}
export interface ToolResult { text: string; image?: string; error?: boolean }

const tabId = { type: 'integer', description: 'Tab id from list_tabs or read_page.' }
const element = { type: 'integer', description: 'Element number from the latest read_page of that tab.' }
export const TOOLS: { name: string; description: string; input_schema: Record<string, unknown> }[] = [
  { name: 'list_tabs', description: 'List the open tabs in this Space with their ids, titles and addresses.', input_schema: { type: 'object', properties: {} } },
  {
    name: 'read_page',
    description: 'Read a tab: its address, a numbered list of the controls on it (links, buttons, fields, with current values) and its visible text. Element numbers change after every read, so read again after the page changes.',
    input_schema: { type: 'object', properties: { tab_id: tabId }, required: ['tab_id'] }
  },
  { name: 'click', description: 'Click an element.', input_schema: { type: 'object', properties: { tab_id: tabId, element }, required: ['tab_id', 'element'] } },
  {
    name: 'type',
    description: 'Type text into a field or editable area. Replaces what is in it unless append is true. submit presses Enter afterwards.',
    input_schema: { type: 'object', properties: { tab_id: tabId, element, text: { type: 'string' }, append: { type: 'boolean' }, submit: { type: 'boolean' } }, required: ['tab_id', 'element', 'text'] }
  },
  {
    name: 'select_option',
    description: 'Pick an option in a <select> dropdown by its visible text.',
    input_schema: { type: 'object', properties: { tab_id: tabId, element, option: { type: 'string' } }, required: ['tab_id', 'element', 'option'] }
  },
  {
    name: 'press_key',
    description: 'Press a key in the tab, optionally with modifiers: Enter, Tab, Escape, Backspace, ArrowDown, PageDown, or combinations like Control+A.',
    input_schema: { type: 'object', properties: { tab_id: tabId, key: { type: 'string' } }, required: ['tab_id', 'key'] }
  },
  {
    name: 'scroll',
    description: 'Scroll the page up or down by about one screen.',
    input_schema: { type: 'object', properties: { tab_id: tabId, direction: { type: 'string', enum: ['up', 'down'] } }, required: ['tab_id', 'direction'] }
  },
  { name: 'navigate', description: 'Load an address in a tab.', input_schema: { type: 'object', properties: { tab_id: tabId, url: { type: 'string' } }, required: ['tab_id', 'url'] } },
  { name: 'open_tab', description: 'Open an address in a new tab. Returns the new tab id.', input_schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  {
    name: 'canvas',
    description: "Read the user's Canvas (school) data through the Canvas REST API, signed in as their open Canvas tab. GET only. Useful paths: /api/v1/users/self/courses?include[]=total_scores, /api/v1/planner/items?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD, /api/v1/users/self/missing_submissions?include[]=course, /api/v1/courses/:id/assignments?bucket=upcoming|past|overdue&include[]=submission, /api/v1/courses/:id/assignments/:id?include[]=submission, /api/v1/announcements?context_codes[]=course_:id, /api/v1/courses/:id/modules?include[]=items, /api/v1/courses/:id/pages/:url, /api/v1/courses/:id/discussion_topics, /api/v1/courses/:id/files, /api/v1/calendar_events?type=event&context_codes[]=course_:id.",
    input_schema: { type: 'object', properties: { path: { type: 'string', description: 'API path starting with /api/v1/' } }, required: ['path'] }
  },
  { name: 'screenshot', description: 'See the visible part of a tab as an image. Use it when the controls list is not enough (pictures, charts, canvas editors).', input_schema: { type: 'object', properties: { tab_id: tabId }, required: ['tab_id'] } }
]

// Tools that work on the browser itself and on skills; available in every chat, not only in Agent mode.
export const BROWSER_ACTIONS = [
  'state', 'settings', 'set_settings', 'open', 'google', 'activate_tab', 'close_tab', 'reopen_closed_tab', 'pin_tab', 'mute_tab', 'sleep_tab', 'duplicate_tab', 'move_tab_to_space', 'split_with', 'unsplit', 'zoom',
  'create_space', 'update_space', 'switch_space', 'delete_space', 'create_profile', 'update_profile', 'set_default_profile', 'delete_profile',
  'themes', 'create_theme', 'theme_background', 'delete_theme', 'bookmarks', 'bookmark_active_tab', 'history', 'search_visited_pages', 'clear_history', 'clear_downloads', 'clear_page_text',
  'vpn_status', 'vpn_servers', 'vpn_connect', 'vpn_disconnect', 'check_updates', 'extensions', 'open_game_hub',
  'translate_page', 'watch_page', 'watches', 'watch_remove'
]
export const POWER_TOOLS: typeof TOOLS = [
  {
    name: 'browser',
    description: `Use and change the Abyss browser itself. Actions:
state (tabs in every Space, Spaces, profiles, which profile new tabs use) · settings (current settings) · set_settings json={"theme"|"sounds"|"tabLayout":"top|side"|"searchEngine":"duckduckgo|google|brave|bing"|"adblock"|"archiveAfterHours"|"rememberPageText"|"offerPasswords"|"appRail"|"aiSelectMenu"|"limits":{"ramOn","ramMB","cpuOn","cpuPct","netOn","netKBs","sleepAfterMin","gameMode"}}
open query=<address or words> (opens it in a new tab; on=false loads it in the tab in front instead) · google query=<words> (Google search in a new tab)
activate_tab|close_tab|pin_tab|mute_tab|sleep_tab|duplicate_tab tab_id · reopen_closed_tab · move_tab_to_space tab_id space_id · split_with tab_id (side by side with the active tab) · unsplit · zoom on=true (in) / false (out)
create_space name color · update_space space_id name color profile_id · switch_space space_id · delete_space space_id
create_profile name color · update_profile profile_id name color on (VPN for that profile) · set_default_profile profile_id (new tabs in the current Space open as it) · delete_profile profile_id
themes · create_theme json=<theme JSON as described for abyss-theme blocks> (saves and applies it) · theme_background name=<your theme's name> json=<background object: {"file"} | {"image_url"} | {"svg"} | {"css"}, plus "dim"> · delete_theme name
bookmarks · bookmark_active_tab · history query · search_visited_pages query (full text of pages visited before) · clear_history · clear_downloads · clear_page_text
vpn_status · vpn_servers · vpn_connect name (server id, optional) · vpn_disconnect · check_updates · extensions · open_game_hub
translate_page name=<language, default the user's> tab_id (in place, keeps the layout) · watch_page tab_id json={"condition": "what to wait for, e.g. price below $500", "url": optional, "every_minutes": 10-1440, default 60} (checks in the background, notifies the user once it is true) · watches · watch_remove name=<id or title>
Creating, deleting, clearing, VPN and security settings ask the user first. Passwords and API keys are not reachable.`,
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: BROWSER_ACTIONS },
        tab_id: { type: 'integer' }, space_id: { type: 'string' }, profile_id: { type: 'string' },
        name: { type: 'string' }, color: { type: 'string', description: '#rrggbb' }, query: { type: 'string' }, on: { type: 'boolean' },
        json: { type: 'string', description: 'A JSON object, for set_settings and create_theme.' }
      },
      required: ['action']
    }
  },
  {
    name: 'skill_save',
    description: 'Save a skill: reusable instructions for a kind of task, so you can do it the same way later. Write it for a future you with no memory of this chat: when to use it, the steps, which tools and settings to use, and what the user prefers. Saving under an existing name replaces it.',
    input_schema: { type: 'object', properties: { name: { type: 'string', description: 'short-kebab-case' }, description: { type: 'string', description: 'One line: what it does and when to use it.' }, instructions: { type: 'string' } }, required: ['name', 'description', 'instructions'] }
  },
  {
    name: 'image_search',
    description: 'Find pictures on the web (Google Images; Bing or Openverse when Google is unavailable). Returns full-size picture addresses with sizes. wide=true (default) prefers landscape wallpaper-sized pictures. Look at the best ones with image_view before using them, and skip pictures with a watermark or text stamped on them.',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, count: { type: 'integer', description: '1-20, default 10' }, wide: { type: 'boolean' } }, required: ['query'] }
  },
  {
    name: 'image_view',
    description: 'Look at a picture: a web address from image_search, or a saved picture name (bg-….jpg) from image_edit.',
    input_schema: { type: 'object', properties: { url: { type: 'string' }, file: { type: 'string' } } }
  },
  {
    name: 'image_edit',
    description: 'Edit a picture and save the result (returns its name, bg-….jpg, to use as a theme background with {"file": name}). Give url or file, then any of: crop ("16:9", "4:3", "1:1", or "x,y,w,h" as fractions 0-1 of the picture), width (long side px, max 3840), blur (px), brightness/contrast/saturate (percent, 100 = unchanged), hue (degrees), grayscale/sepia (percent), tint (#rrggbb) with tint_opacity (percent), vignette (0-100), flip ("h" or "v"). For a background: crop 16:9, width 2560.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string' }, file: { type: 'string' }, crop: { type: 'string' }, width: { type: 'integer' },
        blur: { type: 'number' }, brightness: { type: 'number' }, contrast: { type: 'number' }, saturate: { type: 'number' }, hue: { type: 'number' },
        grayscale: { type: 'number' }, sepia: { type: 'number' }, tint: { type: 'string' }, tint_opacity: { type: 'number' }, vignette: { type: 'number' }, flip: { type: 'string', enum: ['h', 'v'] }
      }
    }
  },
  { name: 'skill_read', description: 'Load the full instructions of a saved skill before doing that kind of task.', input_schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
  { name: 'skill_delete', description: 'Delete a saved skill (the user is asked first).', input_schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } }
]

/** Short description of a step for the chat, e.g. → Typing "hello" in tab 3. */
export function describe(name: string, a: Record<string, any>): string {
  const q = (s: unknown) => '"' + String(s ?? '').replace(/[_*`]/g, ' ').slice(0, 60) + '"'
  switch (name) {
    case 'list_tabs': return 'Looking at your tabs'
    case 'read_page': return `Reading tab ${a.tab_id}`
    case 'click': return `Clicking element ${a.element} in tab ${a.tab_id}`
    case 'type': return `Typing ${q(a.text)} in tab ${a.tab_id}${a.submit ? ' and pressing Enter' : ''}`
    case 'select_option': return `Choosing ${q(a.option)} in tab ${a.tab_id}`
    case 'press_key': return `Pressing ${q(a.key)} in tab ${a.tab_id}`
    case 'scroll': return `Scrolling ${a.direction} in tab ${a.tab_id}`
    case 'navigate': return `Opening ${q(a.url)} in tab ${a.tab_id}`
    case 'open_tab': return `Opening ${q(a.url)} in a new tab`
    case 'screenshot': return `Looking at tab ${a.tab_id}`
    case 'canvas': return `Checking Canvas ${q(String(a.path ?? '').split('?')[0])}`
    case 'browser':
      if (a.action === 'open') return `Opening ${q(a.query)}`
      if (a.action === 'google') return `Searching Google for ${q(a.query)}`
      return `Browser: ${String(a.action ?? '').replace(/_/g, ' ')}${a.name ? ' ' + q(a.name) : a.query ? ' ' + q(a.query) : ''}`
    case 'skill_save': return `Saving skill ${q(a.name)}`
    case 'image_search': return `Searching pictures for ${q(a.query)}`
    case 'image_view': return `Looking at a picture`
    case 'image_edit': return `Editing a picture${a.crop ? ' (crop ' + a.crop + ')' : ''}`
    case 'skill_read': return `Using skill ${q(a.name)}`
    case 'skill_delete': return `Deleting skill ${q(a.name)}`
    default: return name
  }
}

// Numbers every visible control with data-abyss-ai and lists it; runs in the page.
const SNAPSHOT = `(() => {
  document.querySelectorAll('[data-abyss-ai]').forEach((e) => e.removeAttribute('data-abyss-ai'))
  const SEL = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=textbox],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=combobox],[role=switch],[role=searchbox],[contenteditable=""],[contenteditable=true]'
  const clip = (s, n) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, n)
  const out = []
  let n = 0
  for (const e of document.querySelectorAll(SEL)) {
    if (n >= 300) break
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) continue
    const st = getComputedStyle(e)
    if (st.visibility === 'hidden' || st.display === 'none' || +st.opacity === 0 || e.disabled) continue
    const id = ++n
    e.setAttribute('data-abyss-ai', id)
    const tag = e.tagName.toLowerCase()
    const role = e.getAttribute('role')
    let kind = role || (tag === 'input' ? 'field:' + (e.type || 'text') : tag === 'a' ? 'link' : tag === 'textarea' ? 'field:multiline' : tag)
    if (e.isContentEditable && !role) kind = 'editable'
    const label = clip(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || (tag !== 'select' && e.innerText) || e.placeholder || e.title || e.alt || e.name || (tag === 'input' && /button|submit/.test(e.type) && e.value), 80)
    let extra = ''
    if (tag === 'input' || tag === 'textarea') {
      if (e.type === 'password') extra = e.value ? ' value=[filled]' : ' value=[empty]'
      else if (e.type === 'checkbox' || e.type === 'radio') extra = e.checked ? ' checked' : ' unchecked'
      else if (!/button|submit|reset/.test(e.type)) extra = ' value="' + clip(e.value, 80) + '"' + (e.placeholder ? ' placeholder="' + clip(e.placeholder, 40) + '"' : '')
    } else if (tag === 'select') {
      extra = ' selected="' + clip(e.selectedOptions[0] && e.selectedOptions[0].text, 40) + '" options=' + [...e.options].slice(0, 20).map((o) => clip(o.text, 30)).join(' | ')
    } else if (kind === 'editable') extra = ' text="' + clip(e.innerText, 120) + '"'
    else if (tag === 'a') extra = ' -> ' + clip(e.getAttribute('href'), 80)
    if (e.getAttribute('aria-checked')) extra += ' checked=' + e.getAttribute('aria-checked')
    if (e.getAttribute('aria-expanded')) extra += ' expanded=' + e.getAttribute('aria-expanded')
    const inView = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
    out.push('[' + id + '] ' + kind + ' "' + label + '"' + extra + (inView ? '' : ' (off-screen)'))
  }
  const text = (document.body ? document.body.innerText : '').replace(/[\\t ]+/g, ' ').replace(/ *\\n */g, '\\n').replace(/\\n{3,}/g, '\\n\\n').slice(0, 6000)
  const max = Math.max(0, document.documentElement.scrollHeight - innerHeight)
  return { url: location.href, title: document.title, scroll: max ? Math.round(scrollY / max * 100) + '% down' : 'whole page visible', elements: out.join('\\n'), text }
})()`

// Scrolls the element into view and reports where its centre is, and whether a click there lands on it.
const LOCATE = (n: number) => `(() => {
  const e = document.querySelector('[data-abyss-ai="${n}"]')
  if (!e) return null
  e.scrollIntoView({ block: 'center', inline: 'center' })
  const r = e.getBoundingClientRect()
  const x = r.left + r.width / 2, y = r.top + r.height / 2
  const hit = document.elementFromPoint(x, y)
  const label = (e.getAttribute('aria-label') || e.innerText || e.value || e.title || '').replace(/\\s+/g, ' ').trim().slice(0, 80)
  const f = e.closest('form')
  const field = ((e.labels && e.labels[0] && e.labels[0].innerText) || '') + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.name || '') + ' ' + (e.id || '') + ' ' + (e.placeholder || '')
  const search = e.type === 'search' || !!e.closest('[role=search]') || /^(q|query|search|s|search_query|keywords?)$/i.test(e.name || '') || (f && /search/i.test((f.getAttribute('role') || '') + ' ' + (f.action || '') + ' ' + (f.id || '')))
  return { x, y, ok: !!hit && (hit === e || e.contains(hit) || hit.contains(e)), label, tag: e.tagName.toLowerCase(), type: e.type || '', inForm: !!f, search: !!search, ac: e.getAttribute('autocomplete') || '', field: field.replace(/\\s+/g, ' ').trim().slice(0, 120) }
})()`

// Permission rules. Buying and paying are never done by the AI; major actions wait for the user's Allow.
const BUY = /\b(buy|pay|pay now|payment|purchase|checkout|check out|place (your )?order|order now|complete (your )?(order|purchase)|proceed to (payment|checkout)|donate|confirm (and |& )?pay)\b/i
const MONEY_PAGE = /\/(checkout|payment|payments|billing|cart|basket|bag)(\/|\?|$)/i
const CARD_FIELD = (ac: string, field: string) => /^cc-/.test(ac) || /card ?number|cardnumber|\bcvv\b|\bcvc\b|security code|expir|\biban\b|routing|account number/i.test(field)
const MAJOR = /\b(add|create|new|upload|attach|share|invite|follow|join|subscribe|send|submit|post|publish|reply( all)?|comment|delete|remove|erase|trash|archive|transfer|withdraw|confirm|accept|agree|allow|sign ?out|log ?out|sign ?up|register|unsubscribe|book|reserve|apply|save changes|turn in|hand in)\b/i
const BLOCKED = 'Buying and paying are not something the AI may do. Stop here and tell the user to do this step themselves.'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function settle(wc: WebContents) {
  await sleep(500)
  for (let i = 0; i < 40 && !wc.isDestroyed() && wc.isLoading(); i++) await sleep(200)
  await sleep(200)
}

async function locate(wc: WebContents, n: number) {
  const at = await wc.executeJavaScript(LOCATE(Number(n)), true) as { x: number; y: number; ok: boolean; label: string; tag: string; type: string; inForm: boolean; search: boolean; ac: string; field: string } | null
  if (!at) throw new Error(`Element ${n} is not on the page any more. Call read_page again.`)
  await sleep(150) // let scrollIntoView finish
  return at
}

async function mouseClick(wc: WebContents, x: number, y: number) {
  const z = wc.getZoomFactor()
  const p = { x: Math.round(x * z), y: Math.round(y * z) }
  wc.sendInputEvent({ type: 'mouseMove', ...p })
  wc.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 })
  wc.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 })
}

const KEYS: Record<string, string> = { enter: 'Enter', return: 'Enter', tab: 'Tab', esc: 'Escape', escape: 'Escape', backspace: 'Backspace', delete: 'Delete', space: 'Space', up: 'Up', down: 'Down', left: 'Left', right: 'Right', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', pageup: 'PageUp', pagedown: 'PageDown', home: 'Home', end: 'End' }
function pressKey(wc: WebContents, combo: string) {
  const parts = combo.split('+').map((s) => s.trim()).filter(Boolean)
  const key = parts.pop() ?? ''
  const modifiers = parts.map((m) => m.toLowerCase()).map((m) => (m === 'ctrl' ? 'control' : m === 'cmd' ? 'meta' : m)) as Electron.InputEvent['modifiers']
  const keyCode = KEYS[key.toLowerCase()] ?? key
  wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  if (!modifiers?.some((m) => m === 'control' || m === 'alt' || m === 'meta')) {
    const ch = keyCode === 'Enter' ? '\r' : keyCode === 'Space' ? ' ' : keyCode.length === 1 ? keyCode : ''
    if (ch) wc.sendInputEvent({ type: 'char', keyCode: ch, modifiers })
  }
  wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
}

export async function runTool(host: AgentHost, name: string, a: Record<string, any>): Promise<ToolResult> {
  try {
    if (name === 'list_tabs') {
      const tabs = host.tabs()
      return { text: tabs.map((t) => `tab ${t.id}${t.active ? ' (in front)' : ''}: ${t.title} — ${t.url}`).join('\n') || 'No web pages are open.' }
    }
    if (name === 'open_tab') {
      const id = await host.open(String(a.url))
      return { text: `Opened tab ${id}. Call read_page to see it.` }
    }
    if (name === 'browser') return { text: await host.browser(String(a.action), a) }
    if (name === 'image_search') return { text: await host.imageSearch(String(a.query ?? ''), Number(a.count) || 10, a.wide !== false) }
    if (name === 'image_view') return { text: 'Here is the picture.', image: await host.imageView({ url: a.url, file: a.file }) }
    if (name === 'image_edit') {
      const { url, file, ...ops } = a
      const r = await host.imageEdit({ url, file }, ops)
      return { text: `Saved as ${r.file} (${r.width}x${r.height}). Use it as a background with {"file": "${r.file}"}.`, image: r.preview }
    }
    if (name === 'skill_save') {
      const exists = !!skills.get(String(a.name))
      if (!(await host.confirm(`${exists ? 'Update' : 'Save'} the skill "${skills.slug(a.name)}"? (${String(a.description ?? '').slice(0, 80)})`))) return { text: 'The user did not want this skill saved.', error: true }
      const s = skills.save(a.name, a.description, a.instructions); return { text: `Saved skill "${s.name}". The user can run it later with /${s.name}.` } }
    if (name === 'skill_read') {
      const s = skills.get(String(a.name))
      return s ? { text: `Skill ${s.name} — ${s.description}

${s.instructions}` } : { text: `No skill called "${a.name}". Saved skills:
${skills.index()}`, error: true }
    }
    if (name === 'skill_delete') {
      if (!skills.get(String(a.name))) return { text: `No skill called "${a.name}".`, error: true }
      if (!(await host.confirm(`Delete the skill "${a.name}"?`))) return { text: 'The user kept the skill.', error: true }
      skills.remove(String(a.name))
      return { text: `Deleted skill "${a.name}".` }
    }
    if (name === 'canvas') {
      const data = await canvas.api(await host.canvas(), String(a.path), 3)
      const s = JSON.stringify(data)
      return { text: s.length > 20000 ? s.slice(0, 20000) + ' …(cut; ask for fewer items with per_page or a narrower path)' : s }
    }
    if (name === 'navigate') {
      host.navigate(Number(a.tab_id), String(a.url))
      await settle(await host.show(Number(a.tab_id)))
      return { text: 'Loaded. Call read_page to see it.' }
    }
    const wc = await host.show(Number(a.tab_id))
    switch (name) {
      case 'read_page': {
        const s = await wc.executeJavaScript(SNAPSHOT, true) as { url: string; title: string; scroll: string; elements: string; text: string }
        return { text: `Tab ${a.tab_id}: ${s.title}\nAddress: ${s.url}\nScroll: ${s.scroll}\n\nControls:\n${s.elements || '(none)'}\n\nText on the page:\n${s.text}` }
      }
      case 'click': {
        const at = await locate(wc, a.element)
        if (BUY.test(at.label)) return { text: BLOCKED, error: true }
        const risky = MAJOR.test(at.label) || (at.type === 'submit' && at.inForm && !at.search) || MONEY_PAGE.test(wc.getURL())
        if (risky && !(await host.confirm(`Click "${at.label || at.tag}"?`))) return { text: 'The user did not allow this click. Ask them what to do instead.', error: true }
        if (at.ok) await mouseClick(wc, at.x, at.y)
        else await wc.executeJavaScript(`document.querySelector('[data-abyss-ai="${Number(a.element)}"]')?.click()`, true) // covered by something: click it directly
        await settle(wc)
        return { text: `Clicked "${at.label || at.tag}".` }
      }
      case 'type': {
        const at = await locate(wc, a.element)
        if (CARD_FIELD(at.ac, at.field)) return { text: 'Card and bank details are typed by the user only. ' + BLOCKED, error: true }
        if (a.submit && at.inForm && !at.search && !(await host.confirm(`Type into "${at.label || at.field || at.tag}" and send the form?`))) {
          return { text: 'The user did not allow sending this form. Type without submit, or ask them.', error: true }
        }
        if (at.ok) await mouseClick(wc, at.x, at.y)
        await wc.executeJavaScript(`(() => {
          const e = document.querySelector('[data-abyss-ai="${Number(a.element)}"]')
          if (!e) return
          e.focus()
          if (${a.append ? 'true' : 'false'}) { if ('selectionStart' in e && e.value != null) e.setSelectionRange(e.value.length, e.value.length); return }
          if (typeof e.select === 'function') e.select()
          else if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
        })()`, true)
        await sleep(80)
        wc.insertText(String(a.text))
        if (a.submit) { await sleep(120); pressKey(wc, 'Enter') }
        await settle(wc)
        return { text: `Typed into "${at.label || at.tag}"${a.submit ? ' and pressed Enter' : ''}.` }
      }
      case 'select_option': {
        const ok = await wc.executeJavaScript(`(() => {
          const e = document.querySelector('[data-abyss-ai="${Number(a.element)}"]')
          if (!e || e.tagName !== 'SELECT') return 'not a dropdown'
          const want = ${JSON.stringify(String(a.option ?? '').toLowerCase())}
          const o = [...e.options].find((o) => o.text.trim().toLowerCase() === want) || [...e.options].find((o) => o.text.toLowerCase().includes(want))
          if (!o) return 'no such option'
          e.value = o.value
          e.dispatchEvent(new Event('input', { bubbles: true }))
          e.dispatchEvent(new Event('change', { bubbles: true }))
          return 'ok'
        })()`, true)
        if (ok !== 'ok') return { text: `Couldn't choose it: ${ok}.`, error: true }
        await settle(wc)
        return { text: `Chose "${a.option}".` }
      }
      case 'press_key': {
        // Enter in a form field (not a search box) sends the form: that needs the user's Allow
        if (/^(enter|return)$/i.test(String(a.key).trim())) {
          const f = await wc.executeJavaScript(`(() => { const e = document.activeElement; if (!e || !e.closest) return null; const f = e.closest('form'); if (!f || e.tagName === 'TEXTAREA') return null; const s = e.type === 'search' || !!e.closest('[role=search]') || /^(q|query|search|s|search_query|keywords?)$/i.test(e.name || ''); return s ? null : (e.getAttribute('aria-label') || e.name || 'this form') })()`, true).catch(() => null)
          if (f && !(await host.confirm(`Press Enter to send "${f}"?`))) return { text: 'The user did not allow sending the form. Ask them what to do instead.', error: true }
        }
        pressKey(wc, String(a.key))
        await settle(wc)
        return { text: `Pressed ${a.key}.` }
      }
      case 'scroll': {
        const [w, h] = await wc.executeJavaScript('[innerWidth, innerHeight]', true) as [number, number]
        const z = wc.getZoomFactor()
        wc.sendInputEvent({ type: 'mouseWheel', x: Math.round((w / 2) * z), y: Math.round((h / 2) * z), deltaX: 0, deltaY: (a.direction === 'up' ? 1 : -1) * Math.round(h * 0.8) })
        await sleep(400)
        return { text: `Scrolled ${a.direction}. Call read_page to see what is there now.` }
      }
      case 'screenshot': {
        const img = await wc.capturePage()
        const small = img.getSize().width > 1280 ? img.resize({ width: 1280 }) : img
        return { text: `Screenshot of tab ${a.tab_id}.`, image: 'data:image/jpeg;base64,' + small.toJPEG(70).toString('base64') }
      }
    }
    return { text: 'Unknown tool ' + name, error: true }
  } catch (e: any) {
    return { text: String(e?.message ?? e), error: true }
  }
}
