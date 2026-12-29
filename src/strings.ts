export type Instrument = 'guitar' | 'qifteli'
export type Point = { x: number; y: number }
export type Wire = { a: Point; b: Point; midi: number; color: string }
export type Size = { w: number; h: number }
export const colors = ['#c2adff','#ffdf8b','#ff9ed4','#93f2ff','#8affc4','#ff9d89','#99b4ff']
export const maxStrings = 16

export function note(n: number) {
  return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n % 12] + (Math.floor(n / 12) - 1)
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function span(size: Size) {
  return Math.min(size.w, size.h * 16 / 9)
}

// Approximate the visible note/length pairs in the reference. Use the same
// pitches for both voices, with a small deadband between adjacent semitones.
export function pitch(a: Point, b: Point, size: Size, previous?: number) {
  const ratio = distance(a,b) / span(size)
  const midi = Math.min(88, Math.max(40, ratio <= 0.5 ? 94 - 78 * ratio : 55 - 30 * (ratio - 0.5)))
  if (previous !== undefined && Math.abs(previous - midi) < 0.68) return previous
  return Math.round(midi)
}

export function project(p: Point, {a, b}: Wire) {
  const x = b.x - a.x, y = b.y - a.y
  const len = Math.max(1, Math.hypot(x, y))
  const dx = p.x - a.x, dy = p.y - a.y
  return { t: (dx * x + dy * y) / (len * len), offset: (dy * x - dx * y) / len }
}

export type Hit = { i: number; t: number; velocity: number }
type Sample = { p: Point; time: number }

// Track each fingertip on either side of each string. A quick sweep can
// cross several strings between frames. A resting finger must not chatter.
export class Strummer {
  private samples = new Map<Wire, Sample>()
  private last = new Map<Wire, number>()

  reset() {
    this.samples.clear()
    this.last.clear()
  }

  move(p: Point, time: number, wires: Wire[], band: number): Hit[] {
    const hits: (Hit & { order: number })[] = []
    wires.forEach((wire, i) => {
      const next = project(p, wire)
      if (Math.abs(next.offset) < band) return
      const prev = this.samples.get(wire)
      this.samples.set(wire, { p, time })
      if (!prev || time - prev.time > 250 || time - (this.last.get(wire) ?? -Infinity) < 62) return
      // Reproject the previous fingertip against the current string so moving
      // a held endpoint across a stationary hand doesn't sound a note.
      const from = project(prev.p, wire)
      if (from.offset * next.offset >= 0) return
      const order = from.offset / (from.offset - next.offset)
      const t = from.t + order * (next.t - from.t)
      if (t < 0 || t > 1) return
      const speed = Math.abs(next.offset - from.offset) / Math.max(1, time - prev.time)
      this.last.set(wire, time)
      hits.push({ i, t, order, velocity: Math.min(1, 0.55 + speed * 0.38) })
    })
    return hits.sort((a, b) => a.order - b.order)
  }
}
