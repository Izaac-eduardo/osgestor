export type DemoEnvironment = Record<string, unknown>

export const vercelObservabilityEnvironmentKey = 'VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG'

/** Removes only Vercel's build-time observability payload; all other external keys remain blocked. */
export function removeVercelObservabilityEnvironment(environment: DemoEnvironment): DemoEnvironment {
  const sanitized = { ...environment }
  delete sanitized[vercelObservabilityEnvironmentKey]
  return sanitized
}

const forbiddenEnvironmentKeys = new Set([
  'VITE_API_URL',
  'OSGESTOR_API_TARGET',
  'VITE_PRODUCTION_API_URL',
  'API_URL',
  'API_BASE_URL',
  'API_HOST',
  'API_PORT',
  'BACKEND_URL',
  'BACKEND_HOST',
  'BACKEND_PORT',
  'VITE_PUBLIC_ORIGIN',
  'PUBLIC_ORIGIN',
  'CORS_ORIGINS',
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'DATABASE_URL',
  'POSTGRES_DB',
  'POSTGRES_HOST',
  'POSTGRES_USER',
  'POSTGRES_PASSWORD',
  'PGHOST',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
])

export function assertDemoEnvironment(environment: DemoEnvironment): void {
  const configured = Object.entries(environment)
    .filter(([key, value]) => {
      if (value === undefined || value === null || !String(value).trim()) return false
      const normalizedKey = key.toUpperCase()
      return normalizedKey.startsWith('VITE_') ||
        forbiddenEnvironmentKeys.has(normalizedKey) ||
        /^VITE_.*(?:API|BACKEND|ORIGIN|ENDPOINT|PRODUCTION|BASE_URL|SERVER|DATABASE|DB_)/.test(normalizedKey) ||
        /^(?:API_|BACKEND_|DB_|POSTGRES_|PG)/.test(normalizedKey)
    })
    .map(([key]) => key)
    .sort()
  if (configured.length) {
    throw new Error(`Build DEMO recusado: configurações externas não são permitidas (${configured.join(', ')}).`)
  }
}

export function assertDemoMode(mode: string): void {
  if (mode !== 'demo') throw new Error(`Build demonstrativo recusado: modo inesperado (${mode || 'vazio'}).`)
}
