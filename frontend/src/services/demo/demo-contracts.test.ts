import assert from 'node:assert/strict'
import test from 'node:test'
import axios, { type InternalAxiosRequestConfig } from 'axios'
import { demoAdapter } from '../demo-data.js'
import { handleCatalogs, type DemoRequest } from './handlers/catalogs.js'
import { handleAdmin } from './handlers/admin.js'
import { handleDashboard } from './handlers/dashboard.js'
import { DemoApiError } from './errors.js'
import { initialDemoState } from './fixtures.js'
import { DemoStore, DEMO_STORAGE_KEY } from './storage.js'

class MemoryStorage {
  private values = new Map<string, string>()
  getItem(key: string) { return this.values.get(key) || null }
  setItem(key: string, value: string) { this.values.set(key, value) }
  removeItem(key: string) { this.values.delete(key) }
}

const request = (method: string, path: string, body: unknown = {}, query: Record<string, unknown> = {}): DemoRequest => ({ method, path, body, query })

test('armazenamento DEMO persiste, versiona e restaura o estado inicial', () => {
  const storage = new MemoryStorage(); const first = new DemoStore(storage); const original = first.snapshot().projects.length
  first.update(state => { state.projects.push({ ...state.projects[0]!, id: 'demo-added', codigo: 'OBR999', nome: 'Obra temporária', status: 'ATIVA' }) })
  assert.equal(new DemoStore(storage).snapshot().projects.length, original + 1)
  assert.equal(JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).version, 2)
  first.reset(); assert.equal(new DemoStore(storage).snapshot().projects.length, original)
})

test('cadastros aplicam filtros, CRUD, duplicidade, inexistência e conflitos', () => {
  const state = initialDemoState()
  const listed = handleCatalogs(request('GET', '/obras', {}, { status: 'ATIVA', nome: 'demo' }), state)!.data as Array<{ status: string }>
  assert.ok(listed.length > 0 && listed.every(item => item.status === 'ATIVA'))
  assert.throws(() => handleCatalogs(request('POST', '/funcionarios', { nome: 'Duplicado', matricula: 'DEMO001', status: 'ATIVO' }), state), (error: unknown) => error instanceof DemoApiError && error.status === 409)
  assert.throws(() => handleCatalogs(request('GET', '/frotas/demo-inexistente'), state), (error: unknown) => error instanceof DemoApiError && error.status === 404)
  assert.throws(() => handleCatalogs(request('DELETE', '/obras/demo-obra-001'), state), (error: unknown) => error instanceof DemoApiError && error.status === 409)
})

test('usuários aplicam filtros e rejeitam duplicidade e senha inválida', () => {
  const state = initialDemoState()
  const result = handleAdmin(request('GET', '/admin/usuarios', {}, { role: 'GESTOR' }), state)!.data as { items: Array<{ role: string }>; total: number }
  assert.equal(result.total, 1); assert.equal(result.items[0]?.role, 'GESTOR')
  assert.throws(() => handleAdmin(request('POST', '/admin/usuarios', { username: 'admin.demo', email: 'novo@osgestor.demo', password: '12345678', role: 'OPERADOR', status: 'ATIVO' }), state), (error: unknown) => error instanceof DemoApiError && error.status === 409)
  assert.throws(() => handleAdmin(request('POST', '/admin/usuarios', { username: 'novo.demo', email: 'novo@osgestor.demo', password: 'curta', role: 'OPERADOR', status: 'ATIVO' }), state), (error: unknown) => error instanceof DemoApiError && error.status === 400)
})

test('Dashboard é calculado a partir das ordens fictícias filtradas', () => {
  const state = initialDemoState()
  const dates = state.orders.map(order => order.data_abertura).sort()
  const result = handleDashboard(request('GET', '/dashboard/resumo', {}, { data_inicio: dates[0], data_fim: dates.at(-1) }), state)!.data as { resumo: { gasto_total: number; total_os: number }; status: Record<string, number> }
  const active = state.orders.filter(order => order.status !== 'CANCELADA')
  assert.equal(result.resumo.total_os, state.orders.length)
  assert.equal(result.resumo.gasto_total, active.reduce((total, order) => total + order.total_produtos + order.total_mao_obra_interna + order.total_servicos_terceiros, 0))
  assert.equal(result.status.FINALIZADA, state.orders.filter(order => order.status === 'FINALIZADA').length)
})

test('adapter integra handlers, respostas e erros HTTP demonstrativos', async () => {
  const list = await demoAdapter({ url: '/obras', method: 'get', params: {} } as InternalAxiosRequestConfig)
  assert.ok(Array.isArray(list.data)); assert.equal(list.status, 200)
  const next = await demoAdapter({ url: '/obras/proximo-codigo', method: 'get', params: {} } as InternalAxiosRequestConfig)
  assert.match((next.data as { codigo: string }).codigo, /^OBR\d{3}$/)
  await assert.rejects(demoAdapter({ url: '/obras', method: 'post', data: JSON.stringify({ codigo: 'OBR001', nome: 'Duplicada', status: 'ATIVA' }) } as InternalAxiosRequestConfig), error => axios.isAxiosError(error) && error.response?.status === 409)
})
