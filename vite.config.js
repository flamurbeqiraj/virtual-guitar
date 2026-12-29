import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  optimizeDeps: { include: ['@mediapipe/tasks-vision'] },
})
