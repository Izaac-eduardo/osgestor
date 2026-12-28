import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import { dispatchDemoRequest } from './demo/router'

export const demoUser = {
  id: 'demo-user-visitor',
  username: 'Visitante DEMO',
  email: 'visitante@osgestor.demo',
  role: 'ADMIN' as const,
  status: 'ATIVO' as const,
  must_change_password: false,
}

export class DemoIsolationError extends Error {
  readonly code = 'DEMO_ENDPOINT_NOT_SIMULATED'
  readonly method: string
  readonly url: string

  constructor(method: string, url: string) {
    super(`Operação DEMO ainda não simulada: ${method.toUpperCase()} ${url}. Nenhuma requisição externa foi realizada.`)
    this.name = 'DemoIsolationError'
    this.method = method
    this.url = url
  }
}

function response<T>(config: InternalAxiosRequestConfig, data: T): AxiosResponse<T> {
  return { data, status: 200, statusText: 'OK', headers: {}, config, request: {} }
}

export function demoAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  const url = String(config.url || '').split('?')[0]
  const method = config.method || 'get'
  if (url === '/auth/me' && method.toLowerCase() === 'get') return Promise.resolve(response(config, { user: demoUser }))
  if (url === '/auth/login' && method.toLowerCase() === 'post') return Promise.resolve(response(config, { user: demoUser }))
  if (url === '/auth/logout' && method.toLowerCase() === 'post') return Promise.resolve(response(config, null))
  if (url === '/auth/change-password' && method.toLowerCase() === 'post') return Promise.resolve(response(config, { ok: true }))
  return dispatchDemoRequest(config)
}
