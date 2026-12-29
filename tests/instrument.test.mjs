import { test } from 'node:test'
import assert from 'node:assert/strict'
import { distance, note, pitch, Strummer } from '../src/strings.ts'
import { mapHand, Gestures, classify } from '../src/gestures.ts'
import { frequency, synthesize } from '../src/sound.ts'

const size = { w: 1000, h: 562.5 }
const xy = (x,y) => ({x,y})
const wire = (ax,ay,bx,by) => ({a:xy(ax,ay),b:xy(bx,by),midi:64,color:'#abdcff'})
const wires = [100,200,300,400].map(y=>wire(100,y,900,y))

test('length sets pitch, independently of angle or viewport resolution', () => {
  assert.equal(note(pitch(xy(0,0), xy(320,0),size)), 'A4')
  assert.equal(note(pitch(xy(0,0), xy(0,320),size)), 'A4')
  assert.equal(note(pitch(xy(0,0), xy(640,0),{w:2000,h:1125})), 'A4')
  assert.equal(note(pitch(xy(0,0), xy(435,0),size)), 'C4')
  assert.ok(pitch(xy(0,0),xy(120,0),size) > pitch(xy(0,0),xy(270,0),size))
  assert.equal(pitch(xy(0,0),xy(1000,0),size),40)
  assert.ok(pitch(xy(0,0),xy(750,0),size) > pitch(xy(0,0),xy(950,0),size))
  assert.equal(pitch(xy(0,0),xy(328,0),size,69),69)
})

test('a sweep plucks every string in order and ignores hovering and gaps', () => {
  const s = new Strummer()
  const sweep = (y,t) => s.move(xy(500,y),t,wires,5).map(p=>p.i)
  assert.deepEqual(sweep(50,0),[])
  assert.deepEqual(sweep(460,50),[0,1,2,3])
  assert.deepEqual(sweep(50,180),[3,2,1,0])
  assert.deepEqual(sweep(101,210),[])
  assert.deepEqual(sweep(98,240),[])
  assert.deepEqual(sweep(440,590),[])
})
test('diagonal and vertical strings only sound within the anchors', () => {
  const s = new Strummer()
  const strings = [wire(100,100,400,400), wire(200,10,200,400)]
  s.move(xy(100,250),0,strings,1)
  const hits = s.move(xy(400,250),70,strings,1)
  assert.deepEqual(hits.map(h=>h.i),[1,0])
  assert.ok(Math.abs(hits[1].t-0.5)<0.00001)
  s.reset()
  s.move(xy(500,450),0,strings,1)
  assert.deepEqual(s.move(xy(500,550),65,strings,1),[])
})

function hand(x,y,pose='play') {
  const p = Array.from({length:21}, () => xy(x,y+90))
  p[0]=xy(x,y+180)
  p[4]=xy(x+(pose==='pinch'?3:60),y)
  p[8]=xy(x,y)
  if(pose==='fist') {
    p[8]=xy(x,y+95)
    p[4]=xy(x+35,y+85)
  }
  if(pose==='v')p[12]=xy(x+55,y)
  return p
}
const pinch = (x,y=200)=>hand(x,y,'pinch')
const feed = (g,t,...points) => g.frame(points,t,size)
const start = g => {
  feed(g,0,pinch(200),pinch(520))
  feed(g,90,pinch(200),pinch(520))
  assert.equal(g.wires.length,1)
  assert.ok(g.edit)
}

test('pinch recognition distinguishes drawing, switching and clearing',()=>{
  for (const pose of ['fist','v','play','pinch']) assert.equal(classify(hand(200,200,pose),false),pose)
})

test('release one end, stretch the other, and pluck the new pitch with the free hand', () => {
  const g = new Gestures()
  start(g)
  const w = g.wires[0], firstPitch = w.midi
  feed(g,120,hand(200,200),pinch(520))
  feed(g,160,hand(210,200),pinch(540))
  const fixed = w.a
  feed(g,280,hand(250,140),pinch(640))
  const {hits} = feed(g,350,pinch(670),hand(250,250))
  assert.equal(hits.length,1)
  assert.equal(hits[0].i,0)
  assert.ok(w.midi < firstPitch)
  assert.deepEqual(w.a,fixed)
  feed(g,400,hand(250,250),hand(670,200))
  assert.deepEqual(feed(g,450,hand(250,250),hand(670,200)).hits,[])
  assert.equal(g.edit,undefined)
  assert.equal(g.wires.length,1)
  assert.ok(distance(w.a,w.b)>400)
})

test('noisy pinch delays release and missed tracking cancels a draft', () => {
  const g = new Gestures()
  start(g)
  feed(g,140,hand(200,200),hand(520,200))
  feed(g,175,pinch(200),pinch(520))
  assert.ok(g.edit)
  for (const t of [240,340,490]) assert.deepEqual(feed(g,t).hits,[])
  assert.equal(g.wires.length,0)
  assert.equal(g.edit,undefined)
})

test('release with both hands, pick the string up again and collapse it to remove', () => {
  const g = new Gestures()
  start(g)
  feed(g,120,hand(200,200),hand(520,200))
  assert.equal(feed(g,175,hand(200,200),hand(520,200)).hits.length,1)
  assert.equal(g.edit,undefined)
  feed(g,340,pinch(200))
  feed(g,465,pinch(200))
  assert.ok(g.edit.original)
  feed(g,515,pinch(350))
  feed(g,575,pinch(510))
  feed(g,610,hand(510,200))
  feed(g,660,hand(510,200))
  assert.equal(g.wires.length,0)
})

test('holding V toggles exactly once without changing pitches and two fists clear', () => {
  const g = new Gestures()
  g.wires = [wire(100,150,450,180)]
  const events = []
  for(let t=0;t<2400;t+=100) events.push(feed(g,t,hand(250,200,'v')).command)
  assert.deepEqual(events.filter(Boolean),['switch'])
  assert.equal(g.instrument,'guitar')
  assert.equal(g.wires[0].midi,64)
  for(let t=2400;t<3900;t+=100) events.push(feed(g,t,hand(250,200,'fist'),hand(760,200,'fist')).command)
  assert.deepEqual(events.filter(Boolean),['switch','clear'])
  assert.equal(g.wires.length,0)
})

test('camera landmarks line up with the mirrored center crop', () => {
  assert.deepEqual(mapHand([xy(0.25,0.5),xy(0.5,0)],{w:800,h:600},{w:1000,h:500}),[xy(750,250),xy(500,-125)])
})

function rms(data) {
  return Math.sqrt(data.reduce((sum, s) => sum + s*s, 0) / data.length)
}
function power(data, hz, rate) {
  let re = 0, im = 0
  for (let i = 0; i < data.length; i++) {
    const phase = i * 2 * Math.PI * hz / rate
    re += data[i] * Math.cos(phase)
    im += data[i] * Math.sin(phase)
  }
  return Math.hypot(re, im) / data.length
}

test('low, mid and high notes have the intended pitch, finite headroom and a decaying envelope', () => {
  for (const instrument of ['guitar','qifteli']) {
    for (const midi of [40,59,64,76,88]) {
      const rate = 44100
      const data = synthesize(instrument,midi,rate)
      assert.ok(data.every(x => Math.abs(x) < 0.95))
      const attack = data.slice(0, rate/4)
      assert.ok(rms(attack) > 0.04)
      assert.ok(rms(data.slice(-rate/4)) < 0.008)
      const signal = data.slice(rate * 0.04, rate * 0.54)
      const f = frequency(midi)
      assert.ok(power(signal,f,rate) > 4 * power(signal, f*2**(1/12),rate))
    }
  }
})

test('at the same E4 the Qifteli has brighter high partials and a shorter decay', () => {
  const rate = 48000
  const [g,q] = ['guitar','qifteli'].map(name => synthesize(name,64,rate))
  const brightness = data => {
    const sample = data.slice(400, 6800)
    const f = frequency(64)
    return power(sample, f * 5, rate) / power(sample, f, rate)
  }
  assert.ok(brightness(q) > 2 * brightness(g))
  assert.ok(rms(q.slice(rate, rate*1.35)) < rms(g.slice(rate, rate*1.35)) / 2)
})

