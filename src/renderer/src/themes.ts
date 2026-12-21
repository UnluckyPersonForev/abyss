// Theme = a set of design tokens. The UI only reads CSS variables, so a theme is pure data.
import { call } from './api'
export interface Theme {
  id: string
  name: string
  tagline: string
  light?: boolean
  vars: Record<string, string>
  wallpaper: 'ripple' | 'aurora' | 'grid' | 'sun' | 'calm' | 'snow' | 'pixel' | 'chamber'
  bg?: ThemeBg // its own background instead of the pattern (custom themes)
}
export interface ThemeBg { kind: 'image' | 'svg' | 'css'; value: string; dim?: number }

const base = (v: Record<string, string>) => v

export const THEMES: Theme[] = [
  {
    id: 'abyss',
    name: 'Abyss',
    tagline: 'Deep navy, cyan→magenta glow',
    wallpaper: 'ripple',
    vars: base({
      '--bg': '#060914',
      '--bg-2': '#0a1022',
      '--panel': '#0d1530',
      '--panel-2': '#111c3d',
      '--line': '#1a2850',
      '--text': '#d6e4ff',
      '--muted': '#7f93bd',
      '--accent': '#22d3ee',
      '--accent-2': '#e879f9',
      '--ok': '#3ddc97',
      '--warn': '#fbbf24',
      '--bad': '#fb7185',
      '--glow': '0 0 18px rgba(34, 211, 238, .35)',
      '--grad': 'linear-gradient(135deg, #22d3ee, #8b7cff 55%, #e879f9)',
      '--font': '"Space Grotesk", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
      '--mono': '"JetBrains Mono", "Cascadia Mono", Consolas, monospace',
      '--radius': '10px'
    })
  },
  {
    id: 'ion',
    name: 'Ion',
    tagline: 'Calm graphite, violet accent',
    wallpaper: 'calm',
    vars: base({
      '--bg': '#121317',
      '--bg-2': '#17181d',
      '--panel': '#1c1d24',
      '--panel-2': '#23242d',
      '--line': '#2c2e3a',
      '--text': '#e6e6ee',
      '--muted': '#8d8fa3',
      '--accent': '#8b7cff',
      '--accent-2': '#3ddc97',
      '--ok': '#3ddc97',
      '--warn': '#f5c451',
      '--bad': '#ff6b81',
      '--glow': '0 0 0 transparent',
      '--grad': 'linear-gradient(135deg, #8b7cff, #a99cff)',
      '--font': '"Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
      '--mono': '"JetBrains Mono", "Cascadia Mono", Consolas, monospace',
      '--radius': '12px'
    })
  },
  {
    id: 'cartridge',
    name: 'Cartridge',
    tagline: 'Retro bone & ink, signal yellow',
    light: true,
    wallpaper: 'grid',
    vars: base({
      '--bg': '#efe9dc',
      '--bg-2': '#e6dfcf',
      '--panel': '#f7f3ea',
      '--panel-2': '#ece5d4',
      '--line': '#c9bfa8',
      '--text': '#1d1b16',
      '--muted': '#6e675a',
      '--accent': '#127a7a',
      '--accent-2': '#f2b705',
      '--ok': '#2f8f4e',
      '--warn': '#c98a00',
      '--bad': '#c2410c',
      '--glow': '3px 3px 0 #1d1b16',
      '--grad': 'linear-gradient(135deg, #f2b705, #127a7a)',
      '--font': '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif',
      '--mono': '"IBM Plex Mono", Consolas, monospace',
      '--radius': '4px'
    })
  },
  {
    id: 'aurora',
    name: 'Aurora',
    tagline: 'Polar night, green-teal ribbons',
    wallpaper: 'aurora',
    vars: base({
      '--bg': '#050d0e',
      '--bg-2': '#081517',
      '--panel': '#0b1c1f',
      '--panel-2': '#0f2629',
      '--line': '#16373b',
      '--text': '#d4f5ec',
      '--muted': '#7aa39a',
      '--accent': '#34f5a4',
      '--accent-2': '#7c6cff',
      '--ok': '#34f5a4',
      '--warn': '#f4d35e',
      '--bad': '#ff6f91',
      '--glow': '0 0 18px rgba(52, 245, 164, .3)',
      '--grad': 'linear-gradient(135deg, #34f5a4, #22c1c3 50%, #7c6cff)',
      '--font': '"Space Grotesk", "Segoe UI Variable", system-ui, sans-serif',
      '--mono': '"JetBrains Mono", Consolas, monospace',
      '--radius': '10px'
    })
  },
  {
    id: 'synthwave',
    name: 'Synthwave',
    tagline: 'Sunset grid, hot pink & purple',
    wallpaper: 'sun',
    vars: base({
      '--bg': '#0f0720',
      '--bg-2': '#160a2e',
      '--panel': '#1c0d3a',
      '--panel-2': '#251249',
      '--line': '#3a1d6b',
      '--text': '#fbe6ff',
      '--muted': '#b48fd4',
      '--accent': '#ff4fd8',
      '--accent-2': '#ffb84f',
      '--ok': '#4fffc1',
      '--warn': '#ffb84f',
      '--bad': '#ff5470',
      '--glow': '0 0 20px rgba(255, 79, 216, .4)',
      '--grad': 'linear-gradient(135deg, #ffb84f, #ff4fd8 50%, #8a4fff)',
      '--font': '"Chakra Petch", "Space Grotesk", "Segoe UI", system-ui, sans-serif',
      '--mono': '"JetBrains Mono", Consolas, monospace',
      '--radius': '6px'
    })
  },
  {
    id: 'pixel',
    name: '8-Bit',
    tagline: 'Pixel font, console palette, chunky edges',
    wallpaper: 'pixel',
    vars: base({
      '--bg': '#0f0f23',
      '--bg-2': '#16163a',
      '--panel': '#1d1d4a',
      '--panel-2': '#29296b',
      '--line': '#3c3c8c',
      '--text': '#f8f8f8',
      '--muted': '#a4a4d8',
      '--accent': '#5cdb5c',
      '--accent-2': '#fcd000',
      '--ok': '#5cdb5c',
      '--warn': '#fcd000',
      '--bad': '#f83800',
      '--glow': '4px 4px 0 #000000',
      '--grad': 'linear-gradient(90deg, #5cdb5c 0 33%, #fcd000 33% 66%, #f83800 66%)',
      '--font': '"IBM Plex Mono", Consolas, monospace',
      '--mono': '"IBM Plex Mono", Consolas, monospace',
      '--radius': '0px'
    })
  },
  {
    id: 'chamber',
    name: 'Test Chamber',
    tagline: 'Dark chamber panels, blue & orange portals',
    wallpaper: 'chamber',
    vars: base({
      '--bg': '#0d0f12',
      '--bg-2': '#14171b',
      '--panel': '#1a1e23',
      '--panel-2': '#22272d',
      '--line': '#2e343c',
      '--text': '#e6ebf0',
      '--muted': '#8a95a3',
      '--accent': '#2a9dff',
      '--accent-2': '#ff9a1f',
      '--ok': '#3ccf7a',
      '--warn': '#ff9a1f',
      '--bad': '#ff4d3d',
      '--glow': '0 0 16px rgba(42, 157, 255, .45)',
      '--grad': 'linear-gradient(90deg, #2a9dff, #6cbcff 45%, #ffb85c 55%, #ff9a1f)',
      '--font': '"Barlow", "Segoe UI", system-ui, sans-serif',
      '--mono': '"JetBrains Mono", Consolas, monospace',
      '--radius': '3px'
    })
  },
  {
    id: 'frost',
    name: 'Frost',
    tagline: 'Clean light glass, ice blue',
    light: true,
    wallpaper: 'snow',
    vars: base({
      '--bg': '#eef3fa',
      '--bg-2': '#e4ebf5',
      '--panel': '#ffffff',
      '--panel-2': '#f2f6fc',
      '--line': '#d3ddec',
      '--text': '#0f1b2d',
      '--muted': '#5d6f8a',
      '--accent': '#2563eb',
      '--accent-2': '#06b6d4',
      '--ok': '#059669',
      '--warn': '#d97706',
      '--bad': '#e11d48',
      '--glow': '0 4px 16px rgba(37, 99, 235, .15)',
      '--grad': 'linear-gradient(135deg, #2563eb, #06b6d4)',
      '--font': '"Inter", "Segoe UI Variable", system-ui, sans-serif',
      '--mono': '"JetBrains Mono", Consolas, monospace',
      '--radius': '12px'
    })
  }
]

export const themeById = (id: string) => allThemes().find((t) => t.id === id) ?? THEMES[0]

export function applyTheme(t: Theme): void {
  const r = document.documentElement
  for (const [k, v] of Object.entries(t.vars)) r.style.setProperty(k, v)
  r.dataset.theme = t.id
  r.dataset.light = t.light ? '1' : ''
  window.abyss.call('setTitleBar', t.vars['--bg'], t.vars['--muted'])
  window.abyss.call('setLayerTheme', t.vars) // right-click menus, tooltips and dialogs use the same colours
}

// ---- custom themes: made in the Theme Studio or by the AI, saved in settings.customThemes ----
export const WALLPAPERS: { id: Theme['wallpaper']; label: string }[] = [
  { id: 'ripple', label: 'Ripples' }, { id: 'aurora', label: 'Aurora' }, { id: 'grid', label: 'Neon grid' }, { id: 'sun', label: 'Sunset' },
  { id: 'calm', label: 'Calm' }, { id: 'snow', label: 'Snow' }, { id: 'pixel', label: 'Pixels' }, { id: 'chamber', label: 'Test chamber' }
]
export const FONTS: { id: string; css: string }[] = [
  { id: 'Space Grotesk', css: '"Space Grotesk", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif' },
  { id: 'Inter', css: '"Inter", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif' },
  { id: 'IBM Plex Sans', css: '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif' },
  { id: 'Barlow', css: '"Barlow", "Segoe UI", system-ui, sans-serif' },
  { id: 'Chakra Petch', css: '"Chakra Petch", "Segoe UI", system-ui, sans-serif' },
  { id: 'Press Start 2P', css: '"Press Start 2P", monospace' },
  { id: 'Segoe UI', css: '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif' }
]
/** The editable part of a theme — what the studio shows and what the AI writes. */
export interface ThemeSpec {
  name: string
  tagline?: string
  light?: boolean
  wallpaper?: string
  font?: string
  radius?: number
  colors: { bg: string; bg2: string; panel: string; panel2: string; line: string; text: string; muted: string; accent: string; accent2: string; ok?: string; warn?: string; bad?: string }
  /** Own background: file (a stored picture), image_url (downloaded and stored first), svg artwork, or css gradients. */
  background?: { file?: string; image_url?: string; svg?: string; css?: string; dim?: number }
}
export const COLOR_FIELDS: [keyof ThemeSpec['colors'], string][] = [
  ['bg', 'Background'], ['bg2', 'Background 2'], ['panel', 'Panels'], ['panel2', 'Panels 2'], ['line', 'Lines'],
  ['text', 'Text'], ['muted', 'Quiet text'], ['accent', 'Accent'], ['accent2', 'Accent 2']
]

let custom: Theme[] = []
export const setCustomThemes = (list: Theme[] | undefined) => { custom = list ?? [] }
export const allThemes = () => [...THEMES, ...custom]
export const isCustom = (id: string) => custom.some((t) => t.id === id)

const hex = (v: unknown, fallback: string) => {
  const s = String(v ?? '').trim()
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('').toLowerCase()
  return fallback
}
const rgba = (h: string, a: number) => `rgba(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)}, ${a})`

/** The spec's background as a safe ThemeBg: SVG is shown as an <img>, so its scripts never run; CSS may only hold gradients. */
export function bgFromSpec(b: ThemeSpec['background']): ThemeBg | undefined {
  if (!b) return undefined
  const dim = Math.max(0, Math.min(80, Math.round(Number(b.dim ?? 25)) || 0))
  if (b.file && /^bg-[a-z0-9]+\.(jpg|png|webp|gif|avif)$/.test(b.file)) return { kind: 'image', value: b.file, dim }
  const svg = String(b.svg ?? '').trim()
  if (/^<svg[\s>]/i.test(svg) && svg.length < 400_000) return { kind: 'svg', value: svg, dim }
  const css = String(b.css ?? '').trim()
  if (css && css.length < 4000 && !/url\s*\(|expression|;|[{}]/i.test(css) && /gradient\(/i.test(css)) return { kind: 'css', value: css, dim }
  return undefined
}

/** Downloads a background picture the AI named by address, so the theme keeps working offline. */
export async function resolveSpecBg(spec: ThemeSpec): Promise<ThemeSpec> {
  const b = spec.background
  if (!b?.image_url || b.file) return spec
  try {
    const file = await call<string>('themeAssetFromUrl', b.image_url)
    return { ...spec, background: { ...b, file, image_url: undefined } }
  } catch {
    return { ...spec, background: b.svg || b.css ? { ...b, image_url: undefined } : undefined } // fall back to its colours
  }
}

/** Builds a full, safe theme from a spec: bad colours fall back, glow and gradient are derived. */
export function fromSpec(spec: Partial<ThemeSpec>, id = 'custom-' + Date.now().toString(36)): Theme {
  const light = !!spec.light
  const base = (light ? THEMES.find((t) => t.light) : THEMES[0])!.vars
  const c = spec.colors ?? ({} as ThemeSpec['colors'])
  const accent = hex(c.accent, base['--accent'])
  const accent2 = hex(c.accent2, base['--accent-2'])
  const radius = Math.max(0, Math.min(20, Math.round(Number(spec.radius ?? 10)) || 0))
  return {
    id,
    name: String(spec.name || 'My theme').slice(0, 40),
    tagline: String(spec.tagline || 'Made by you').slice(0, 60),
    light,
    wallpaper: (WALLPAPERS.find((w) => w.id === spec.wallpaper)?.id ?? (light ? 'snow' : 'ripple')) as Theme['wallpaper'],
    bg: bgFromSpec(spec.background),
    vars: {
      '--bg': hex(c.bg, base['--bg']),
      '--bg-2': hex(c.bg2, base['--bg-2']),
      '--panel': hex(c.panel, base['--panel']),
      '--panel-2': hex(c.panel2, base['--panel-2']),
      '--line': hex(c.line, base['--line']),
      '--text': hex(c.text, base['--text']),
      '--muted': hex(c.muted, base['--muted']),
      '--accent': accent,
      '--accent-2': accent2,
      '--ok': hex(c.ok, base['--ok']),
      '--warn': hex(c.warn, base['--warn']),
      '--bad': hex(c.bad, base['--bad']),
      '--glow': light ? `0 4px 16px ${rgba(accent, 0.18)}` : `0 0 18px ${rgba(accent, 0.35)}`,
      '--grad': `linear-gradient(135deg, ${accent}, ${accent2})`,
      '--font': (FONTS.find((f) => f.id === spec.font) ?? FONTS[0]).css,
      '--mono': '"JetBrains Mono", "Cascadia Mono", Consolas, monospace',
      '--radius': radius + 'px'
    }
  }
}

export function toSpec(t: Theme): ThemeSpec {
  const v = t.vars
  return {
    name: t.name, tagline: t.tagline, light: !!t.light, wallpaper: t.wallpaper,
    font: (FONTS.find((f) => f.css.split(',')[0] === v['--font']?.split(',')[0]) ?? FONTS[0]).id,
    radius: parseInt(v['--radius'] ?? '10', 10),
    background: t.bg ? { [t.bg.kind === 'image' ? 'file' : t.bg.kind]: t.bg.value, dim: t.bg.dim } : undefined,
    colors: {
      bg: v['--bg'], bg2: v['--bg-2'], panel: v['--panel'], panel2: v['--panel-2'], line: v['--line'], text: v['--text'],
      muted: v['--muted'], accent: v['--accent'], accent2: v['--accent-2'], ok: v['--ok'], warn: v['--warn'], bad: v['--bad']
    }
  }
}

/** Opens the Theme Studio (App listens): a fresh theme, an existing one to edit, or a spec from the AI. */
export const openThemeStudio = (detail: { id?: string; spec?: ThemeSpec } = {}) => window.dispatchEvent(new CustomEvent('abyss-theme-studio', { detail }))
