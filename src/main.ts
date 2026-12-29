import './style.css'
import { Camera } from './camera.ts'
import { Gestures, mapHand } from './gestures.ts'
import { distance, maxStrings, span } from './strings.ts'
import type { Wire } from './strings.ts'
import { backdrop, fit, paint } from './render.ts'
import type { Vibration } from './render.ts'
import { StringsAudio } from './sound.ts'

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const stage = get('stage')
const video = document.querySelector('video')!
const camera = new Camera(video)
const audio = new StringsAudio()
const gestures = new Gestures()
const hits = new Map<Wire, Vibration>()
let size = { w: 1, h: 1 }
let ctx: CanvasRenderingContext2D
let animation = 0
let lastActivity = -Infinity
let feedback = ''
let feedbackUntil = 0
let audioCheck = 0

function show(id: string, text: string) {
  const el = get(id)
  if (el.textContent !== text) el.textContent = text
}
function notify(message: string, now: number) {
  feedback = message
  feedbackUntil = now + 1350
}

function hints(now: number) {
  const {hands, wires, edit, hold, instrument} = gestures
  show('instrument', instrument === 'qifteli' ? 'Qifteli' : 'Guitar')
  let cue = now < feedbackUntil ? feedback : ''
  let tip = ''
  if (hold && !hold.done && hold.progress > 0.15) {
    cue = hold.action === 'switch' ? 'Hold to switch sound' : 'Hold to clear'
  } else if (edit) {
    if (distance(edit.wire.a, edit.wire.b) < span(size) * 0.065) {
      tip = edit.original ? 'Release to remove this string' : 'Pull your hands farther apart'
    } else if (wires.length === 1) {
      tip = Object.keys(edit.holders).length === 2 ? 'Open one hand to anchor its end' : 'Pluck with your free hand or release to set the note'
    }
  } else if (!wires.length && !hold) {
    if (hands.length < 2) {
      tip = hands.length ? 'Bring your other hand into view' : 'Raise both hands to begin  ·  Hold a V sign to switch sound'
    } else {
      tip = 'Pinch thumb and index finger on both hands, then pull apart'
    }
  } else if (!hold && now - lastActivity > 4600) {
    tip = wires.length === maxStrings ? 'Pinch an end and shorten the string to remove it' :
      'Hold a V sign to switch sound  ·  Hold two fists to clear'
  }
  show('tip', tip)
  show('cue', cue)
}

function render(now: number) {
  animation = 0
  for (const [wire, hit] of hits) if (now - hit.start > 890) hits.delete(wire)
  paint(ctx, size, gestures, hits, now)
  if (hits.size) invalidate()
}
function invalidate() {
  if (!animation) animation = requestAnimationFrame(render)
}
function resize() {
  const next = { w: stage.clientWidth, h: stage.clientHeight }
  if (!next.w || !next.h) return
  gestures.reset()
  for (const w of gestures.wires) {
    for (const p of [w.a, w.b]) {
      p.x *= next.w / size.w
      p.y *= next.h / size.h
    }
  }
  size = next
  ctx = fit(get('surface'), size)
  backdrop(fit(get('sky'), size), size)
  invalidate()
}
resize()
new ResizeObserver(resize).observe(stage)

function unlockAudio() {
  if (audio.ready) return
  audio.enable()
  clearTimeout(audioCheck)
  audioCheck = window.setTimeout(() => {
    get('unlock').hidden = audio.ready || camera.state !== 'on'
  }, 350)
}
// Some browsers require one direct interaction for Web Audio even after
// camera permission. There are no on-screen controls or input modes.
window.addEventListener('pointerdown', unlockAudio)
window.addEventListener('keydown', unlockAudio)

camera.onState = (state, error) => {
  const on = state === 'on'
  stage.classList.toggle('live', on)
  get('welcome').hidden = on
  get('unlock').hidden = true
  show('tip','')
  show('cue','')
  gestures.reset()
  hits.clear()
  if (on) unlockAudio()
  else {
    audio.damp()
    show('title', error ? 'Camera unavailable' : 'Starting camera…')
    show('detail', error ? error + ' Reload this page to retry.' : 'Allow camera access to play. Video stays on this device.')
  }
  invalidate()
}

camera.onFrame = (points, time) => {
  if (document.hidden) return
  const hands = points.map(p => mapHand(p, {w:video.videoWidth, h:video.videoHeight}, size))
  const before = gestures.wires.length
  const previous = gestures.edit?.wire
  const previousPitch = previous?.midi
  const {hits: plucks, command} = gestures.frame(hands, time, size)
  const {instrument, wires, edit} = gestures
  if (command || before > wires.length) {
    audio.damp()
    hits.clear()
    if (command) notify(command === 'clear' ? 'Strings cleared' : instrument === 'guitar' ? 'Guitar' : 'Qifteli', time)
    else if (previous && before > wires.length) notify('String removed', time)
  }
  if (previous && previous.midi !== previousPitch && wires.includes(previous)) {
    audio.retune(wires.indexOf(previous), previous.midi)
  }
  if (previous && !edit && wires.length === 1 && wires.includes(previous)) notify('Sweep your index finger across the string', time)
  if (plucks.length || edit || command) lastActivity = time
  for (const [n, hit] of plucks.entries()) {
    const wire = wires[hit.i]
    if (!wire) continue
    const delay = n * 0.008
    // Never enqueue silent gestures to burst into sound on a later unlock.
    if (audio.ready) audio.pluck(instrument, hit.i, wire.midi, hit.velocity, delay)
    hits.set(wire, { ...hit, midi: wire.midi, start: performance.now() + delay * 1000 })
  }
  if (audio.ready) get('unlock').hidden = true
  hints(time)
  invalidate()
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    gestures.reset()
    audio.damp()
  }
})
window.addEventListener('pagehide', () => camera.stop())
window.addEventListener('pageshow', e => { if (e.persisted) void camera.start() })
void camera.start()
