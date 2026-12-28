import type { DemoOrderMetric, DemoState } from '../model'
import type { DemoRequest, DemoResult } from './catalogs'
import { badRequest } from '../errors'

const categories = ['LAVAGEM', 'MECANICA', 'AUTO_ELETRICA', 'ELETRICA', 'BORRACHARIA', 'LUBRIFICACAO', 'SOLDAGEM', 'FUNILARIA', 'HIDRAULICA', 'OUTROS']
const query = (request: DemoRequest, key: string) => request.query[key] === undefined || request.query[key] === '' ? undefined : String(request.query[key])
const money = (order: DemoOrderMetric) => order.total_produtos + order.total_mao_obra_interna + order.total_servicos_terceiros
type DashboardPayload = { resumo: { total_os: number; gasto_total: number; produtos: number; servicos: number; interna: number; terceiros: number }; status: Record<string, number> }

function validDate(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)))
}

function filteredOrders(request: DemoRequest, state: DemoState): { orders: DemoOrderMetric[]; start: string; end: string } {
  const dates = state.orders.map(order => order.data_abertura).sort(); const start = query(request, 'data_inicio') || dates[0]!; const end = query(request, 'data_fim') || dates.at(-1)!
  if (!validDate(start) || !validDate(end) || start > end) badRequest('Período inválido. Use datas no formato YYYY-MM-DD.')
  const obra = query(request, 'obra_id'); const status = query(request, 'status'); const natureza = query(request, 'natureza_os'); const frota = query(request, 'frota_codigo')?.replace(/[\s-]/g, '').toLocaleUpperCase('pt-BR'); const category = query(request, 'categoria_servico'); const categoria = query(request, 'categoria')
  if (status && !['ABERTA', 'EM_ANDAMENTO', 'FINALIZADA', 'AGUARDANDO_PECA', 'CANCELADA'].includes(status)) badRequest('status inválido.')
  if (natureza && !['INTERNA', 'MATERIAL', 'TERCEIRO'].includes(natureza)) badRequest('natureza_os inválida.')
  if (category && !categories.includes(category)) badRequest('categoria_servico inválida.')
  return { start, end, orders: state.orders.filter(order => order.data_abertura >= start && order.data_abertura <= end && (!obra || order.obra_id === obra) && (!status || order.status === status) && (!natureza || order.natureza_os === natureza) && (!frota || (order.frota_codigo || '').replace(/[\s-]/g, '').toLocaleUpperCase('pt-BR') === frota) && (!category || order.categoria_servico === category) && (!categoria || order.categoria_servico === categoria.replace(/^OS:/, ''))) }
}

function dashboard(request: DemoRequest, state: DemoState): DemoResult {
  const { orders, start, end } = filteredOrders(request, state); const active = orders.filter(order => order.status !== 'CANCELADA')
  const sum = (pick: (order: DemoOrderMetric) => number) => active.reduce((total, order) => total + pick(order), 0)
  const status = Object.fromEntries(['ABERTA', 'EM_ANDAMENTO', 'FINALIZADA', 'AGUARDANDO_PECA', 'CANCELADA'].map(item => [item, orders.filter(order => order.status === item).length]))
  const naturezas = ['INTERNA', 'MATERIAL', 'TERCEIRO'].map(natureza => { const group = active.filter(order => order.natureza_os === natureza); return { natureza, quantidade: group.length, gasto: group.reduce((total, order) => total + money(order), 0) } })
  const daily: Array<{ data: string; quantidade: number }> = []; for (let cursor = new Date(`${start}T12:00:00Z`), last = new Date(`${end}T12:00:00Z`); cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) { const data = cursor.toISOString().slice(0, 10); daily.push({ data, quantidade: orders.filter(order => order.data_abertura === data).length }) }
  const ranking = (key: 'obra_id' | 'frota_codigo') => { const rows = new Map<string, { quantidade_os: number; gasto: number }>(); for (const order of active) { const identifier = order[key] || (key === 'obra_id' ? 'SEM_OBRA' : 'SEM_FROTA'); const row = rows.get(identifier) || { quantidade_os: 0, gasto: 0 }; row.quantidade_os += 1; row.gasto += money(order); rows.set(identifier, row) } return [...rows.entries()].map(([identifier, row]) => key === 'obra_id' ? { codigo: state.projects.find(project => project.id === identifier)?.codigo || 'SEM OBRA', nome: state.projects.find(project => project.id === identifier)?.nome || 'Sem obra vinculada', ...row } : { frota: identifier, ...row }).sort((a, b) => b.gasto - a.gasto).slice(0, 5) }
  const classifications = new Map<string, { quantidade: number; valor: number }>(); for (const order of active) for (const item of order.classificacoes) { const row = classifications.get(item.classificacao) || { quantidade: 0, valor: 0 }; row.quantidade += 1; row.valor += item.valor; classifications.set(item.classificacao, row) }
  const hours = new Map<string, number>(); for (const order of active) for (const item of order.horas) hours.set(item.funcionario, (hours.get(item.funcionario) || 0) + item.minutos)
  const data = { periodo: { data_inicio: start, data_fim: end }, resumo: { total_os: orders.length, gasto_total: sum(money), produtos: sum(order => order.total_produtos), servicos: sum(order => order.total_mao_obra_interna + order.total_servicos_terceiros), interna: sum(order => order.total_mao_obra_interna), terceiros: sum(order => order.total_servicos_terceiros), produtos_os: active.filter(order => order.total_produtos > 0).length, interna_os: active.filter(order => order.natureza_os === 'INTERNA').length, terceiros_os: active.filter(order => order.natureza_os === 'TERCEIRO').length, ticket_medio: active.length ? sum(money) / active.length : 0, os_com_custo: active.filter(order => money(order) > 0).length, os_sem_custo: active.filter(order => money(order) === 0).length }, status, naturezas, composicao: { produtos: sum(order => order.total_produtos), servicos: sum(order => order.total_mao_obra_interna + order.total_servicos_terceiros) }, os_por_dia: daily, top_obras: ranking('obra_id'), top_frotas: ranking('frota_codigo'), categorias: categories.map(category => ({ categoria: category, quantidade: active.filter(order => order.natureza_os === 'INTERNA' && order.categoria_servico === category).length })).filter(item => item.quantidade), classificacao_servicos: [...classifications.entries()].map(([classificacao, row]) => ({ classificacao, ...row })), servicos_sem_classificacao: classifications.get('INDETERMINADO')?.quantidade || 0, horas_funcionarios: [...hours.entries()].map(([funcionario, minutos]) => ({ funcionario, minutos })) }
  return { data }
}

export function handleDashboard(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/dashboard/resumo' && request.method === 'GET') return dashboard(request, state)
  if (request.path === '/relatorios/resumo' && request.method === 'GET') { const result = dashboard(request, state).data as DashboardPayload; return { data: { quantidade_os: result.resumo.total_os, os_abertas: result.status.ABERTA, os_em_andamento: result.status.EM_ANDAMENTO, os_aguardando_peca: result.status.AGUARDANDO_PECA, os_finalizadas: result.status.FINALIZADA, os_canceladas: result.status.CANCELADA, total_mao_obra_interna: result.resumo.interna, total_servicos_terceiros: result.resumo.terceiros, total_produtos: result.resumo.produtos, total_gasto: result.resumo.gasto_total } } }
  if (request.path === '/ordens-servico/categorias-filtro' && request.method === 'GET') return { data: categories.map(value => ({ origem: 'OS' as const, valor: value, value: `OS:${value}`, label: `${value} (O.S.)` })) }
  return null
}
