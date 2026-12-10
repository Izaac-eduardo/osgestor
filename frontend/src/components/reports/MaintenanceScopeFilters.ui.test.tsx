import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { JSDOM } from 'jsdom'
import userEvent from '@testing-library/user-event'
import { api } from '../../services/api'
import { MaintenanceScopeFilters } from './MaintenanceScopeFilters'
import type { MaintenanceFilters } from '../../types/maintenance'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/manutencao' })
Object.assign(globalThis, { window: dom.window, document: dom.window.document, Node: dom.window.Node, HTMLElement: dom.window.HTMLElement, HTMLSelectElement: dom.window.HTMLSelectElement, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(dom.window.HTMLElement.prototype, { attachEvent() {}, detachEvent() {} })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator })

test('pesquisa de obra preserva seleção e opções especiais não enviam UUID fictício', async () => {
  const previous = api.defaults.adapter
  api.defaults.adapter = async config => ({
    data: config.url === '/obras' ? [{ id: 'obra-a', codigo: '101', nome: 'Ponte Sul' }, { id: 'obra-b', codigo: '202', nome: 'Estrada Norte' }] : [{ id: 'frota-a', codigo: 'CT01', placa: 'ABC1234' }],
    status: 200, statusText: 'OK', config, headers: {},
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  let values: Partial<MaintenanceFilters> = { obra_id: 'obra-a', frota_id: 'frota-a' }
  let resetKey = 0
  const render = async () => { await act(async () => root.render(<MaintenanceScopeFilters filters={values} resetKey={resetKey} onChange={scope => { values = scope }} />)) }
  const user = userEvent.setup({ document: dom.window.document })
  try {
    await render()
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
    const search = container.querySelector('input')!
    await act(async () => user.type(search, 'Norte'))
    const works = container.querySelector('input[aria-label="Pesquisar obra"]') as HTMLInputElement
    assert.ok(container.querySelector('datalist option[value="202 — Estrada Norte"]'))
    await act(async () => user.clear(works))
    await act(async () => user.type(works, 'Sem obra vinculada'))
    assert.equal(values.sem_obra, true)
    assert.equal(values.obra_id, undefined)
    await render()
    const fleet = container.querySelectorAll('select')[0]!
    await act(async () => user.selectOptions(fleet, 'SHARED'))
    assert.equal(values.despesas_compartilhadas, true)
    assert.equal(values.frota_id, undefined)
    await render()
    await act(async () => user.selectOptions(container.querySelectorAll('select')[0]!, 'frota-a'))
    assert.equal(values.frota_id, 'frota-a')
    assert.equal(values.despesas_compartilhadas, undefined)
    values = {}
    await render()
    assert.equal((container.querySelector('input[aria-label="Pesquisar obra"]') as HTMLInputElement).value, '')
    await act(async () => user.type(container.querySelector('input')!, 'Ponte'))
    resetKey += 1
    await render()
    assert.equal((container.querySelector('input') as HTMLInputElement).value, '')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    api.defaults.adapter = previous
  }
})
