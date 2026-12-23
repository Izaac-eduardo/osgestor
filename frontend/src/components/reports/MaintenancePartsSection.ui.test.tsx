import assert from 'node:assert/strict'
import test from 'node:test'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { JSDOM } from 'jsdom'
import userEvent from '@testing-library/user-event'
import { api } from '../../services/api'
import type { PartsRanking, PartsRankingItem } from '../../types/maintenance'
import { MaintenancePartsSection } from './MaintenancePartsSection'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/manutencao' })
Object.assign(globalThis, { window: dom.window, document: dom.window.document, Node: dom.window.Node, HTMLElement: dom.window.HTMLElement, HTMLSelectElement: dom.window.HTMLSelectElement, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(dom.window.HTMLElement.prototype, { attachEvent() {}, detachEvent() {} })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator })
const filters = { data_inicio: '2029-06-01', data_fim: '2029-06-30', obra_id: 'obra-a', frota_id: 'frota-a' }
const item = (overrides: Partial<PartsRankingItem> = {}): PartsRankingItem => ({ chave: 'A', codigo_produto: 'A', descricao: 'Filtro', descricoes: ['Filtro'], origem: 'OS', unidade: 'UN', unidades_informadas: ['UN'], quantidade_consumida: '4', ocorrencias: 2, ocorrencias_sem_quantidade: 0, custo_total: '100.00', participacao_percentual: 71.43, ...overrides })
const initial = (): PartsRanking => ({ estado: 'PRONTO', filtros: { modo: 'custo', busca: '', ordem: 'desc', pagina: 1, limite: 10 }, custo_total_elegivel: '140.00', custo_filtrado: '140.00', produtos_distintos: 2, produtos_distintos_filtrados: 2, ocorrencias_elegiveis: 3, ocorrencias_sem_unidade: 0, ocorrencias_sem_quantidade: 0, unidades_disponiveis: ['L', 'UN'], total: 2, paginas: 1, itens: [item(), item({ chave: 'B', codigo_produto: 'B', descricao: 'Óleo', descricoes: ['Óleo'], unidade: 'L', quantidade_consumida: '10', ocorrencias: 1, custo_total: '40.00', participacao_percentual: 28.57 })], avisos: [] })
type Request = { url: string; params: Record<string, unknown> }
async function mount(data = initial(), respond: (request: Request) => unknown = () => data) {
  const requests: Request[] = []
  const previous = api.defaults.adapter
  api.defaults.adapter = async config => {
    const request = { url: config.url!, params: config.params as Record<string, unknown> }
    requests.push(request)
    return { data: await respond(request), status: 200, statusText: 'OK', config, headers: {} }
  }
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<MaintenancePartsSection filters={filters} initialRanking={data} />))
  return { container, requests, user: userEvent.setup({ document: dom.window.document }), unmount: async () => { await act(async () => root.unmount()); container.remove(); api.defaults.adapter = previous } }
}
const button = (container: HTMLElement, text: string) => Array.from(container.querySelectorAll('button')).find(node => node.textContent === text)!

test('gráfico, tabela e indicadores distinguem quantidade consumida e ocorrências', async () => {
  const view = await mount()
  try {
    assert.ok(view.container.querySelector('[role=img]'))
    const rows = view.container.querySelectorAll('tbody tr')
    assert.equal(rows.length, 2)
    assert.equal(rows[0]!.children[2]!.textContent, '4')
    assert.equal(rows[0]!.children[4]!.textContent, '2')
    assert.ok(view.container.textContent?.includes('Ocorrências são lançamentos'))
    assert.equal(view.requests.length, 0, 'primeira página usa o modelo do relatório já carregado')
  } finally { await view.unmount() }
})
test('maior consumo exige uma unidade e mantém filtros financeiros no endpoint comum', async () => {
  const data = initial()
  const view = await mount(data, request => {
    const unit = request.params.pecas_unidade as string | undefined
    return { ...data, estado: unit ? 'PRONTO' : 'SELECIONE_UNIDADE', filtros: { ...data.filtros, modo: 'consumo', unidade: unit }, itens: unit ? [data.itens[1]] : [], total: unit ? 1 : 0, paginas: unit ? 1 : 0 }
  })
  try {
    await act(async () => view.user.click(button(view.container, 'Maior consumo')))
    assert.equal(view.container.querySelector('[role=img]'), null)
    assert.ok(view.container.textContent?.includes('Litros, quilogramas e unidades não são comparados'))
    await act(async () => view.user.selectOptions(view.container.querySelectorAll('select')[0]!, 'L'))
    assert.equal(view.container.querySelectorAll('tbody tr').length, 1)
    assert.equal(view.container.querySelector('tbody tr')!.children[3]!.textContent, 'L')
    const request = view.requests.at(-1)!
    assert.equal(request.url, '/manutencao-financeira/ranking-pecas')
    assert.equal(request.params.pecas_modo, 'consumo'); assert.equal(request.params.pecas_unidade, 'L')
    assert.equal(request.params.obra_id, filters.obra_id); assert.equal(request.params.frota_id, filters.frota_id)
    assert.equal(request.params.data_inicio, filters.data_inicio); assert.equal(request.params.data_fim, filters.data_fim)
  } finally { await view.unmount() }
})
test('paginação, pesquisa, ordenação e limpeza usam filtros de ranking sem alterar os financeiros', async () => {
  const data = { ...initial(), total: 12, paginas: 2, produtos_distintos: 12, produtos_distintos_filtrados: 12 }
  data.itens = Array.from({ length: 10 }, (_, index) => item({ chave: String(index), codigo_produto: String(index) }))
  const view = await mount(data, request => ({ ...data, filtros: { ...data.filtros, modo: 'custo', busca: request.params.pecas_busca ?? '', ordem: request.params.pecas_ordem, pagina: request.params.pecas_pagina, limite: request.params.pecas_limite }, itens: request.params.pecas_pagina === 2 ? [item({ codigo_produto: 'P11' }), item({ chave: 'P12', codigo_produto: 'P12' })] : data.itens }))
  try {
    await act(async () => view.user.click(button(view.container, 'Próxima')))
    assert.equal(view.requests.at(-1)!.params.pecas_pagina, 2)
    assert.ok(view.container.textContent?.includes('P11'))
    await act(async () => view.user.type(view.container.querySelector('input[type=search]')!, 'PARAFUSO'))
    await act(async () => view.user.click(button(view.container, 'Pesquisar')))
    assert.equal(view.requests.at(-1)!.params.pecas_pagina, 1)
    assert.equal(view.requests.at(-1)!.params.pecas_busca, 'PARAFUSO')
    await act(async () => view.user.selectOptions(view.container.querySelectorAll('select')[1]!, 'asc'))
    assert.equal(view.requests.at(-1)!.params.pecas_ordem, 'asc')
    await act(async () => view.user.selectOptions(view.container.querySelectorAll('select')[2]!, '25'))
    assert.equal(view.requests.at(-1)!.params.pecas_limite, 25)
    await act(async () => view.user.click(button(view.container, 'Limpar análise')))
    assert.equal((view.container.querySelector('input') as HTMLInputElement).value, '')
    assert.equal(view.requests.at(-1)!.params.pecas_busca, undefined)
    assert.equal(view.requests.at(-1)!.params.obra_id, filters.obra_id)
  } finally { await view.unmount() }
})
test('exportação opcional usa a pesquisa aplicada, modalidade e página exibidas', async () => {
  const data = initial(); data.filtros.busca = 'Filtro'; data.filtros.ordem = 'asc'
  const originalClick = dom.window.HTMLAnchorElement.prototype.click
  dom.window.HTMLAnchorElement.prototype.click = () => undefined
  const view = await mount(data, () => new Blob(['exportação']))
  try {
    await act(async () => view.user.type(view.container.querySelector('input')!, ' ainda não aplicado'))
    await act(async () => view.user.click(button(view.container, 'Excel com análise')))
    const request = view.requests.at(-1)!
    assert.equal(request.url, '/manutencao-financeira/exportar.xlsx')
    assert.equal(request.params.incluir_pecas, true)
    assert.equal(request.params.pecas_busca, 'Filtro')
    assert.equal(request.params.pecas_ordem, 'asc')
    assert.equal(request.params.pecas_pagina, 1)
    assert.equal(request.params.data_inicio, filters.data_inicio)
  } finally { await view.unmount(); dom.window.HTMLAnchorElement.prototype.click = originalClick }
})
test('estado sem consumo confirmado não mostra barras com quantidades presumidas', async () => {
  const data = initial()
  data.estado = 'SEM_CONSUMO_CONFIAVEL'; data.itens = []; data.unidades_disponiveis = []; data.filtros.modo = 'consumo'
  const view = await mount(data)
  try {
    assert.equal(view.container.querySelector('table'), null)
    assert.equal(view.container.querySelector('[role=img]'), null)
    assert.ok(view.container.textContent?.includes('Não há unidades e quantidades confirmadas'))
  } finally { await view.unmount() }
})
