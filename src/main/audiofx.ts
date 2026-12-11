// Per-tab sound: volume 0–600 % and a 3-band EQ, built with Web Audio inside the page.
// Media is routed through it only once the user moves a slider, and never for DRM video or
// cross-origin media without CORS: Web Audio would play those as silence.
import type { WebContents } from 'electron'
import type { AudioFx } from '../shared/types'

export const FLAT: AudioFx = { gain: 1, bass: 0, mid: 0, treble: 0 }
export const isFlat = (f: AudioFx) => f.gain === 1 && !f.bass && !f.mid && !f.treble

const SETUP = `(() => {
  if (window.__abyssFx) return
  const ctx = new AudioContext()
  const filter = (type, freq, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = freq; if (q) n.Q.value = q; return n }
  const bass = filter('lowshelf', 120), mid = filter('peaking', 1000, 0.9), treble = filter('highshelf', 6000)
  const gain = ctx.createGain()
  // a limiter, so a big boost gets loud instead of distorted
  const limit = ctx.createDynamicsCompressor()
  limit.threshold.value = -1; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.003; limit.release.value = 0.15
  bass.connect(mid); mid.connect(treble); treble.connect(gain); gain.connect(limit); limit.connect(ctx.destination)
  const A = window.__abyssFx = { ctx, bass, mid, treble, gain, on: 0, blocked: 0 }
  const seen = new WeakSet()
  const safe = (m) => {
    if (m.mediaKeys) return false
    const src = m.currentSrc || m.src
    if (/^(blob|data):/.test(src)) return true
    try { return new URL(src, location.href).origin === location.origin || m.crossOrigin != null } catch (e) { return false }
  }
  const hook = (m) => {
    if (seen.has(m) || !(m.currentSrc || m.src)) return
    seen.add(m)
    if (!safe(m)) { A.blocked++; return }
    try { ctx.createMediaElementSource(m).connect(bass); A.on++ } catch (e) {}
  }
  document.addEventListener('play', (e) => { if (e.target instanceof HTMLMediaElement) hook(e.target); ctx.resume() }, true)
  document.querySelectorAll('video, audio').forEach(hook)
  ctx.resume()
})()`

/** Apply the settings to the page; returns how many media elements are boosted / can't be. */
export async function apply(wc: WebContents, fx: AudioFx): Promise<{ on: number; blocked: number }> {
  if (wc.isDestroyed()) return { on: 0, blocked: 0 }
  if (!isFlat(fx)) await wc.executeJavaScript(SETUP, true).catch(() => {})
  const set = `(() => {
    const A = window.__abyssFx
    if (!A) return { on: 0, blocked: 0 }
    const t = A.ctx.currentTime
    A.gain.gain.setTargetAtTime(${+fx.gain}, t, 0.03)
    A.bass.gain.setTargetAtTime(${+fx.bass}, t, 0.03)
    A.mid.gain.setTargetAtTime(${+fx.mid}, t, 0.03)
    A.treble.gain.setTargetAtTime(${+fx.treble}, t, 0.03)
    return { on: A.on, blocked: A.blocked }
  })()`
  return (await wc.executeJavaScript(set, true).catch(() => null)) ?? { on: 0, blocked: 0 }
}
