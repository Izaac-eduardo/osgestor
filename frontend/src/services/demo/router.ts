import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { DemoApiError } from './errors'
import { demoStore } from './storage'
import { handleAdmin } from './handlers/admin'
import { handleCatalogs, type DemoRequest, type DemoResult } from './handlers/catalogs'
import { handleDashboard } from './handlers/dashboard'
import { handleOrders } from './handlers/orders'
import { handleImports } from './handlers/imports-os'
import { handleAccounting } from './handlers/accounting'
import { handleMaintenance } from './handlers/maintenance'
import { handleFuel } from './handlers/fuel'
import { handleLotations } from './handlers/lotations'
import { handleReports } from './handlers/reports'

async function bodyOf(value: unknown): Promise<unknown> {
  if (value === undefined) return {}
  if (typeof FormData !== 'undefined' && value instanceof FormData) {
    const body: Record<string, unknown> = {}
    for (const [key, entry] of value.entries()) {
      if (typeof entry === 'string') body[key] = entry
      else {
        body[`${key}Nome`] = entry.name
        body[`${key}Conteudo`] = await entry.text()
      }
    }
    return body
  }
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { throw new DemoApiError(400, 'O corpo JSON da requisição DEMO é inválido.', 'DEMO_INVALID_JSON') }
}

function response(config: InternalAxiosRequestConfig, result: DemoResult): AxiosResponse {
  return { data: result.data, status: result.status || 200, statusText: result.status === 204 ? 'No Content' : 'OK', headers: result.headers || {}, config, request: {} }
}

function errorResponse(config: InternalAxiosRequestConfig, error: unknown): AxiosError {
  const apiError = error instanceof DemoApiError ? error : new DemoApiError(400, error instanceof Error ? error.message : 'Erro demonstrativo.')
  return new AxiosError(apiError.message, apiError.code, config, undefined, { data: { code: apiError.code, message: apiError.message }, status: apiError.status, statusText: 'DEMO ERROR', headers: {}, config, request: {} })
}

export async function dispatchDemoRequest(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  try {
    const request: DemoRequest = { method: (config.method || 'get').toUpperCase(), path: String(config.url || '').split('?')[0].replace(/\/$/, '') || '/', query: (config.params || {}) as Record<string, unknown>, body: await bodyOf(config.data) }
    let result: DemoResult | null = null
    demoStore.update(state => {
      const handled = handleAdmin(request, state) ||
        handleDashboard(request, state) ||
        handleReports(request, state) ||
        handleCatalogs(request, state) ||
        handleOrders(request, state) ||
        handleImports(request, state) ||
        handleAccounting(request, state) ||
        handleMaintenance(request, state) ||
        handleLotations(request, state) ||
        handleFuel(request, state)
      if (!handled) throw new DemoApiError(501, `Operação DEMO ainda não simulada: ${request.method} ${request.path}.`, 'DEMO_ENDPOINT_NOT_SIMULATED')
      result = handled
    })
    return response(config, result!)
  } catch (error) {
    throw errorResponse(config, error)
  }
}
