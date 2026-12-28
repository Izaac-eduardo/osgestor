export class DemoApiError extends Error {
  readonly status: 400 | 404 | 409 | 501
  readonly code: string

  constructor(status: 400 | 404 | 409 | 501, message: string, code = 'DEMO_ERROR') {
    super(message)
    this.name = 'DemoApiError'
    this.status = status
    this.code = code
  }
}

export const badRequest = (message: string): never => { throw new DemoApiError(400, message, 'VALIDATION_ERROR') }
export const notFound = (message: string): never => { throw new DemoApiError(404, message, 'NOT_FOUND') }
export const conflict = (message: string): never => { throw new DemoApiError(409, message, 'CONFLICT') }

export function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) badRequest('O corpo da requisição deve ser um objeto.')
  return value as Record<string, unknown>
}

export function text(value: unknown, field: string, required = false): string | null {
  if (value === undefined || value === null) { if (required) badRequest(`${field} é obrigatório.`); return null }
  if (typeof value !== 'string') badRequest(`${field} deve ser um texto.`)
  const normalized = (value as string).trim()
  if (required && !normalized) badRequest(`${field} é obrigatório.`)
  return normalized || null
}

export function date(value: unknown, field: string): string | null {
  const parsed = text(value, field)
  if (parsed === null) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed) || Number.isNaN(Date.parse(`${parsed}T00:00:00Z`))) badRequest(`${field} deve estar no formato YYYY-MM-DD.`)
  return parsed
}

export const now = (): string => new Date().toISOString()
