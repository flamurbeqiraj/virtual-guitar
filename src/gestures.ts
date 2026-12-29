import { colors, distance, maxStrings, pitch, span, Strummer } from './strings.ts'
import type { Hit, Instrument, Point, Size, Wire } from './strings.ts'

// Match the mirrored object-fit: cover video exactly, including portrait crops.
export function mapHand(points: Point[], video: Size, stage: Size) {
  const scale = Math.max(stage.w / video.w, stage.h / video.h)
  return points.map(p => ({
    x: stage.w / 2 - (p.x - 0.5) * video.w * scale,
    y: stage.h / 2 + (p.y - 0.5) * video.h * scale,
  }))
}

type Pose = 'pinch' | 'v' | 'fist' | 'play'
export type Hand = {
  id: number; points: Point[]; pose: Pose; since: number; tip: Point; grip: Point
  strummer: Strummer; seen: number; quietUntil: number
}
type End = 'a' | 'b'
type Edit = {
  wire: Wire; original?: Wire
  holders: Partial<Record<End, number>>
  lastSeen: Record<End, number>
  sounded: boolean
}
type Command = 'switch' | 'clear'
export type Hold = { action: Command; since: number; progress: number; done: boolean }
const ends: End[] = ['a','b']

// Compare fingertip distances to the size of the same hand. An extended
// finger points away from the wrist and its tip lies beyond the middle joint.
export function classify(p: Point[], wasPinched: boolean): Pose {
  const palm = Math.max(1, distance(p[0], p[9]), distance(p[5], p[17]))
  const extended = (i: number) => distance(p[0], p[i]) > distance(p[0], p[i-2]) + palm * 0.18
  const folded = (i: number) => distance(p[0], p[i]) < distance(p[0], p[i-2]) + palm * 0.02
  const gap = distance(p[4], p[8]) / palm
  if (extended(8) && extended(12) && folded(16) && folded(20)
    && distance(p[8], p[12]) > palm * 0.38 && gap > 0.55) return 'v'
  if ([8,12,16,20].every(folded) && distance(p[8], p[5]) < palm * 0.55
    && distance(p[4], p[9]) < palm * 0.8) return 'fist'
  if (gap < (wasPinched ? 0.48 : 0.30)) return 'pinch'
  return 'play'
}

export class Gestures {
  hands: Hand[] = []
  wires: Wire[] = []
  instrument: Instrument = 'qifteli'
  edit?: Edit
  hold?: Hold
  private tracks: Hand[] = []
  private nextId = 0
  private quietUntil = 0
  private bothSince?: number
  private lastFrame = -Infinity

  // Retain the tuning and placement if the screen rotates or tracking stops.
  reset() {
    if (this.edit) this.cancelEdit()
    this.tracks = this.hands = []
    this.hold = this.bothSince = undefined
    this.quietUntil = 0
  }

  private cancelEdit() {
    const edit = this.edit!
    if (edit.original) Object.assign(edit.wire, edit.original)
    else this.wires.splice(this.wires.indexOf(edit.wire), 1)
    this.edit = undefined
  }

  // Match wrists instead of trusting the order of the model results.
  private track(points: Point[][], time: number, size: Size) {
    const nearest = new Map<number, Hand>()
    const previous = this.tracks.filter(h => time - h.seen < 250)
    const pairs = points.flatMap((p, i) => previous.map(hand => ({
      hand, i, d: distance(p[0], hand.points[0]),
    })))
    const used = new Set<Hand>()
    for (const {hand, i, d} of pairs.sort((a, b) => a.d - b.d)) {
      if (d > Math.min(size.w, size.h) * 0.43 || used.has(hand) || nearest.has(i)) continue
      nearest.set(i, hand)
      used.add(hand)
    }
    const hands = points.map((raw, i): Hand => {
      const old = nearest.get(i)
      const pose = classify(raw, old?.pose === 'pinch')
      const palm = Math.max(1, distance(raw[0], raw[9]), distance(raw[5], raw[17]))
      const points = raw.map((p, j) => {
        const last = old?.points[j]
        if (!last) return p
        const lerp = Math.min(0.94, 0.32 + 2.6 * distance(p, last) / palm)
        return { x: last.x + (p.x - last.x) * lerp, y: last.y + (p.y - last.y) * lerp }
      })
      const [thumb, tip] = [points[4], points[8]]
      const grip = { x: (thumb.x + tip.x) / 2, y: (thumb.y + tip.y) / 2 }
      const strummer = old?.strummer ?? new Strummer()
      if (old && (old.pose !== pose || time - old.seen > 125)) strummer.reset()
      return { id: old?.id ?? this.nextId++, points, pose, tip, grip, strummer, seen: time,
        since: old?.pose === pose ? old.since : time, quietUntil: old?.quietUntil ?? 0 }
    })
    this.hands = hands
    this.tracks = [...hands, ...previous.filter(h => !used.has(h))].slice(0, 2)
  }

  private command(time: number): Command | undefined {
    const clear = this.hands.length === 2 && this.hands.every(h => h.pose === 'fist')
    const change = this.hands.some(h => h.pose === 'v') && !this.hands.some(h => h.pose === 'pinch')
    const action = clear ? 'clear' : change && !this.edit ? 'switch' : undefined
    if (!action) {
      this.hold = undefined
      return
    }
    if (this.hold?.action !== action) this.hold = {action, since: time, progress: 0, done: false}
    const hold = this.hold
    hold.progress = Math.min(1, (time - hold.since) / (clear ? 1250 : 900))
    if (hold.progress < 1 || hold.done) return
    hold.done = true
    if (clear) {
      this.wires = []
      this.edit = undefined
    } else {
      this.instrument = this.instrument === 'qifteli' ? 'guitar' : 'qifteli'
    }
    this.quietUntil = time + 260
    return action
  }

  private beginEdit(time: number, size: Size) {
    const closed = this.hands.filter(h => h.pose === 'pinch' && h.grip.x >= 0 && h.grip.x <= size.w
      && h.grip.y >= 0 && h.grip.y <= size.h)
    if (closed.length === 2) {
      this.bothSince ??= time
      if (time - this.bothSince < 70 || this.wires.length >= maxStrings) return
      const [first, second] = closed.sort((a,b) => a.grip.x - b.grip.x)
      const a = first.grip, b = second.grip
      const wire = {a, b, midi: pitch(a,b,size), color: colors[this.wires.length % colors.length]}
      this.wires.push(wire)
      this.edit = {wire, holders: {a:first.id, b:second.id}, lastSeen:{a:time,b:time}, sounded:false}
      return
    }
    this.bothSince = undefined
    const hand = closed[0]
    if (!hand || time - hand.since < 95) return
    let closest = Math.max(19, span(size) * 0.041)
    for (const wire of this.wires) {
      for (const end of ends) {
        const d = distance(wire[end], hand.grip)
        if (d >= closest) continue
        closest = d
        this.edit = {wire, original:{...wire}, holders:{[end]:hand.id}, lastSeen:{a:time,b:time}, sounded:false}
      }
    }
  }

  private stretch(time: number, size: Size, hits: Hit[]) {
    const edit = this.edit!
    const w = edit.wire
    for (const end of ends) {
      const id = edit.holders[end]
      if (id === undefined) continue
      const hand = this.hands.find(h => h.id === id)
      if (!hand) {
        if (time - edit.lastSeen[end] > 250) {
          this.cancelEdit()
          this.quietUntil = time + 180
          return
        }
        continue
      }
      edit.lastSeen[end] = time
      if (hand.pose === 'pinch') {
        w[end] = {x: Math.max(0, Math.min(size.w, hand.grip.x)), y: Math.max(0, Math.min(size.h, hand.grip.y))}
      } else if (time - hand.since >= 32) {
        // Only this endpoint freezes. The released hand can now pluck the
        // string while the other end is being moved to change the pitch.
        delete edit.holders[end]
        hand.quietUntil = time + 95
      }
    }
    w.midi = pitch(w.a, w.b, size, w.midi)
    if (edit.holders.a !== undefined || edit.holders.b !== undefined) return
    const i = this.wires.indexOf(w)
    if (distance(w.a,w.b) < span(size) * 0.065) {
      this.wires.splice(i, 1)
      this.tracks.forEach(h => h.strummer.reset())
    } else if (!edit.sounded) {
      hits.push({i, t:0.5, velocity:0.7})
    }
    this.edit = undefined
    this.quietUntil = time + 130
  }

  frame(points: Point[][], time: number, size: Size) {
    if (time - this.lastFrame > 320) this.reset()
    this.lastFrame = time
    this.track(points, time, size)
    const hits: Hit[] = []
    const command = this.command(time)
    if (this.hold || time < this.quietUntil) {
      this.hands.forEach(h => h.strummer.reset())
      this.bothSince = undefined
      return {hits,command}
    }
    if (!this.edit) this.beginEdit(time, size)
    if (this.edit) {
      this.bothSince = undefined
      this.stretch(time, size, hits)
    }
    const band = Math.max(2.5, Math.min(size.w, size.h) * 0.009)
    for (const hand of this.hands) {
      if (hand.pose !== 'play' || time < hand.quietUntil || time < this.quietUntil
        || hand.id === this.edit?.holders.a || hand.id === this.edit?.holders.b) {
        hand.strummer.reset()
        continue
      }
      const plucks = hand.strummer.move(hand.tip, time, this.wires, band)
      if (this.edit && plucks.some(p => this.wires[p.i] === this.edit?.wire)) this.edit.sounded = true
      hits.push(...plucks)
    }
    return { hits, command }
  }
}
