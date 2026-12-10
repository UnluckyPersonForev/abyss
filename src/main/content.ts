// Getting the readable content out of a tab: main article text, or a YouTube video's transcript.
import type { WebContents } from 'electron'

export interface PageContent { title: string; url: string; text: string; kind: 'page' | 'video transcript'; lang?: string }

const MAX = 60000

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

export const isVideo = (url: string) => /^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts\/)/i.test(url) || /^https:\/\/youtu\.be\//i.test(url)

// YouTube (Dec 2026): caption files and the transcript API now need an anti-bot token, so we take
// what the page can give: an open transcript panel (the user clicked "Show transcript"), a caption file
// if it still answers, otherwise title + description of THIS video (matched by id — the player can
// hold a stale response after in-page navigation). Gemini gets the video link and watches it itself.
const TRANSCRIPT = `(async () => {
  const vid = new URLSearchParams(location.search).get('v') || location.pathname.split('/').pop()
  const panelSegs = [...document.querySelectorAll('ytd-transcript-segment-renderer')]
  if (panelSegs.length) {
    const text = panelSegs.map(s => s.innerText.replace(/\\s+/g, ' ').trim()).join('\\n')
    if (text.length > 50) return { text, lang: '', how: 'transcript', vid }
  }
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
  return { title, url: wc.getURL(), text: (r?.text ?? '').slice(0, MAX), kind: 'video transcript', lang: r?.lang, how: r?.how ?? 'none', hasCaptions: r?.hasCaptions }
}
