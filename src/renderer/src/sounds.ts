// UI sounds synthesized with WebAudio (no files). Quiet, short, and fully off when disabled.
let ctx: AudioContext | null = null
let enabled = true

export const setSounds = (on: boolean) => {
  enabled = on
}

function tone(freq: number, to: number, dur: number, type: OscillatorType = 'sine', vol = 0.05, delay = 0) {
  if (!enabled) return
  if (matchMedia('(prefers-reduced-motion: reduce)').matches && dur > 0.3) return
  ctx ??= new AudioContext()
  const t = ctx.currentTime + delay
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  o.frequency.exponentialRampToValueAtTime(to, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + dur + 0.02)
}

export const sfx = {
  open: () => { tone(420, 880, 0.12, 'sine', 0.045); tone(880, 1320, 0.1, 'triangle', 0.02, 0.05) },
  close: () => tone(700, 260, 0.12, 'sine', 0.04),
  click: () => tone(1800, 1400, 0.03, 'triangle', 0.025),
  sonar: () => { tone(1200, 1180, 0.5, 'sine', 0.035); tone(600, 590, 0.6, 'sine', 0.02, 0.08) },
  on: () => { tone(500, 1000, 0.09, 'square', 0.015); tone(1000, 1500, 0.08, 'sine', 0.03, 0.06) },
  off: () => tone(900, 400, 0.12, 'square', 0.015),
  shield: () => tone(300, 300, 0.05, 'triangle', 0.03)
}
