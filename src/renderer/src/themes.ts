// Theme = a set of design tokens. The UI only reads CSS variables, so a theme is pure data.
export interface Theme {
  id: string
  name: string
  tagline: string
  light?: boolean
  vars: Record<string, string>
  wallpaper: 'ripple' | 'aurora' | 'grid' | 'sun' | 'calm' | 'snow' | 'pixel' | 'chamber'
}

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

export const themeById = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0]

export function applyTheme(t: Theme): void {
  const r = document.documentElement
  for (const [k, v] of Object.entries(t.vars)) r.style.setProperty(k, v)
  r.dataset.theme = t.id
  r.dataset.light = t.light ? '1' : ''
  window.abyss.call('setTitleBar', t.vars['--bg'], t.vars['--muted'])
}
