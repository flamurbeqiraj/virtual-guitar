import { distance, note } from './strings.ts'
import type { Size, Wire } from './strings.ts'
import type { Gestures, Hand } from './gestures.ts'

type Context = CanvasRenderingContext2D
const tau = Math.PI * 2

export function fit(canvas: HTMLCanvasElement, size: Size) {
  const pixel = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(size.w * pixel)
  canvas.height = Math.round(size.h * pixel)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0)
  return ctx
}

function circle(ctx: Context, x: number, y: number, radius: number, fill: string, stroke?: string) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, tau)
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.lineWidth = 1
    ctx.strokeStyle = stroke
    ctx.stroke()
  }
}

function glow(ctx: Context, x: number, y: number, r: number, color: string, alpha: string) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, r)
  halo.addColorStop(0, color + alpha)
  halo.addColorStop(1, color + '00')
  ctx.fillStyle = halo
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
}

// The backdrop has its own canvas so resting strings don't need a render loop.
export function backdrop(ctx: Context, { w, h }: Size) {
  let seed = 107
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  ctx.fillStyle = '#0b0b14'
  ctx.fillRect(0, 0, w, h)
  glow(ctx, w * 0.04, h, w * 0.55, '#4342b6', '40')
  glow(ctx, w * 0.96, h * 0.06, w * 0.51, '#663ea8', '35')
  glow(ctx, w * 0.44, h * 0.54, w * 0.39, '#293351', '32')
  for (let x = w / 2 % 25; x < w; x += 25) {
    for (let y = h / 2 % 25; y < h; y += 25) circle(ctx, x, y, 0.8, '#aaa6e51e')
  }
  // Fine, fanned strands at the edges of the playing field.
  for (const right of [false, true]) {
    ctx.save()
    if (right) { ctx.translate(w, h); ctx.rotate(Math.PI) }
    const color = right ? '#b381ff' : '#677fff'
    const width = Math.min(w * 0.72, h * 1.55)
    const fade = ctx.createLinearGradient(0, 0, width, 0)
    fade.addColorStop(0, color + '60')
    fade.addColorStop(0.57, color + '22')
    fade.addColorStop(1, color + '00')
    ctx.strokeStyle = fade
    ctx.lineWidth = 0.65
    for (let j = 0; j <= 44; j++) {
      const u = j / 44
      ctx.beginPath()
      ctx.moveTo(-width * 0.1, h * (0.4 + u * 0.83))
      ctx.bezierCurveTo(width * 0.18, h * (1.28 - u * 0.57), width * 0.34, h * (0.59 + u * 0.32), width * 0.58, h * (0.91 + u * 0.13))
      ctx.bezierCurveTo(width * 0.72, h * (1.15 + u * 0.08), width * 0.84, h * (0.92 - u * 0.19), width, h * 0.76)
      ctx.stroke()
    }
    ctx.restore()
  }
  for (let i = 0; i < w * h / 1300; i++) {
    const x = random() * w, y = random() * h, intensity = random() ** 4
    ctx.globalAlpha = 0.18 + intensity * 0.52
    if (intensity > 0.87) glow(ctx, x, y, 5, '#9d93ff', '8e')
    circle(ctx, x, y, 0.32 + intensity * 0.85, '#dbd6ff')
  }
  ctx.globalAlpha = 1
}

export type Vibration = { start: number; velocity: number; t: number; midi: number }
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function line(ctx: Context, wire: Wire, hit: Vibration | undefined, time: number, small: boolean, preview = false) {
  const {a, b, color, midi} = wire
  const len = distance(a, b)
  const elapsed = hit ? Math.max(0, (time - hit.start) / 1000) : 10
  const energy = Math.exp(-elapsed * 4)
  const active = elapsed < 0.87
  const t = hit?.t ?? 0.5
  if (len < 3) return
  const angle = Math.atan2(b.y - a.y, b.x - a.x)
  const width = (small ? 1.35 : 1.7) + Math.max(0, 64 - midi) * 0.026
  ctx.save()
  ctx.translate(a.x, a.y)
  ctx.rotate(angle)
  ctx.lineCap = 'round'
  const amplitude = active && !reduced.matches ? Math.min(17, len * 0.08) * hit!.velocity * energy : 0
  ctx.beginPath()
  ctx.moveTo(0, 0)
  if (amplitude) {
    // Superpose the lowest modes of a string fixed at both ends.
    for (let j = 1; j < 120; j++) {
      let y = 0
      const u = j / 120
      for (let m = 1; m < 6; m++) {
        y += Math.sin(m * Math.PI * u) * Math.sin(m * Math.PI * t) * Math.cos(m * elapsed * 61) / (m * m)
      }
      ctx.lineTo(u * len, y * amplitude)
    }
  }
  ctx.lineTo(len, 0)
  for (const [extra, alpha] of [[20, '06'], [10, '0b'], [4, '20'] ] as const) {
    ctx.lineWidth = width + extra
    ctx.strokeStyle = color + alpha
    ctx.stroke()
  }
  ctx.shadowColor = color
  ctx.shadowBlur = (preview ? 14 : 8) + energy * 12
  ctx.lineWidth = width + energy * 2 + (preview ? 0.5 : 0)
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.strokeStyle = '#ffffff' + (active || preview ? 'cc' : '66')
  ctx.lineWidth = width * 0.4
  ctx.stroke()
  const r = small ? 4 : 5
  for (const x of [0, len]) {
    glow(ctx, x, 0, r * 5, color, '44')
    circle(ctx, x, 0, r + 3, color + '10', color + '70')
    circle(ctx, x, 0, r, color)
    circle(ctx, x, 0, r * 0.5, '#ffffffce')
  }
  if (active && !reduced.matches) {
    ctx.globalAlpha = energy
    glow(ctx, len * t, 0, 52, color, 'ee')
    circle(ctx, len * t, 0, 6 + elapsed * 65, color + '24', '#fff')
    for (let j = 0; j < 16; j++) {
      const x = Math.cos(j * 2.4) * (9 + (j % 7 + 2) * 42 * elapsed)
      const y = Math.sin(j * 2.4) * (6 + (j % 4 + 2) * 37 * elapsed)
      circle(ctx, len * t + x, y, j % 3 ? 1.3 : 2.2, j % 2 ? color : '#fff')
    }
    ctx.globalAlpha = 1
  }
  if (preview || elapsed < 0.48) {
    ctx.translate(len / 2, 0)
    ctx.rotate(-angle)
    ctx.fillStyle = '#141321'
    ctx.beginPath()
    ctx.roundRect(-26, -41, 52, 28, 8)
    ctx.fill()
    ctx.font = '500 15px "IBM Plex Mono", monospace'
    ctx.textAlign = 'center'
    ctx.fillStyle = color
    ctx.fillText(note(midi), 0, -22)
  }
  ctx.restore()
}

const paths = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]

function handOverlay(ctx: Context, {points, pose, tip, grip}: Hand, progress: number) {
  const pinched = pose === 'pinch'
  const color = pinched ? '#ffd598' : '#a4f9e4'
  ctx.beginPath()
  for (const path of paths) {
    path.forEach((idx, i) => {
      const { x, y } = points[idx]
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
  }
  ctx.strokeStyle = '#ff9285bc'
  ctx.lineWidth = 1.8
  ctx.stroke()
  for (const p of points) circle(ctx, p.x, p.y, 2.5, '#ceffbb', '#30392988')
  const {x, y} = pinched ? grip : tip
  glow(ctx, x, y, 24, color, 'a8')
  circle(ctx, x, y, pinched ? 11 : 7, color + '28', '#fff')
  circle(ctx, x, y, 4, color, '#fff')
  if (progress > 0) {
    const palm = points[9]
    circle(ctx, palm.x, palm.y, 27, '#0b0b1455', '#ffffff77')
    ctx.beginPath()
    ctx.arc(palm.x, palm.y, 27, -Math.PI / 2, tau * progress - Math.PI / 2)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 4
    ctx.stroke()
  }
}

export function paint(ctx: Context, size: Size, stage: Gestures, hits: Map<Wire, Vibration>, time: number) {
  ctx.clearRect(0, 0, size.w, size.h)
  for (const wire of stage.wires) {
    line(ctx, wire, hits.get(wire), time, size.w < 710 || size.h < 350, wire === stage.edit?.wire)
  }
  for (const hand of stage.hands) {
    const pending = stage.hold && !stage.hold.done && (hand.pose === 'v' || hand.pose === 'fist')
    handOverlay(ctx, hand, pending ? stage.hold!.progress : 0)
  }
}
