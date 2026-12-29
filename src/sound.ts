import type { Instrument } from './strings.ts'

export const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

// A decaying sinusoidal mode. The recurrence avoids a trig function per
// sample and stops once this partial is inaudible.
function mode(data: Float32Array, rate: number, hz: number, gain: number, decay: number, phase = 0) {
  const step = Math.PI * 2 * hz / rate
  const r = Math.exp(-1 / (rate * decay))
  const a = 2 * r * Math.cos(step), b = r * r
  let prev = gain * Math.sin(phase - step) / r, cur = gain * Math.sin(phase)
  const end = Math.min(data.length, Math.ceil(rate * decay * 6.5))
  for (let i = 0; i < end; i++) {
    data[i] += cur
    const next = a * cur - b * prev
    prev = cur
    cur = next
  }
}

// Render one pick stroke. A near-bridge pick, brighter upper modes and a
// smaller resonating body give the çifteli its wiry, short attack.
export function synthesize(instrument: Instrument, midi: number, rate: number) {
  const folk = instrument === 'qifteli'
  const f = frequency(midi)
  const data = new Float32Array(Math.ceil(rate * (folk ? 2.2 : 4.1)))
  const pick = folk ? 0.076 : 0.182
  const stiffness = folk ? 0.000095 : 0.000029
  const sustain = (folk ? 0.33 : 0.56) * (220 / f) ** 0.21
  const modes = Math.min(55, Math.floor(Math.min(10800, rate * 0.42) / f))
  for (let n = 1; n <= modes; n++) {
    const hz = n * f * Math.sqrt(1 + stiffness * (n * n - 1))
    const decay = sustain / (1 + (folk ? 0.055 : 0.095) * (n - 1) ** 1.42)
    const gain = Math.sin(n * pick * Math.PI) / n ** (folk ? 1.1 : 1.32)
    const phase = Math.sin(n * 9.2) * 0.65
    mode(data, rate, hz, gain, decay, phase)
    // A second polarization decays at a different rate, causing gentle beating.
    if (n < 10) mode(data, rate, hz * 1.0016, gain * 0.29, decay * 1.29, phase + 1.4)
  }
  const body = folk ? [318, 575, 947, 1760, 2850] : [102, 194, 272, 427, 809]
  body.forEach((hz, i) => mode(data, rate, hz, 0.125 / (1 + i * 0.28), 0.052 / (1 + i * 0.4)))
  let peak = 0, noise = 0, burst = folk ? 0.21 : 0.155
  const fall = Math.exp(-1 / (rate * (folk ? 0.009 : 0.014)))
  for (let i = 0; i < data.length; i++) {
    if (burst > 0.0001) {
      noise += (Math.random() * 2 - 1 - noise) * (folk ? 0.62 : 0.32)
      data[i] += noise * burst
      burst *= fall
    }
    data[i] *= Math.min(1, i / (rate * 0.0015), (data.length - i) / (rate * 0.05))
    peak = Math.max(peak, Math.abs(data[i]))
  }
  for (let i = 0; i < data.length; i++) data[i] *= (folk ? 0.86 : 0.68) / peak
  return data
}

type Voice = { source: AudioBufferSourceNode; gain: GainNode; midi: number }

export class StringsAudio {
  private ctx?: AudioContext
  private master!: GainNode
  private room!: GainNode
  private mix!: GainNode
  private voices = new Map<number, Voice>()
  private buffers = new Map<string, AudioBuffer>()
  volume = 0.75
  reverb = 0.19

  get ready() {
    return this.ctx?.state === 'running'
  }

  enable() {
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' })
      this.master = ctx.createGain()
      this.mix = ctx.createGain()
      this.room = ctx.createGain()
      this.master.gain.value = this.volume
      this.room.gain.value = this.reverb
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -10
      limiter.ratio.value = 8
      limiter.attack.value = 0.002
      limiter.release.value = 0.14
      this.mix.connect(limiter).connect(this.master).connect(ctx.destination)
      const convolver = ctx.createConvolver()
      const impulse = ctx.createBuffer(2, ctx.sampleRate * 1.45, ctx.sampleRate)
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch)
        for (let i = Math.round(ctx.sampleRate * 0.012); i < data.length; i++)
          data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 4.5
      }
      convolver.buffer = impulse
      this.mix.connect(convolver).connect(this.room).connect(limiter)
    }
    if (this.ctx.state !== 'running') void this.ctx.resume()
  }

  retune(i: number, midi: number) {
    const voice = this.voices.get(i)
    if (!voice || !this.ctx) return
    voice.source.playbackRate.setTargetAtTime(2 ** ((midi - voice.midi) / 12), this.ctx.currentTime, 0.018)
  }

  private release(i: number) {
    const voice = this.voices.get(i)
    if (!voice) return
    const now = voice.gain.context.currentTime
    voice.gain.gain.cancelScheduledValues(now)
    voice.gain.gain.setTargetAtTime(0, now, 0.009)
    voice.source.stop(now + 0.055)
    this.voices.delete(i)
  }

  damp() {
    for (const i of this.voices.keys()) this.release(i)
  }

  private buffer(ctx: AudioContext, instrument: Instrument, midi: number) {
    const key = instrument + midi
    let buffer = this.buffers.get(key)
    if (!buffer) {
      const data = synthesize(instrument, midi, ctx.sampleRate)
      buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
      buffer.copyToChannel(data, 0)
      this.buffers.set(key, buffer)
    }
    return buffer
  }

  pluck(instrument: Instrument, i: number, midi: number, velocity: number, delay = 0) {
    const ctx = this.ctx
    if (!ctx) return
    const buffer = this.buffer(ctx, instrument, midi)
    this.release(i)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.detune.value = (Math.random() - 0.5) * 3
    const tone = ctx.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = Math.min(ctx.sampleRate * 0.45, (instrument === 'qifteli' ? 14000 : 9700) * velocity ** 1.5)
    tone.Q.value = -2
    const gain = ctx.createGain()
    gain.gain.value = velocity
    source.connect(tone).connect(gain).connect(this.mix)
    source.onended = () => {
      if (this.voices.get(i)?.source === source) this.voices.delete(i)
      source.disconnect()
      tone.disconnect()
      gain.disconnect()
    }
    this.voices.set(i, { source, gain, midi })
    source.start(ctx.currentTime + delay)
  }
}
