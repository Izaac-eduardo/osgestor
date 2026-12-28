import assert from 'node:assert/strict'
import test from 'node:test'
import { initialDemoState } from './fixtures.js'
import { handleDashboard } from './handlers/dashboard.js'
import { handleMaintenance } from './handlers/maintenance.js'
import type { DemoRequest } from './handlers/catalogs.js'

const request = (path: string, query: Record<string, unknown> = {}): DemoRequest => ({ method: 'GET', path, body: {}, query })

test('fixture Etapa 03 cobre 12 meses e mantém dados recentes', () => {
  const state = initialDemoState()
  const months = new Set(state.orders.map(order => order.data_abertura.slice(0, 7)))
  const current = new Date()
  const expected = new Set(Array.from({ length: 12 }, (_, index) => {
    const value = new Date(current.getFullYear(), current.getMonth() - index, 1)
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
  }))
  assert.deepEqual([...expected].filter(month => months.has(month)).sort(), [...expected].sort())
  const today = new Date().toISOString().slice(0, 10)
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 14)
  assert.ok(state.orders.some(order => order.data_abertura >= cutoff.toISOString().slice(0, 10) && order.data_abertura <= today))
  assert.ok(state.orders.some(order => order.obra_id === null))
  assert.ok(new Set(state.orders.map(order => order.status)).size >= 4)
  assert.ok(new Set(state.orders.map(order => order.natureza_os)).size === 3)
})

test('dashboard e manutenção financeira partem da mesma composição de custos', () => {
  const state = initialDemoState()
  const from = [...state.orders].sort((a, b) => a.data_abertura.localeCompare(b.data_abertura))[0]!.data_abertura
  const dashboard = handleDashboard(request('/dashboard/resumo', { data_inicio: from, data_fim: new Date().toISOString().slice(0, 10) }), state)!.data as { resumo: { gasto_total: number } }
  const maintenance = handleMaintenance(request('/manutencao-financeira/totais'), state)!.data as { total_gerencial: string }
  assert.equal(Number(maintenance.total_gerencial), dashboard.resumo.gasto_total)
})
