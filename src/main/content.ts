// Getting the readable content out of a tab: main article text, or a YouTube video's transcript.
import type { WebContents } from 'electron'

export interface PageContent { title: string; url: string; text: string; kind: 'page' | 'video transcript'; lang?: string }

const MAX = 60000
const MAX_TRANSCRIPT = 200000 // ~50k tokens: a 2–3 hour video

// Prefer the article / main region, skip navigation, menus, footers and hidden elements.
const READABLE = `(() => {
  const pick = document.querySelector('article, main, [role=main], #content, .content') || document.body
  if (!pick) return ''
  const clone = pick.cloneNode(true)
  clone.querySelectorAll('nav, header, footer, aside, script, style, noscript, form, [role=navigation], [aria-hidden=true], .sidebar, .menu, .ad, .ads').forEach(n => n.remove())
  const text = (clone.innerText || pick.innerText || '').replace(/[\\t ]+/g, ' ').replace(/ *\\n */g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim()
  return text.length > 300 ? text : (document.body.innerText || '').trim()
})()`

export async function readable(wc: WebContents): Promise<PageContent> {
  const text = String(await wc.executeJavaScript(READABLE, true).catch(() => '')).slice(0, MAX)
  return { title: wc.getTitle(), url: wc.getURL(), text, kind: 'page', lang: await wc.executeJavaScript('document.documentElement.lang || ""', true).catch(() => '') }
}

// ---- Google Docs / Slides / Sheets: the whole file through Google's own export, no scrolling ----
export type GoogleKind = 'document' | 'presentation' | 'spreadsheets'
export function googleFile(url: string): { kind: GoogleKind; id: string; gid?: string } | null {
  const m = /^https:\/\/docs\.google\.com\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(url)
  if (!m) return null
  return { kind: m[1] as GoogleKind, id: m[2], gid: /[#&?]gid=(\d+)/.exec(url)?.[1] }
}
export const googleLabel = (k: GoogleKind) => (k === 'presentation' ? 'Google Slides' : k === 'document' ? 'Google Docs' : 'Google Sheets')

export interface GoogleExport { title: string; url: string; text?: string; pdf?: string; what: string }

/** Downloads the whole file with the tab's own Google sign-in. Slides come as PDF (layout and pictures
 *  included), Docs as text (as PDF when asked), Sheets as CSV of the open sheet. */
export async function googleExport(fetcher: (u: string) => Promise<Response>, url: string, title: string, asPdf: boolean): Promise<GoogleExport> {
  const f = googleFile(url)
  if (!f) throw new Error('This tab is not a Google Docs, Slides or Sheets file.')
  const base = `https://docs.google.com/${f.kind}/d/${f.id}`
  const name = title.replace(/ - Google (Docs|Slides|Sheets)$/, '')
  const get = async (u: string) => {
    const r = await fetcher(u)
    const type = (r.headers.get('content-type') || '').split(';')[0]
    if (!r.ok || type === 'text/html') throw new Error(`Google didn't let Abyss download this file (${r.status}). Make sure you are signed in in this tab and the owner hasn't turned off downloading.`)
    return { r, type }
  }
  if (f.kind === 'spreadsheets') {
    const { r } = await get(`${base}/export?format=csv${f.gid ? '&gid=' + f.gid : ''}`)
    return { title: name, url, text: (await r.text()).slice(0, MAX * 2), what: 'the open sheet as CSV' }
  }
  // Slides take /export/<fmt>, Docs take /export?format=<fmt>
  const exp = (fmt: string) => (f.kind === 'presentation' ? `${base}/export/${fmt}` : `${base}/export?format=${fmt}`)
  if (f.kind === 'presentation' || asPdf) {
    const { r } = await get(exp('pdf'))
    const buf = Buffer.from(await r.arrayBuffer())
    if (buf.length < 25e6) return { title: name, url, pdf: 'data:application/pdf;base64,' + buf.toString('base64'), what: f.kind === 'presentation' ? 'all slides' : 'all pages' }
    // too big to send as PDF: fall back to the text of every slide/page
  }
  const { r } = await get(exp('txt'))
  return { title: name, url, text: (await r.text()).slice(0, MAX * 3), what: f.kind === 'presentation' ? 'the text of all slides' : 'all pages' }
}

export const isVideo = (url: string) => /^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts\/)/i.test(url) || /^https:\/\/youtu\.be\//i.test(url)

// YouTube (Dec 2026): caption files and the transcript API now need an anti-bot token, so we do what
// the user would: press "Show transcript" under the video, read the lines, close the panel again.
// Fallbacks: a caption file if it still answers, then title + description of THIS video (matched by
// id — the player can hold a stale response after in-page navigation). Gemini watches the link itself.
const TRANSCRIPT = `(async () => {
  const vid = new URLSearchParams(location.search).get('v') || location.pathname.split('/').pop()
  const SEG = 'transcript-segment-view-model, ytd-transcript-segment-renderer'
  const read = () => [...document.querySelectorAll(SEG)].map(s => {
    const ts = s.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp')
    const tx = s.querySelector('.ytAttributedStringHost, .segment-text')
    return ((ts ? ts.innerText.trim() + ' ' : '') + (tx ? tx.innerText : s.innerText)).replace(/\\s+/g, ' ').trim()
  }).join('\\n')
  let text = read()
  if (text.length < 50) {
    const btn = document.querySelector('ytd-video-description-transcript-section-renderer button')
    if (btn) {
      btn.click()
      // wait until the lines stop arriving (long videos load in a few batches)
      let last = -1
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 400))
        const n = document.querySelectorAll(SEG).length
        if (n > 0 && n === last) break
        last = n
      }
      text = read()
      const seg = document.querySelector(SEG)
      const panel = seg && seg.closest('ytd-engagement-panel-section-list-renderer')
      const close = panel && panel.querySelector('#visibility-button button')
      if (close) close.click()
      else if (panel) panel.setAttribute('visibility', 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN')
    }
  }
  if (text.length > 50) return { text, lang: '', how: 'transcript', vid }
  const player = document.getElementById('movie_player')
  const cands = [player && player.getPlayerResponse && player.getPlayerResponse(), window.ytInitialPlayerResponse]
  const resp = cands.find(r => r && r.videoDetails && r.videoDetails.videoId === vid) || {}
  const tracks = (((resp.captions || {}).playerCaptionsTracklistRenderer || {}).captionTracks) || []
  const want = (navigator.language || 'en').slice(0, 2)
  const track = tracks.find(t => t.languageCode === want && t.kind !== 'asr') || tracks.find(t => t.languageCode === want) ||
                tracks.find(t => t.languageCode === 'en') || tracks[0]
  if (track) {
    try {
      const r = await fetch(track.baseUrl + '&fmt=json3')
      const t = await r.text()
      const j = t ? JSON.parse(t) : {}
      const text = (j.events || []).map(e => (e.segs || []).map(s => s.utf8).join('')).join(' ').replace(/\\s+/g, ' ').trim()
      if (text.length > 50) return { text, lang: track.languageCode, how: 'captions', vid }
    } catch (e) {}
  }
  const d = resp.videoDetails || {}
  const meta = [d.author ? 'Channel: ' + d.author : '', d.lengthSeconds ? 'Length: ' + Math.round(d.lengthSeconds / 60) + ' min' : '', d.shortDescription ? 'Description:\\n' + d.shortDescription : ''].filter(Boolean).join('\\n')
  return { text: meta, lang: '', how: 'description', vid, hasCaptions: tracks.length > 0 }
})()`

export async function videoTranscript(wc: WebContents): Promise<PageContent & { how: string; hasCaptions?: boolean }> {
  const r = (await wc.executeJavaScript(TRANSCRIPT, true).catch(() => null)) as { text: string; lang: string; how: string; hasCaptions?: boolean } | null
  const title = wc.getTitle().replace(/ - YouTube$/, '').replace(/^\(\d+\)\s*/, '')
  return { title, url: wc.getURL(), text: (r?.text ?? '').slice(0, MAX_TRANSCRIPT), kind: 'video transcript', lang: r?.lang, how: r?.how ?? 'none', hasCaptions: r?.hasCaptions }
}
