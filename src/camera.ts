import loader from '@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.js?url'
import binary from '@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.wasm?url'
import type { Point } from './strings.ts'

export type CameraState = 'off' | 'starting' | 'on'

function message(error: unknown) {
  switch ((error as Error)?.name) {
    case 'NotAllowedError': return 'Camera blocked. Allow camera access for this site, then try again.'
    case 'NotFoundError':
    case 'OverconstrainedError': return 'No camera found. Connect one or select another camera in settings.'
    case 'NotReadableError': return 'Camera busy. Close other apps using it and try again.'
    default: return 'Could not start the camera. Check your camera and try again.'
  }
}

export class Camera {
  state: CameraState = 'off'
  private video: HTMLVideoElement
  private stream?: MediaStream
  private worker?: Worker
  private session = 0
  private raf = 0
  private watchdog = 0
  onState: (state: CameraState, error?: string) => void = () => {}
  onFrame: (points: Point[][], time: number) => void = () => {}

  constructor(video: HTMLVideoElement) {
    this.video = video
  }

  stop(error?: string) {
    this.session++
    cancelAnimationFrame(this.raf)
    clearTimeout(this.watchdog)
    this.worker?.terminate()
    this.worker = undefined
    this.stream?.getTracks().forEach(t => t.stop())
    this.stream = undefined
    this.video.srcObject = null
    this.state = 'off'
    this.onState(this.state, error)
  }

  async start(deviceId?: string) {
    if (this.state !== 'off') this.stop()
    if (!navigator.mediaDevices?.getUserMedia) {
      return this.stop('Camera access requires localhost or HTTPS in a supported browser.')
    }
    const session = ++this.session
    const current = () => this.session === session
    this.state = 'starting'
    this.onState(this.state)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? {deviceId: {exact: deviceId}} : {facingMode: 'user'}),
          width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 },
        },
      })
      if (!current()) return stream.getTracks().forEach(t => t.stop())
      this.stream = stream
      stream.getVideoTracks()[0].onended = () => {
        if (current()) this.stop('Camera disconnected. Reconnect it and start again.')
      }
      const video = this.video
      video.srcObject = stream
      const fail = (why: unknown) => {
        if (!current()) return
        console.error('Hand tracking', why)
        this.stop('Hand tracking could not start. Try a current version of Chrome or Edge.')
      }
      this.watchdog = window.setTimeout(() => fail('Initialization timed out'), 25000)
      await video.play()
      if (!current()) return
      const worker = this.worker = new Worker(new URL('./vision.worker.ts', import.meta.url), {type: 'module'})
      let busy = false, last = -1
      // Never queue old frames behind a slow inference.
      const next = async (time: number) => {
        if (!current()) return
        this.raf = requestAnimationFrame(next)
        if (busy || video.readyState < 2 || video.currentTime === last) return
        busy = true
        last = video.currentTime
        const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight))
        try {
          const frame = await createImageBitmap(video, {
            resizeWidth: Math.round(video.videoWidth * scale),
            resizeHeight: Math.round(video.videoHeight * scale),
            resizeQuality: 'low',
          })
          if (!current()) return frame.close()
          worker.postMessage({frame, time}, [frame])
        } catch (error) { fail(error) }
      }
      worker.onerror = fail
      worker.onmessage = ({data}) => {
        if (!current()) return
        if (data.error) return fail(data.error)
        if (data.ready) {
          this.raf = requestAnimationFrame(next)
        } else {
          busy = false
          if (this.state === 'starting') {
            clearTimeout(this.watchdog)
            this.onState(this.state = 'on')
          }
          this.onFrame(data.points, data.time)
        }
      }
      const absolute = (url: string) => new URL(url, document.baseURI).href
      worker.postMessage({
        files: { wasmLoaderPath: absolute(loader), wasmBinaryPath: absolute(binary) },
        model: absolute(import.meta.env.BASE_URL + 'hand_landmarker.task'),
      })
    } catch (error) {
      if (current()) this.stop(message(error))
    }
  }
}
