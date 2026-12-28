import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import { assertDemoEnvironment, assertDemoMode, removeVercelObservabilityEnvironment, vercelObservabilityEnvironmentKey } from './src/services/demo-security.ts'

const frontendRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ mode }) => {
  assertDemoMode(mode)
  delete process.env[vercelObservabilityEnvironmentKey]
  const fileEnvironment = loadEnv(mode, frontendRoot, '')
  assertDemoEnvironment(removeVercelObservabilityEnvironment({ ...fileEnvironment, ...process.env }))

  return {
    root: frontendRoot,
    envDir: frontendRoot,
    envPrefix: [],
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
      cors: {
        origin: ['http://localhost:5174', 'http://127.0.0.1:5174'],
        credentials: false,
      },
    },
    preview: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
    },
    build: {
      sourcemap: false,
    },
  }
})
