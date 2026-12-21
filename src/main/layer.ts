// A transparent view kept above everything (pages included) that draws the app's own right-click menus,
// tooltips and small dialogs, styled with the current theme — instead of Windows' plain ones.
// Menus and dialogs cover the whole window (so a click outside closes them); a tooltip covers only itself.
// The page reports a choice by changing its title (a data: page can't change its hash), so it needs no preload or IPC.
import { WebContentsView, screen, type BaseWindow, type MenuItemConstructorOptions, MenuItem, type WebContents } from 'electron'

type Tpl = MenuItemConstructorOptions | MenuItem
interface Row { id?: number; label?: string; sep?: boolean; enabled?: boolean; checked?: boolean; radio?: boolean; accel?: string; sub?: Row[]; img?: string }

const ROLES: Record<string, [string, string, (wc: WebContents) => void]> = {
  undo: ['Undo', 'Ctrl+Z', (w) => w.undo()], redo: ['Redo', 'Ctrl+Y', (w) => w.redo()],
  cut: ['Cut', 'Ctrl+X', (w) => w.cut()], copy: ['Copy', 'Ctrl+C', (w) => w.copy()],
  paste: ['Paste', 'Ctrl+V', (w) => w.paste()], selectall: ['Select all', 'Ctrl+A', (w) => w.selectAll()]
}

const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden;font:13px var(--font,"Segoe UI",system-ui,sans-serif);color:var(--text,#d6e4ff);user-select:none;-webkit-user-select:none}
.m{position:fixed;min-width:210px;max-width:360px;padding:5px;border-radius:12px;background:var(--panel,#0d1530);border:1px solid var(--line,#1a2850);box-shadow:0 18px 50px rgba(0,0,0,.5),var(--glow,none);animation:in .12s ease-out}
@keyframes in{from{opacity:0;transform:translateY(-3px) scale(.98)}to{opacity:1;transform:none}}
.i{display:flex;align-items:center;gap:10px;height:30px;padding:0 10px 0 8px;border-radius:7px;cursor:default;white-space:nowrap}
.i .c{width:16px;flex:none;color:var(--accent,#22d3ee);text-align:center}
.i img{height:24px;max-width:64px;border-radius:4px;border:1px solid var(--line,#1a2850);flex:none}
.i.tall{height:34px}
.h{padding:6px 10px 4px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted,#7f93bd)}
.i .l{flex:1;overflow:hidden;text-overflow:ellipsis}
.i .k{color:var(--muted,#7f93bd);font-size:11.5px;margin-left:18px}
.i .s{color:var(--muted,#7f93bd)}
.i.hi{background:color-mix(in srgb,var(--accent,#22d3ee) 14%,var(--panel-2,#111c3d))}
.i.off{opacity:.42}
.sep{height:1px;margin:5px 8px;background:var(--line,#1a2850)}
.tip{position:fixed;left:0;top:0;max-width:300px;padding:6px 10px;border-radius:8px;background:var(--panel-2,#111c3d);border:1px solid var(--line,#1a2850);color:var(--text,#d6e4ff);font-size:12px;line-height:1.4;box-shadow:0 8px 24px rgba(0,0,0,.4);white-space:pre-line;animation:fade .12s ease-out}
@keyframes fade{from{opacity:0}to{opacity:1}}
.dim{position:fixed;inset:0;background:rgba(0,0,0,.35);display:grid;place-items:center;animation:fade .12s}
.d{width:min(440px,calc(100vw - 40px));padding:18px 20px;border-radius:16px;background:var(--panel,#0d1530);border:1px solid color-mix(in srgb,var(--accent,#22d3ee) 40%,var(--line,#1a2850));box-shadow:0 24px 70px rgba(0,0,0,.55),var(--glow,none);animation:in .16s ease-out}
.d .t{display:flex;align-items:center;gap:12px;font-size:16px;font-weight:600;margin-bottom:8px}
.d .t img{width:36px;height:36px;border-radius:8px}
.d p{margin:0 0 6px;color:var(--muted,#7f93bd);line-height:1.5;white-space:pre-line}
.d .b{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
.d button{all:unset;padding:8px 16px;border-radius:9px;border:1px solid var(--line,#1a2850);background:var(--bg-2,#0a1022);cursor:pointer;font-weight:600}
.d button:hover{border-color:var(--accent,#22d3ee)}
.d button.p{background:var(--grad,#22d3ee);color:#061018;border-color:transparent}
.d button:focus-visible{outline:2px solid var(--accent,#22d3ee);outline-offset:2px}
</style></head><body><script>
let open=[] // stack of menus: {el, rows, hi}
const send=(h)=>{document.title=h+':'+Date.now()}
const closeFrom=(i)=>{while(open.length>i){open.pop().el.remove()}}
function menu(rows,x,y,depth){
  closeFrom(depth)
  const el=document.createElement('div');el.className='m';document.body.appendChild(el)
  const st={el,rows,hi:-1};open.push(st)
  rows.forEach((r,i)=>{
    if(r.sep){const s=document.createElement('div');s.className='sep';el.appendChild(s);return}
    const it=document.createElement('div');it.className='i'+(r.enabled===false?' off':'')
    if(r.img)it.classList.add('tall')
    it.innerHTML='<span class="c"></span>'+(r.img?'<img>':'')+'<span class="l"></span>'+(r.accel?'<span class="k"></span>':'')+(r.sub?'<span class="s">›</span>':'')
    it.querySelector('.c').textContent=r.checked?(r.radio?'●':'✓'):''
    it.querySelector('.l').textContent=r.label||''
    if(r.img)it.querySelector('img').src=r.img
    if(r.accel)it.querySelector('.k').textContent=r.accel
    it.onmouseenter=()=>{hl(depth,i);if(r.sub&&r.enabled!==false)openSub(depth,i);else closeFrom(depth+1)}
    it.onmousedown=(e)=>{e.preventDefault();e.stopPropagation();act(depth,i)}
    el.appendChild(it)
  })
  const W=innerWidth,H=innerHeight,b=el.getBoundingClientRect()
  el.style.left=Math.max(4,Math.min(x,W-b.width-4))+'px'
  el.style.top=Math.max(4,Math.min(y,H-b.height-4))+'px'
  return st
}
function items(d){return [...open[d].el.children].filter((n)=>!n.classList.contains('h'))}
function hl(d,i){const s=open[d];if(!s)return;s.hi=i;items(d).forEach((n,j)=>n.classList.toggle('hi',j===i&&!s.rows[j].sep))}
function openSub(d,i){const r=open[d].rows[i];const b=items(d)[i].getBoundingClientRect();const st=menu(r.sub,b.right+2,b.top-5,d+1);
  const sb=st.el.getBoundingClientRect();if(sb.left<b.right)st.el.style.left=Math.max(4,b.left-sb.width-2)+'px'}
function act(d,i){const r=open[d].rows[i];if(!r||r.sep||r.enabled===false)return;if(r.sub){openSub(d,i);hl(d+1,first(d+1,1));return}send('#pick:'+r.id)}
function first(d,dir,from){const rows=open[d].rows;let i=from==null?(dir>0?-1:rows.length):from;for(let n=0;n<rows.length;n++){i=(i+dir+rows.length)%rows.length;if(!rows[i].sep&&rows[i].enabled!==false)return i}return -1}
window.showMenu=(rows,x,y,vars,o)=>{theme(vars);document.body.innerHTML='';open=[];const st=menu(rows,x,y,0);if(o&&o.title){const h=document.createElement('div');h.className='h';h.textContent=o.title;st.el.prepend(h);st.el.style.top=Math.max(4,Math.min(parseFloat(st.el.style.top),innerHeight-st.el.getBoundingClientRect().height-4))+'px'}if(o&&o.highlightFirst)hl(0,first(0,1))}
window.showTip=(text,vars)=>{theme(vars);document.body.innerHTML='';open=[];const t=document.createElement('div');t.className='tip';t.textContent=text;document.body.appendChild(t);const b=t.getBoundingClientRect();return {w:Math.ceil(b.width),h:Math.ceil(b.height)}}
window.showDialog=(o,vars)=>{theme(vars);document.body.innerHTML='';open=[]
  const dim=document.createElement('div');dim.className='dim';const d=document.createElement('div');d.className='d';dim.appendChild(d)
  const t=document.createElement('div');t.className='t';if(o.icon){const im=document.createElement('img');im.src=o.icon;t.appendChild(im)};const tt=document.createElement('span');tt.textContent=o.message;t.appendChild(tt);d.appendChild(t)
  if(o.detail){const p=document.createElement('p');p.textContent=o.detail;d.appendChild(p)}
  const bb=document.createElement('div');bb.className='b';o.buttons.forEach((label,i)=>{const b=document.createElement('button');b.textContent=label;if(i===o.defaultId)b.className='p';b.onclick=()=>send('#btn:'+i);bb.appendChild(b)});bb.append(...[...bb.children].reverse())
  d.appendChild(bb);document.body.appendChild(dim);dim.onmousedown=(e)=>{if(e.target===dim)send('#btn:'+o.cancelId)};setTimeout(()=>bb.querySelector('.p')?.focus(),30)
  window.__cancel=o.cancelId}
function theme(v){for(const k in v||{})document.documentElement.style.setProperty(k,v[k])}
document.addEventListener('mousedown',()=>{if(open.length)send('#close')})
document.addEventListener('contextmenu',(e)=>e.preventDefault())
document.addEventListener('keydown',(e)=>{
  if(document.querySelector('.dim')){if(e.key==='Escape')send('#btn:'+window.__cancel);return}
  if(!open.length)return
  const d=open.length-1,s=open[d]
  if(e.key==='Escape'){if(d>0){closeFrom(d)}else send('#close')}
  else if(e.key==='ArrowDown'){hl(d,first(d,1,s.hi<0?-1:s.hi))}
  else if(e.key==='ArrowUp'){hl(d,first(d,-1,s.hi<0?s.rows.length:s.hi))}
  else if(e.key==='ArrowRight'){const r=s.rows[s.hi];if(r&&r.sub){openSub(d,s.hi);hl(d+1,first(d+1,1))}}
  else if(e.key==='ArrowLeft'&&d>0){closeFrom(d)}
  else if(e.key==='Enter'||e.key===' '){e.preventDefault();act(d,s.hi)}
})
</script></body></html>`

export class Layer {
  private view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } })
  private ready: Promise<unknown>
  private actions = new Map<number, () => void>()
  private seq = 1
  private mode: 'none' | 'menu' | 'tip' | 'dialog' = 'none'
  private dialogDone: ((i: number) => void) | null = null
  private tipTimer: NodeJS.Timeout | null = null
  vars: Record<string, string> = {} // the current theme's CSS variables (sent by the UI)

  constructor(private win: BaseWindow) {
    this.view.setBackgroundColor('#00000000')
    this.ready = this.view.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML))
    this.view.webContents.on('page-title-updated', (e, h) => {
      e.preventDefault()
      const m = /^#(pick|btn|close):?(-?\d+)?/.exec(h)
      if (!m) return
      if (m[1] === 'pick') { const fn = this.actions.get(Number(m[2])); this.hide(); fn?.() }
      else if (m[1] === 'btn') { const done = this.dialogDone; this.dialogDone = null; this.hide(); done?.(Number(m[2])) }
      else this.hide()
    })
    win.on('blur', () => { if (this.mode === 'menu' || this.mode === 'tip') this.hide() })
    win.on('resize', () => { if (this.mode !== 'none' && this.mode !== 'dialog') this.hide() })
  }

  private top(bounds: Electron.Rectangle) {
    this.win.contentView.addChildView(this.view) // (re)adding puts it above every page view
    this.view.setBounds(bounds)
  }
  private full() { const b = this.win.getContentBounds(); return { x: 0, y: 0, width: b.width, height: b.height } }

  hide(): void {
    if (this.tipTimer) { clearTimeout(this.tipTimer); this.tipTimer = null }
    if (this.mode === 'none') return
    if (this.mode === 'dialog' && this.dialogDone) { const d = this.dialogDone; this.dialogDone = null; d(-1) }
    this.mode = 'none'
    this.actions.clear()
    this.win.contentView.removeChildView(this.view)
    this.view.webContents.executeJavaScript("document.body.innerHTML=''").catch(() => {})
  }

  private rows(tpl: Tpl[], wc?: WebContents): Row[] {
    const out: Row[] = []
    for (const raw of tpl) {
      const t = raw as MenuItemConstructorOptions & { visible?: boolean }
      if (t.visible === false) continue
      if (t.type === 'separator') { if (out.length && !out[out.length - 1].sep) out.push({ sep: true }); continue }
      const role = t.role ? String(t.role).toLowerCase() : ''
      const r = ROLES[role]
      const id = this.seq++
      const row: Row = { id, img: (t as { img?: string }).img, label: t.label || r?.[0] || role, enabled: t.enabled !== false, accel: r?.[1] ?? (typeof t.accelerator === 'string' ? t.accelerator : undefined), checked: !!t.checked, radio: t.type === 'radio' }
      const sub = t.submenu
      if (sub) row.sub = this.rows(Array.isArray(sub) ? sub : (sub as Electron.Menu).items, wc)
      else if (r) this.actions.set(id, () => { if (wc && !wc.isDestroyed()) r[2](wc) })
      else if (raw instanceof MenuItem) this.actions.set(id, () => (raw.click as unknown as () => void)())
      else if (t.click) { const c = t.click; this.actions.set(id, () => (c as unknown as () => void)()) }
      out.push(row)
    }
    while (out.length && out[out.length - 1].sep) out.pop()
    return out
  }

  /** Shows a right-click style menu at the mouse pointer. Takes the same templates as Electron's Menu. */
  async menu(tpl: Tpl[], wc?: WebContents, opts: { title?: string; highlightFirst?: boolean } = {}): Promise<void> {
    this.hide()
    await this.ready
    const rows = this.rows(tpl, wc)
    if (!rows.length) return
    const c = screen.getCursorScreenPoint()
    const b = this.win.getContentBounds()
    this.mode = 'menu'
    this.top(this.full())
    this.view.webContents.focus()
    await this.view.webContents.executeJavaScript(`showMenu(${JSON.stringify(rows)}, ${c.x - b.x + 2}, ${c.y - b.y + 2}, ${JSON.stringify(this.vars)}, ${JSON.stringify(opts)})`)
  }

  /** A tooltip next to the given box (UI coordinates), or none. */
  tip(text: string | null, box?: { x: number; y: number; width: number; height: number }): void {
    if (this.mode === 'menu' || this.mode === 'dialog') return
    if (!text || !box) { if (this.mode === 'tip') this.hide(); return }
    this.ready.then(async () => {
      const s = (await this.view.webContents.executeJavaScript(`showTip(${JSON.stringify(String(text).slice(0, 400))}, ${JSON.stringify(this.vars)})`)) as { w: number; h: number }
      const full = this.full()
      const w = s.w + 2, h = s.h + 2
      let x = Math.round(box.x + box.width / 2 - w / 2)
      let y = Math.round(box.y + box.height + 6)
      if (y + h > full.height - 4) y = Math.round(box.y - h - 6)
      x = Math.max(4, Math.min(x, full.width - w - 4))
      this.mode = 'tip'
      this.top({ x, y, width: w, height: h })
      if (this.tipTimer) clearTimeout(this.tipTimer)
      this.tipTimer = setTimeout(() => this.tip(null), 8000)
    }).catch(() => {})
  }

  /** A small dialog in the app's style; resolves to the button index (or cancelId when dismissed). */
  async dialog(o: { message: string; detail?: string; buttons: string[]; defaultId?: number; cancelId?: number; icon?: string }): Promise<number> {
    this.hide()
    await this.ready
    const cancelId = o.cancelId ?? o.buttons.length - 1
    this.mode = 'dialog'
    this.top(this.full())
    this.view.webContents.focus()
    const result = new Promise<number>((res) => { this.dialogDone = (i) => res(i < 0 ? cancelId : i) })
    await this.view.webContents.executeJavaScript(`showDialog(${JSON.stringify({ ...o, defaultId: o.defaultId ?? 0, cancelId })}, ${JSON.stringify(this.vars)})`)
    return result
  }
}
