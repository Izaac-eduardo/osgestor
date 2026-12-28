import axios from 'axios'
import { demoAdapter } from './demo-data'
import { assertDemoEnvironment, assertDemoMode, type DemoEnvironment } from './demo-security'

function isAbsoluteUrl(url: string): boolean {
  return /^[a-z][a-z\d+.-]*:/i.test(url) || url.startsWith('//')
}

export function createDemoApiClient(environment: DemoEnvironment) {
  assertDemoMode(typeof environment.MODE === 'string' ? environment.MODE : '')
  assertDemoEnvironment(environment)

  const client = axios.create({
    adapter: demoAdapter,
    allowAbsoluteUrls: false,
    withCredentials: false,
    headers: { 'Content-Type': 'application/json' },
  })

  client.interceptors.request.use(config => {
    if (config.adapter !== demoAdapter || config.baseURL || config.allowAbsoluteUrls !== false || !config.url || isAbsoluteUrl(config.url)) {
      throw new Error('Transporte DEMO recusado: somente rotas relativas pelo adaptador local são permitidas.')
    }
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      config.headers.delete('Content-Type')
    }
    return config
  })

  return client
}
