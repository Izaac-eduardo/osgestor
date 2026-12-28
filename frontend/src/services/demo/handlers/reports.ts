import { notFound } from '../errors'
import { csvExport, pdfExport } from '../exports'
import type { DemoRequest, DemoResult } from './catalogs'
import type { DemoState, DemoServiceOrder } from '../model'

const query = (request: DemoRequest, key: string) => request.query[key] === undefined ? '' : String(request.query[key])
const cost = (order: DemoServiceOrder) => order.produtos.reduce((sum, item) => sum + item.valor_total, 0) + order.servicos.reduce((sum, item) => sum + item.valor, 0)
const activeOrders = (request: DemoRequest, state: DemoState) => {
  const from = query(request, 'data_inicio')
  const to = query(request, 'data_fim')
  return state.serviceOrders.filter(order =>
    (!from || order.data_abertura >= from) &&
    (!to || order.data_abertura <= to) &&
    (!query(request, 'obra_id') || order.obra_id === query(request, 'obra_id')) &&
    (!query(request, 'frota_codigo') || order.frota_codigo?.toLocaleUpperCase('pt-BR').includes(query(request, 'frota_codigo').toLocaleUpperCase('pt-BR'))) &&
    (!query(request, 'prefixo_frota_id') || order.prefixo_frota_id === query(request, 'prefixo_frota_id')) &&
    (!query(request, 'status') || order.status === query(request, 'status')) &&
    (!query(request, 'natureza_os') || order.natureza_os === query(request, 'natureza_os')) &&
    (!query(request, 'categoria_servico') || order.categoria_servico === query(request, 'categoria_servico')) &&
    order.status !== 'CANCELADA',
  )
}

function expensesByProject(request: DemoRequest, state: DemoState) {
  const grouped = new Map<string, DemoServiceOrder[]>()
  for (const order of activeOrders(request, state)) {
    const id = order.obra_id || ''
    grouped.set(id, [...(grouped.get(id) || []), order])
  }
  return [...grouped].map(([id, orders]) => {
    const project = state.projects.find(item => item.id === id)
    const labor = orders.reduce((sum, order) => sum + order.servicos.filter(service => service.classificacao_servico === 'INTERNO').reduce((value, service) => value + service.valor, 0), 0)
    const thirdParty = orders.reduce((sum, order) => sum + order.servicos.filter(service => service.classificacao_servico === 'TERCEIRO').reduce((value, service) => value + service.valor, 0), 0)
    const products = orders.reduce((sum, order) => sum + order.produtos.reduce((value, item) => value + item.valor_total, 0), 0)
    return { obra_id: project?.id || null, obra_codigo: project?.codigo || null, obra_nome: project?.nome || 'Sem obra vinculada', total_mao_obra_interna: labor, total_servicos_terceiros: thirdParty, total_produtos: products, total_gasto: labor + thirdParty + products, quantidade_os: orders.length }
  }).sort((a, b) => b.total_gasto - a.total_gasto)
}

function expensesByVehicle(request: DemoRequest, state: DemoState) {
  const grouped = new Map<string, DemoServiceOrder[]>()
  for (const order of activeOrders(request, state)) {
    const id = order.frota_id || ''
    grouped.set(id, [...(grouped.get(id) || []), order])
  }
  return [...grouped].map(([id, orders]) => {
    const fleet = state.fleets.find(item => item.id === id)
    const project = state.projects.find(item => item.id === orders[0]?.obra_id)
    const labor = orders.reduce((sum, order) => sum + order.servicos.filter(service => service.classificacao_servico === 'INTERNO').reduce((value, service) => value + service.valor, 0), 0)
    const thirdParty = orders.reduce((sum, order) => sum + order.servicos.filter(service => service.classificacao_servico === 'TERCEIRO').reduce((value, service) => value + service.valor, 0), 0)
    const products = orders.reduce((sum, order) => sum + order.produtos.reduce((value, item) => value + item.valor_total, 0), 0)
    const prefix = state.prefixes.find(item => item.id === fleet?.prefixo_frota_id)
    return { obra_id: project?.id || null, obra_codigo: project?.codigo || null, obra_nome: project?.nome || null, prefixo_frota_id: prefix?.id || '', frota_prefixo: prefix?.codigo || null, frota_numero: fleet?.numero ? Number(fleet.numero) : null, frota_codigo: fleet?.codigo || null, total_mao_obra_interna: labor, total_servicos_terceiros: thirdParty, total_produtos: products, total_gasto: labor + thirdParty + products, quantidade_os: orders.length }
  }).sort((a, b) => b.total_gasto - a.total_gasto)
}

function weekStart(dateValue: string) {
  const date = new Date(`${dateValue}T12:00:00Z`)
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() - day + 1)
  return date.toISOString().slice(0, 10)
}

function ordersByWeek(request: DemoRequest, state: DemoState) {
  const groups = new Map<string, number>()
  for (const order of activeOrders(request, state)) {
    const start = weekStart(order.data_abertura)
    groups.set(start, (groups.get(start) || 0) + 1)
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([start, quantity]) => {
    const date = new Date(`${start}T12:00:00Z`)
    const year = date.getUTCFullYear()
    const firstThursday = new Date(Date.UTC(year, 0, 4))
    const week = Math.ceil(((date.getTime() - firstThursday.getTime()) / 86400000 + (firstThursday.getUTCDay() || 7)) / 7)
    return { ano: year, semana: week, data_inicio_semana: start, quantidade_os: quantity }
  })
}

function thirdPartyReport(request: DemoRequest, state: DemoState) {
  const orders = activeOrders(request, state).filter(order => order.natureza_os === 'TERCEIRO')
  const grouped = new Map<string, Array<{ order: DemoServiceOrder; description: string; value: number }>>()
  for (const order of orders) {
    for (const service of order.servicos) {
      const category = service.categoria_gerencial || 'SEM_CLASSIFICACAO'
      grouped.set(category, [...(grouped.get(category) || []), { order, description: service.descricao, value: service.valor }])
    }
  }
  const categories = [...grouped].map(([category, values]) => ({
    categoria: category,
    quantidade_itens: values.length,
    quantidade_os: new Set(values.map(item => item.order.id)).size,
    valor: values.reduce((sum, item) => sum + item.value, 0),
    percentual: orders.length ? values.reduce((sum, item) => sum + item.value, 0) / orders.reduce((sum, order) => sum + cost(order), 0) * 100 : 0,
  }))
  const total = orders.reduce((sum, order) => sum + order.servicos.filter(service => service.classificacao_servico === 'TERCEIRO').reduce((value, service) => value + service.valor, 0), 0)
  const classified = categories.filter(item => item.categoria !== 'SEM_CLASSIFICACAO').reduce((sum, item) => sum + item.valor, 0)
  return {
    total_terceiros: total,
    valor_classificado: classified,
    valor_nao_classificado: total - classified,
    valor_sem_proveniencia: 0,
    cobertura_percentual: total ? classified / total * 100 : 0,
    diferenca_reconciliacao: total - categories.reduce((sum, item) => sum + item.valor, 0),
    quantidade_os: orders.length,
    quantidade_os_classificadas: new Set(orders.filter(order => order.servicos.some(service => service.categoria_gerencial)).map(order => order.id)).size,
    categorias: categories,
  }
}

function exportReport(request: DemoRequest, state: DemoState): DemoResult | null {
  const match = request.path.match(/^\/relatorios\/(gastos-por-obra|gastos-por-veiculo|os-por-semana|ordens-servico)\/(excel|pdf)$/)
  if (!match || request.method !== 'GET') return null
  const kind = match[1] === 'ordens-servico' ? 'os-por-semana' : match[1]!
  const data = kind === 'gastos-por-obra' ? expensesByProject(request, state) : kind === 'gastos-por-veiculo' ? expensesByVehicle(request, state) : ordersByWeek(request, state)
  const rows = kind === 'gastos-por-obra'
    ? [['Obra', 'O.S.', 'Mão de obra interna', 'Serviços terceiros', 'Produtos', 'Total'], ...(data as ReturnType<typeof expensesByProject>).map(item => [item.obra_nome, item.quantidade_os, item.total_mao_obra_interna, item.total_servicos_terceiros, item.total_produtos, item.total_gasto])]
    : kind === 'gastos-por-veiculo'
      ? [['Frota', 'O.S.', 'Mão de obra interna', 'Serviços terceiros', 'Produtos', 'Total'], ...(data as ReturnType<typeof expensesByVehicle>).map(item => [item.frota_codigo || 'Sem frota', item.quantidade_os, item.total_mao_obra_interna, item.total_servicos_terceiros, item.total_produtos, item.total_gasto])]
      : [['Semana', 'O.S.'], ...(data as ReturnType<typeof ordersByWeek>).map(item => [item.data_inicio_semana, item.quantidade_os])]
  if (match[2] === 'pdf') return pdfExport(`${kind}-demo.pdf`, [`Relatorio ${kind} - DEMO sintetica`, ...rows.map(row => row.join(' | '))])
  return csvExport(`${kind}-demo.csv`, rows)
}

export function handleReports(request: DemoRequest, state: DemoState): DemoResult | null {
  const exported = exportReport(request, state)
  if (exported) return exported
  if (request.path === '/relatorios/gastos-por-obra' && request.method === 'GET') return { data: expensesByProject(request, state) }
  if (request.path === '/relatorios/gastos-por-veiculo' && request.method === 'GET') return { data: expensesByVehicle(request, state) }
  if (request.path === '/relatorios/os-por-semana' && request.method === 'GET') return { data: ordersByWeek(request, state) }
  if (request.path === '/relatorios/terceiros-categorias' && request.method === 'GET') return { data: thirdPartyReport(request, state) }
  const categoryItems = request.path.match(/^\/relatorios\/terceiros-categorias\/([^/]+)\/itens$/)
  if (categoryItems && request.method === 'GET') {
    const category = decodeURIComponent(categoryItems[1]!)
    const report = thirdPartyReport(request, state)
    const orders = activeOrders(request, state).filter(order => order.natureza_os === 'TERCEIRO')
    const items = orders.flatMap(order => order.servicos.filter(service => (service.categoria_gerencial || 'SEM_CLASSIFICACAO') === category).map(service => ({
      codigo_poli: null,
      descricao: service.descricao,
      subcategoria_gerencial: service.subcategoria_gerencial,
      valor: service.valor.toFixed(2),
      numero_os: order.numero_os,
      data_abertura: order.data_abertura,
      obra_codigo: order.obra_codigo || '',
      obra_nome: order.obra_nome || 'Sem obra vinculada',
      frota: order.frota_codigo || 'Sem frota',
    })))
    const page = Math.max(1, Number(query(request, 'page')) || 1)
    const pageSize = 20
    void report
    return { data: { page, page_size: pageSize, total: items.length, items: items.slice((page - 1) * pageSize, page * pageSize) } }
  }
  if (request.path.startsWith('/relatorios/')) return notFound('Rota de relatórios DEMO não encontrada.')
  return null
}
