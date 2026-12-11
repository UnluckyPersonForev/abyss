// Game Hub data: the games installed on this PC (Steam, Epic, GOG) and free games, deals and upcoming
// releases from public APIs that need no key (Epic store, GamerPower, CheapShark, Steam store).
// Nothing is sponsored. Lists are cached for an hour; the wishlist is checked every 6 hours while
// Abyss runs, and alerts only ever come for games on it.
import { Notification, shell } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { execFile } from 'child_process'
import * as store from './store'
import type { Deal, FreeGame, OwnedGame, SoonGame, WishItem } from '../shared/types'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36'
const HOUR = 3600_000

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`)
  return (await r.json()) as T
}

const cache = new Map<string, { at: number; data: unknown }>()
async function cached<T>(key: string, maxAge: number, load: () => Promise<T>, force = false): Promise<T> {
  const c = cache.get(key)
  if (!force && c && Date.now() - c.at < maxAge) return c.data as T
  const data = await load()
  cache.set(key, { at: Date.now(), data })
  return data
}

const reg = (args: string[]) => new Promise<string>((res) => execFile('reg', args, { windowsHide: true }, (_e, out) => res(out ?? '')))

// ---------- installed games ----------
// Steam installs tools and runtimes through the same manifests: keep them out of the hub.
const NOT_GAMES = new Set(['228980', '250820', '1905180', '431960', '1070560', '1391110', '1628350', '1493710', '1826330', '2180100'])
const NOT_GAME_NAME = /redistributable|steamvr|proton|runtime|dedicated server|\bsdk\b|soundtrack|wallpaper engine|obs studio|benchmark|steamworks/i

const vdf = (text: string, key: string) => new RegExp(`"${key}"\\s+"([^"]*)"`, 'i').exec(text)?.[1]

let steamRoot = ''
async function steamGames(): Promise<OwnedGame[]> {
  const out = await reg(['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'])
  const root = /SteamPath\s+REG_SZ\s+(.+)/i.exec(out)?.[1]?.trim()
  if (!root) return []
  steamRoot = root
  let libs = [root]
  try {
    const lf = await fs.readFile(join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8')
    libs = [...lf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'))
  } catch { /* single library */ }
  const games: OwnedGame[] = []
  for (const lib of new Set(libs)) {
    let files: string[] = []
    try { files = (await fs.readdir(join(lib, 'steamapps'))).filter((f) => /^appmanifest_\d+\.acf$/.test(f)) } catch { continue }
    for (const f of files) {
      try {
        const t = await fs.readFile(join(lib, 'steamapps', f), 'utf8')
        const id = vdf(t, 'appid')
        const name = vdf(t, 'name')
        if (!id || !name || NOT_GAMES.has(id) || NOT_GAME_NAME.test(name)) continue
        const art = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}`
        games.push({
          id: 'steam:' + id, store: 'steam', name,
          sizeGB: Math.round((+(vdf(t, 'SizeOnDisk') ?? 0) / 1073741824) * 10) / 10,
          lastPlayed: +(vdf(t, 'LastPlayed') ?? 0) * 1000 || undefined,
          art: art + '/library_600x900.jpg', header: art + '/header.jpg',
          launch: 'steam://rungameid/' + id
        })
      } catch { /* unreadable manifest */ }
    }
  }
  return games
}

async function epicGames(): Promise<OwnedGame[]> {
  const dir = join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')
  let files: string[] = []
  try { files = (await fs.readdir(dir)).filter((f) => f.endsWith('.item')) } catch { return [] }
  const games: OwnedGame[] = []
  for (const f of files) {
    try {
      const m = JSON.parse(await fs.readFile(join(dir, f), 'utf8'))
      // Unreal Engine, Quixel and Fab plugins live in the 'ue' namespace
      if (m.CatalogNamespace === 'ue' || m.bIsIncompleteInstall || !m.DisplayName) continue
      games.push({
        id: 'epic:' + m.AppName, store: 'epic', name: m.DisplayName,
        launch: `com.epicgames.launcher://apps/${m.CatalogNamespace}%3A${m.CatalogItemId}%3A${m.AppName}?action=launch&silent=true`
      })
    } catch { /* unreadable manifest */ }
  }
  return games
}

async function gogGames(): Promise<OwnedGame[]> {
  const out = await reg(['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s'])
  const games: OwnedGame[] = []
  for (const block of out.split(/\r?\n(?=HKEY_)/)) {
    const v = (k: string) => new RegExp(`^\\s+${k}\\s+REG_SZ\\s+(.+)$`, 'im').exec(block)?.[1]?.trim()
    const name = v('gameName'), exe = v('exe'), id = v('gameID')
    if (name && exe && id) games.push({ id: 'gog:' + id, store: 'gog', name, launch: exe })
  }
  return games
}

let owned: OwnedGame[] = []
export async function library(force = false): Promise<OwnedGame[]> {
  owned = await cached('library', 5 * 60_000, async () => {
    const all = (await Promise.all([steamGames(), epicGames(), gogGames()])).flat()
    return all.sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || a.name.localeCompare(b.name))
  }, force)
  const hidden = new Set(data().hidden)
  return owned.filter((g) => !hidden.has(g.id))
}

/** Cover from Steam's own image cache (works offline, and for games whose store art moved). */
export async function localArt(id: string): Promise<string | null> {
  const appid = /^steam:(\d+)$/.exec(id)?.[1]
  if (!appid || !steamRoot) return null
  const want = ['library_600x900.jpg', 'library_capsule.jpg', 'library_header.jpg', 'header.jpg']
  const found: Record<string, string> = {}
  const walk = async (d: string, depth: number) => {
    let names: string[] = []
    try { names = await fs.readdir(d) } catch { return }
    for (const n of names) {
      if (want.includes(n)) found[n] ??= join(d, n)
      else if (depth < 2 && !n.includes('.')) await walk(join(d, n), depth + 1)
    }
  }
  await walk(join(steamRoot, 'appcache', 'librarycache', appid), 0)
  const file = want.map((n) => found[n]).find(Boolean)
  return file ? 'data:image/jpeg;base64,' + (await fs.readFile(file)).toString('base64') : null
}

/** Launch only what the library scan found — the UI passes an id, never a command. */
export async function play(id: string): Promise<boolean> {
  const g = owned.find((x) => x.id === id)
  if (!g) return false
  if (g.store === 'gog') return (await shell.openPath(g.launch)) === ''
  await shell.openExternal(g.launch)
  return true
}

export function hide(id: string): void {
  const d = data()
  if (!d.hidden.includes(id)) d.hidden.push(id)
  save(d)
}

// ---------- free to keep ----------
interface EpicOffer { startDate: string; endDate: string; discountSetting: { discountPercentage: number } }
interface EpicEl {
  title: string; productSlug?: string | null
  catalogNs?: { mappings?: { pageSlug: string }[] | null }; offerMappings?: { pageSlug: string }[] | null
  keyImages: { type: string; url: string }[]
  promotions?: { promotionalOffers: { promotionalOffers: EpicOffer[] }[]; upcomingPromotionalOffers: { promotionalOffers: EpicOffer[] }[] } | null
}

async function epicFree(): Promise<FreeGame[]> {
  const j = await getJson<{ data: { Catalog: { searchStore: { elements: EpicEl[] } } } }>(
    'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US')
  const out: FreeGame[] = []
  for (const g of j.data.Catalog.searchStore.elements) {
    const free = (list?: { promotionalOffers: EpicOffer[] }[]) =>
      (list ?? []).flatMap((p) => p.promotionalOffers).find((o) => o.discountSetting.discountPercentage === 0)
    const now = free(g.promotions?.promotionalOffers)
    const soon = free(g.promotions?.upcomingPromotionalOffers)
    if (!now && !soon) continue
    const slug = (g.productSlug || g.catalogNs?.mappings?.[0]?.pageSlug || g.offerMappings?.[0]?.pageSlug || '').replace(/\/home$/, '')
    const img = (t: string) => g.keyImages.find((k) => k.type === t)?.url
    out.push({
      title: g.title, store: 'Epic', upcoming: !now,
      url: slug ? `https://store.epicgames.com/p/${slug}` : 'https://store.epicgames.com/free-games',
      image: img('OfferImageWide') ?? img('DieselStoreFrontWide') ?? img('Thumbnail'),
      from: (now ?? soon)!.startDate, until: (now ?? soon)!.endDate
    })
  }
  return out
}

async function giveaways(): Promise<FreeGame[]> {
  const j = await getJson<{ title: string; worth: string; platforms: string; end_date: string; open_giveaway_url: string; image: string; thumbnail: string }[]>(
    'https://www.gamerpower.com/api/giveaways?platform=pc&type=game&sort-by=popularity')
  return j.slice(0, 24).map((g) => ({
    title: g.title.replace(/\s*Giveaway\s*$/i, '').replace(/\s*\([^)]*\)\s*$/, '').trim(), // "X (IndieGala) Giveaway" → "X"
    store: g.platforms.split(',').map((s) => s.trim()).filter((s) => s && s !== 'PC').join(', ') || 'PC',
    url: g.open_giveaway_url, image: g.image || g.thumbnail,
    worth: g.worth && g.worth !== 'N/A' ? g.worth : undefined,
    until: g.end_date && g.end_date !== 'N/A' ? g.end_date.replace(' ', 'T') : undefined
  }))
}

const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '')

export async function free(force = false): Promise<{ items: FreeGame[]; errors: string[] }> {
  return cached('free', HOUR, async () => {
    const errors: string[] = []
    const [epic, gp] = await Promise.all([
      epicFree().catch((e) => { errors.push('Epic: ' + e.message); return [] as FreeGame[] }),
      giveaways().catch((e) => { errors.push('GamerPower: ' + e.message); return [] as FreeGame[] })
    ])
    const seen = new Set(epic.map((g) => key(g.title)))
    return { items: [...epic, ...gp.filter((g) => !seen.has(key(g.title)))], errors }
  }, force)
}

// ---------- deals ----------
export const STORES: Record<string, string> = { '1': 'Steam', '7': 'GOG', '25': 'Epic', '11': 'Humble', '3': 'GreenManGaming', '15': 'Fanatical' }
const dealUrl = (storeID: string, steamAppID: string | null, dealID: string) =>
  storeID === '1' && steamAppID ? `https://store.steampowered.com/app/${steamAppID}/` : `https://www.cheapshark.com/redirect?dealID=${dealID}`

export async function deals(storeID = '1,7,25', force = false): Promise<Deal[]> {
  const ids = storeID.split(',').filter((s) => s in STORES).join(',') || '1,7,25'
  return cached('deals:' + ids, HOUR, async () => {
    const j = await getJson<{ gameID: string; title: string; storeID: string; dealID: string; salePrice: string; normalPrice: string; savings: string; steamAppID: string | null; thumb: string; metacriticScore: string; steamRatingPercent: string }[]>(
      `https://www.cheapshark.com/api/1.0/deals?storeID=${ids}&sortBy=Deal%20Rating&pageSize=40&onSale=1`)
    const seen = new Set<string>()
    return j.filter((d) => +d.salePrice > 0 && !seen.has(d.gameID) && seen.add(d.gameID)).map((d) => ({
      gameID: d.gameID, title: d.title, store: STORES[d.storeID] ?? 'Store', price: +d.salePrice, normal: +d.normalPrice,
      savings: Math.round(+d.savings), metacritic: +d.metacriticScore || undefined, steamRating: +d.steamRatingPercent || undefined,
      steamAppID: d.steamAppID ?? undefined, thumb: d.steamAppID ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${d.steamAppID}/header.jpg` : d.thumb,
      url: dealUrl(d.storeID, d.steamAppID, d.dealID)
    }))
  }, force)
}

// ---------- coming soon: the most wished-for unreleased games on Steam ----------
type AppDetails = Record<string, { success: boolean; data?: { name: string; header_image?: string; release_date?: { coming_soon: boolean; date: string } } }>

export async function soon(force = false): Promise<SoonGame[]> {
  return cached('soon', 6 * HOUR, async () => {
    const j = await getJson<{ items?: { name: string; logo: string }[] }>(
      'https://store.steampowered.com/search/results/?filter=popularwishlist&json=1&count=30&cc=us&l=english')
    const ids = [...new Set((j.items ?? []).map((i) => /\/apps\/(\d+)\//.exec(i.logo)?.[1]).filter((x): x is string => !!x))].slice(0, 24)
    // newer games keep their header image under a hashed path, so ask the store for each one
    const details = await Promise.all(ids.map((id) =>
      getJson<AppDetails>(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,release_date&cc=us&l=english`)
        .then((r) => ({ id, d: r[id]?.success ? r[id].data : undefined }), () => ({ id, d: undefined }))))
    return details
      .filter((x) => x.d && x.d.release_date?.coming_soon !== false)
      .slice(0, 16)
      .map(({ id, d }) => ({
        id: +id, name: d!.name, url: `https://store.steampowered.com/app/${id}/`, date: d!.release_date?.date || 'Date to be announced',
        image: d!.header_image ?? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`
      }))
  }, force)
}

// ---------- wishlist and price alerts ----------
interface HubData { wishlist: WishItem[]; hidden: string[]; alerts: boolean }
const FILE = 'games.json'
let hub: HubData | null = null
function data(): HubData {
  if (!hub) hub = { wishlist: [], hidden: [], alerts: true, ...store.readJson<Partial<HubData>>(FILE, {}) }
  return hub
}
function save(d: HubData): void { hub = d; store.writeJson(FILE, d) }

export function wishlist(): { items: WishItem[]; alerts: boolean } {
  const d = data()
  return { items: d.wishlist, alerts: d.alerts }
}

export async function search(q: string): Promise<{ gameID: string; title: string; thumb: string; cheapest: number; steamAppID?: string }[]> {
  if (q.trim().length < 2) return []
  const j = await getJson<{ gameID: string; external: string; thumb: string; cheapest: string; steamAppID: string | null }[]>(
    `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(q.trim())}&limit=8`)
  return j.map((g) => ({ gameID: g.gameID, title: g.external, thumb: g.thumb, cheapest: +g.cheapest, steamAppID: g.steamAppID ?? undefined }))
}

export async function wishAdd(g: { gameID: string; title: string; thumb?: string; steamAppID?: string }): Promise<void> {
  const d = data()
  if (d.wishlist.some((w) => w.gameID === g.gameID)) return
  d.wishlist.push({ gameID: String(g.gameID), title: String(g.title).slice(0, 200), thumb: g.thumb, steamAppID: g.steamAppID, added: Date.now() })
  save(d)
  await checkPrices([String(g.gameID)]).catch(() => {})
}

export function wishRemove(gameID: string): void {
  const d = data()
  d.wishlist = d.wishlist.filter((w) => w.gameID !== gameID)
  save(d)
}

export function wishTarget(gameID: string, target: number | null): void {
  const d = data()
  const w = d.wishlist.find((x) => x.gameID === gameID)
  if (!w) return
  w.target = target != null && isFinite(target) && target >= 0 ? Math.round(target * 100) / 100 : undefined
  w.notified = undefined // a new target may deserve a new alert
  save(d)
  alertIfDue(w)
}

export function setAlerts(on: boolean): void { const d = data(); d.alerts = on; save(d) }

let openUrl: (url: string) => void = () => {}
export function onOpen(fn: (url: string) => void): void { openUrl = fn }

// with a target price: at or below it; without one: any discount
const isDeal = (w: WishItem) => w.price != null && (w.target != null ? w.price <= w.target : (w.savings ?? 0) > 0)

function alertIfDue(w: WishItem): void {
  const d = data()
  if (!isDeal(w)) { if (w.notified != null) { w.notified = undefined; save(d) } return }
  if (!d.alerts || (w.notified != null && w.price! >= w.notified)) return // already told about this price (or a lower one)
  w.notified = w.price
  save(d)
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: `${w.title} is $${w.price!.toFixed(2)}`,
    body: (w.savings ? `${w.savings}% off at ${w.store}` : `At ${w.store}`) + (w.lowest != null ? ` · lowest ever $${w.lowest.toFixed(2)}` : '') + ' — from your Game Hub wishlist',
    silent: false
  })
  n.on('click', () => { if (w.url) openUrl(w.url) })
  n.show()
}

/** Ask CheapShark for current prices of wishlist games (25 per request). */
export async function checkPrices(only?: string[]): Promise<void> {
  const d = data()
  const ids = (only ?? d.wishlist.map((w) => w.gameID)).slice(0, 25)
  if (!ids.length) return
  type G = { info: { title: string; steamAppID: string | null; thumb: string }; cheapestPriceEver: { price: string }; deals: { storeID: string; dealID: string; price: string; retailPrice: string; savings: string }[] }
  const j = await getJson<Record<string, G>>(`https://www.cheapshark.com/api/1.0/games?ids=${ids.join(',')}`)
  for (const w of d.wishlist) {
    const g = j[w.gameID]
    if (!g) continue
    const best = [...g.deals].sort((a, b) => +a.price - +b.price)[0]
    if (best) {
      w.price = +best.price
      w.retail = +best.retailPrice
      w.savings = Math.round(+best.savings)
      w.store = STORES[best.storeID] ?? 'Store'
      w.url = dealUrl(best.storeID, g.info.steamAppID, best.dealID)
    }
    w.lowest = +g.cheapestPriceEver.price
    w.checked = Date.now()
    if (!w.thumb) w.thumb = g.info.thumb
    alertIfDue(w)
  }
  save(d)
}

export function startPriceWatch(): void {
  setTimeout(() => checkPrices().catch(() => {}), 2 * 60_000)
  setInterval(() => checkPrices().catch(() => {}), 6 * HOUR)
}
