import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import axios from 'axios'
import { createDemoApiClient } from './demo-api-client.js'
import { demoAdapter } from './demo-data.js'
import { assertDemoEnvironment, assertDemoMode, removeVercelObservabilityEnvironment, vercelObservabilityEnvironmentKey } from './demo-security.js'

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const sourceRoot = join(frontendRoot, 'src')
const artifactVerifier = join(frontendRoot, 'scripts', 'verify-demo-artifacts.mjs')

test('remove somente a observabilidade injetada pela Vercel e mantém os demais bloqueios', () => {
  const vercelEnvironment = {
    MODE: 'demo',
    [vercelObservabilityEnvironmentKey]: '{"sentinel":"must-not-bundle"}',
    VITE_VERCEL_OTHER_SETTING: 'must-still-fail',
  }
  const sanitized = removeVercelObservabilityEnvironment(vercelEnvironment)
  assert.equal(sanitized[vercelObservabilityEnvironmentKey], undefined)
  assert.equal(sanitized.VITE_VERCEL_OTHER_SETTING, 'must-still-fail')
  assert.throws(() => assertDemoEnvironment(sanitized), /VITE_VERCEL_OTHER_SETTING/)
  assert.equal(vercelEnvironment[vercelObservabilityEnvironmentKey], '{"sentinel":"must-not-bundle"}')
})

test('build DEMO reproduz ambiente Vercel e não incorpora observabilidade no bundle', () => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const sentinel = 'VercelObservabilitySentinel_DoNotBundle_9f7a'
  const result = spawnSync(npm, ['run', 'build:demo'], {
    cwd: frontendRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, [vercelObservabilityEnvironmentKey]: `{"sentinel":"${sentinel}"}` },
  })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const bundle = sourceFiles(join(frontendRoot, 'dist')).filter(path => /\.js$/.test(path)).map(path => readFileSync(path, 'utf8')).join('\n')
  assert.doesNotMatch(bundle, new RegExp(sentinel))
})

test('DEMO exige modo explícito e rejeita configuração de serviços externos', () => {
  assert.doesNotThrow(() => assertDemoMode('demo'))
  assert.throws(() => assertDemoMode('production'), /modo inesperado/)
  assert.throws(() => assertDemoEnvironment({ VITE_API_URL: 'https://api.invalid' }), /VITE_API_URL/)
  assert.throws(() => assertDemoEnvironment({ vite_api_url: 'https://api.invalid' }), /vite_api_url/)
  assert.throws(() => assertDemoEnvironment({ VITE_BACKEND_URL: 'https://backend.invalid' }), /VITE_BACKEND_URL/)
  assert.throws(() => assertDemoEnvironment({ DATABASE_URL: 'postgres://invalid' }), /DATABASE_URL/)
  assert.doesNotThrow(() => assertDemoEnvironment({ MODE: 'demo' }))
  assert.doesNotThrow(() => assertDemoEnvironment({ MODE: 'demo', DEV: true, PROD: false, SSR: false }))
  assert.throws(() => assertDemoEnvironment({ VITE_API_URL: false }), /VITE_API_URL/)
  assert.throws(() => assertDemoEnvironment({ VITE_DEMO_MODE: 'true' }), /VITE_DEMO_MODE/)
  assert.throws(() => createDemoApiClient({ MODE: 'production' }), /modo inesperado/)
  assert.throws(() => createDemoApiClient({ MODE: 'demo', VITE_API_URL: 'https://api.invalid' }), /VITE_API_URL/)
})

test('cliente DEMO usa exclusivamente o adaptador e não permite URLs ou transporte alternativos', async () => {
  const client = createDemoApiClient({ MODE: 'demo' })
  assert.equal(client.defaults.adapter, demoAdapter)
  assert.equal(client.defaults.baseURL, undefined)
  assert.equal(client.defaults.allowAbsoluteUrls, false)
  assert.equal(client.defaults.withCredentials, false)

  const auth = await client.get('/auth/me')
  assert.equal(auth.data.user.email, 'visitante@osgestor.demo')
  await assert.rejects(client.get('/rota-nao-simulada'), error =>
    axios.isAxiosError(error) && error.code === 'DEMO_ENDPOINT_NOT_SIMULATED')
  await assert.rejects(client.get('https://api.invalid/health'), /Transporte DEMO recusado/)
  const alternateAdapter = async config => ({
    data: {},
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  })
  await assert.rejects(client.get('/auth/me', { adapter: alternateAdapter }), /Transporte DEMO recusado/)
})

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    if (entry.isFile() && /\.(?:ts|tsx|js|jsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) return [path]
    return []
  })
}

test('código de aplicação não cria canais HTTP fora do adaptador DEMO', () => {
  const directNetwork = /\bfetch\s*\(|\bnew\s+(?:XMLHttpRequest|WebSocket)\b|\bnavigator\.sendBeacon\s*\(|\baxios\.(?:request|get|delete|head|options|post|put|patch)\s*\(/
  const files = sourceFiles(sourceRoot)
  const violations = files.filter(path => directNetwork.test(readFileSync(path, 'utf8')))
  assert.deepEqual(violations.map(path => relative(sourceRoot, path)), [])

  const axiosClients = files
    .filter(path => /\baxios\.create\s*\(/.test(readFileSync(path, 'utf8')))
    .map(path => relative(sourceRoot, path).replace(/\\/g, '/'))
  assert.deepEqual(axiosClients, ['services/demo-api-client.ts'])

  const viteConfig = readFileSync(join(frontendRoot, 'vite.config.ts'), 'utf8')
  assert.match(viteConfig, /assertDemoMode\(mode\)/)
  assert.doesNotMatch(viteConfig, /\bproxy\s*:/)
  assert.match(viteConfig, /host:\s*'127\.0\.0\.1'/)
})

function verifyArtifacts(directory: string) {
  return spawnSync(process.execPath, [artifactVerifier, directory], { encoding: 'utf8' })
}

test('verificador de artefatos permite recursos web e bloqueia dados/ambientes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'osgestor-demo-artifacts-'))
  try {
    const assets = join(directory, 'assets')
    mkdirSync(assets)
    writeFileSync(join(assets, 'app.js'), 'console.log("demo")')
    writeFileSync(join(assets, 'logo.png'), 'image')
    assert.equal(verifyArtifacts(directory).status, 0)

    writeFileSync(join(directory, 'customers.csv'), 'nome,email')
    writeFileSync(join(directory, '.env.production'), 'VITE_API_URL=https://api.invalid')
    const result = verifyArtifacts(directory)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /customers\.csv/)
    assert.match(result.stderr, /\.env\.production/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('verificador falha fechado para diretório inexistente', () => {
  const missing = join(tmpdir(), `osgestor-demo-missing-${process.pid}`)
  const result = verifyArtifacts(missing)
  assert.equal(result.status, 1)
})
