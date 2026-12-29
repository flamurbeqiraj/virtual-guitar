import { HandLandmarker } from '@mediapipe/tasks-vision'

let model: HandLandmarker

self.onmessage = async ({ data }) => {
  const frame: ImageBitmap | undefined = data.frame
  try {
    if (!frame) {
      model = await HandLandmarker.createFromOptions(data.files, {
        baseOptions: { modelAssetPath: data.model, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.52,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      })
      self.postMessage({ ready: true })
    } else {
      const result = model.detectForVideo(frame, data.time)
      self.postMessage({ points: result.landmarks, time: data.time })
    }
  } catch (error) {
    self.postMessage({ error: String(error) })
  } finally {
    frame?.close()
  }
}
