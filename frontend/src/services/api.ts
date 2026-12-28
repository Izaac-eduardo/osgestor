import { createDemoApiClient } from './demo-api-client'
import { assertDemoMode, type DemoEnvironment } from './demo-security'
import { demoUser } from './demo-data'

const environment = (import.meta as ImportMeta & { env?: DemoEnvironment }).env || {}
export const buildMode = typeof environment.MODE === 'string' ? environment.MODE : ''
assertDemoMode(buildMode)
export const isDemoMode = true
export const api = createDemoApiClient(environment)
export { demoUser }

api.interceptors.response.use(response => response, error => {
  const requestUrl = typeof error.config?.url === 'string' ? error.config.url : ''
  const isPasswordChange = requestUrl === '/auth/change-password' || requestUrl.endsWith('/auth/change-password')
  if (error.response?.status === 401 && !isPasswordChange && typeof window !== 'undefined') window.dispatchEvent(new Event('osgestor:unauthorized'))
  return Promise.reject(error)
})
