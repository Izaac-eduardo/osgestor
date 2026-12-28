import type { DemoMaintenanceEntry } from '../accounting-model'
import { csvExport, pdfExport } from '../exports'
import { badRequest, notFound } from '../errors'
import type { DemoState } from '../model'
import type { DemoRequest, DemoResult } from './catalogs'

const categories = ['PECAS_EXTERNAS', 'SERVICOS_TERCEIRIZADOS', 'MATERIAIS_ALMOXARIFADO', 'MAO_DE_OBRA_INTERNA'] as const
type Category = typeof categories[number]
const asNumber = (value: number) => value.toFixed(2)
const queryValue = (request: DemoRequest, key: string) => request.query[key] === undefined ? '' : String(request.query[key])

function filteredEntries(request: DemoRequest, state: DemoState): DemoMaintenanceEntry[] {
  const from = queryValue(request, 'data_inicio')
  const to = queryValue(request, 'data_fim')
  const fleetId = queryValue(request, 'frota_id')
  const fleetCode = queryValue(request, 'frota_codigo').toLocaleLowerCase('pt-BR')
  const category = queryValue(request, 'natureza') || queryValue(request, 'categoria')
  const source = queryValue(request, 'origem')
  return state.accounting.entries.filter(entry =>
    (!from || entry.data >= from) &&
    (!to || entry.data <= to) &&
    (!fleetId || entry.frota_id === fleetId) &&
    (!fleetCode || state.fleets.find(fleet => fleet.id === entry.frota_id)?.codigo.toLocaleLowerCase('pt-BR').includes(fleetCode)) &&
    (!category || entry.categoria === category) &&
    (!source || entry.origem === source) &&
    entry.status_compartilhada !== 'DESCONSIDERADA' &&
    entry.status_compartilhada !== 'AGUARDANDO_DECISAO'
  )
}

function totals(entries: DemoMaintenanceEntry[]) {
  const result: Record<Category, number> = { PECAS_EXTERNAS: 0, SERVICOS_TERCEIRIZADOS: 0, MATERIAIS_ALMOXARIFADO: 0, MAO_DE_OBRA_INTERNA: 0 }
  for (const entry of entries) {
    if (entry.fora_custo_manutencao) continue
    result[entry.categoria] += entry.valor
  }
  const gerencial = categories.reduce((sum, category) => sum + result[category], 0)
  const efetivo = gerencial - result.MAO_DE_OBRA_INTERNA
  return {
    pecas_externas: asNumber(result.PECAS_EXTERNAS),
    servicos_terceirizados: asNumber(result.SERVICOS_TERCEIRIZADOS),
    materiais_almoxarifado: asNumber(result.MATERIAIS_ALMOXARIFADO),
    mao_obra_interna: asNumber(result.MAO_DE_OBRA_INTERNA),
    total_efetivo: asNumber(efetivo),
    total_gerencial: asNumber(gerencial),
  }
}

function detail(entry: DemoMaintenanceEntry, state: DemoState) {
  const fleet = state.fleets.find(item => item.id === entry.frota_id)
  return {
    data: entry.data,
    referencia: entry.referencia,
    categoria: entry.categoria,
    descricao: entry.descricao,
    quantidade: entry.quantidade,
    unidade: entry.unidade,
    valor: asNumber(entry.valor),
    origem: entry.origem,
    prestador: entry.prestador,
    funcionario: entry.funcionario,
    frota_id: entry.frota_id,
    frota: fleet?.codigo || null,
    placa: fleet?.placa || null,
  }
}

function sharedExpenses(request: DemoRequest, state: DemoState): DemoResult {
  const from = queryValue(request, 'data_inicio')
  const to = queryValue(request, 'data_fim')
  const items = state.accounting.entries.filter(entry =>
    entry.compartilhada && (!from || entry.data >= from) && (!to || entry.data <= to),
  )
  const fleetless = items.map(entry => ({
    id: entry.id,
    data_conta: entry.data,
    nota_original: entry.nota_original,
    controle_original: entry.controle_original,
    produto_original: entry.descricao,
    valor_total: asNumber(entry.valor),
    classificacao: entry.categoria,
    subcentro_original: entry.subcentro_original,
    despesa_compartilhada_status: entry.status_compartilhada,
    decidido_por: entry.decidido_por,
    decidido_em: null,
    frota_id: entry.frota_id,
    frota: null,
    placa: null,
    fora_custo_manutencao: entry.fora_custo_manutencao,
    motivo_fora_custo_manutencao: entry.motivo_fora_custo_manutencao,
  }))
  const approved = items.filter(entry => entry.status_compartilhada === 'APROVADA')
  return {
    data: {
      total: items.length,
      aguardando_decisao: items.filter(entry => entry.status_compartilhada === 'AGUARDANDO_DECISAO').length,
      aprovadas: approved.length,
      desconsideradas: items.filter(entry => entry.status_compartilhada === 'DESCONSIDERADA').length,
      valor_aprovado: asNumber(approved.reduce((sum, entry) => sum + entry.valor, 0)),
      itens: fleetless,
    },
  }
}

export function handleMaintenance(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/manutencao-financeira/despesas-compartilhadas' && request.method === 'GET') return sharedExpenses(request, state)
  const entries = filteredEntries(request, state)
  if (request.path === '/manutencao-financeira/totais' && request.method === 'GET') return { data: totals(entries) }
  if (request.path === '/manutencao-financeira/detalhes' && request.method === 'GET') {
    return { data: entries.filter(entry => !entry.fora_custo_manutencao).map(entry => detail(entry, state)) }
  }
  if (request.path === '/manutencao-financeira/por-frota' && request.method === 'GET') {
    const grouped = new Map<string, DemoMaintenanceEntry[]>()
    for (const entry of entries) {
      if (!entry.frota_id || entry.fora_custo_manutencao) continue
      grouped.set(entry.frota_id, [...(grouped.get(entry.frota_id) || []), entry])
    }
    const rows = [...grouped].map(([fleetId, items]) => {
      const fleet = state.fleets.find(item => item.id === fleetId)
      if (!fleet) return null
      return {
        frota_id: fleet.id,
        prefixo: fleet.codigo,
        placa: fleet.placa,
        lancamentos: items.length,
        ...totals(items),
      }
    }).filter((item): item is NonNullable<typeof item> => item !== null)
    return { data: rows }
  }
  const exportMatch = request.path.match(/^\/manutencao-financeira\/exportar\.(pdf|csv|xlsx)$/)
  if (exportMatch && request.method === 'GET') {
    const visible = entries.filter(entry => !entry.fora_custo_manutencao)
    const rows = [
      ['Data', 'Referência', 'Frota', 'Categoria', 'Descrição', 'Quantidade', 'Unidade', 'Valor', 'Origem'],
      ...visible.map(entry => {
        const fleet = state.fleets.find(item => item.id === entry.frota_id)
        return [entry.data, entry.referencia, fleet?.codigo || 'Compartilhada', entry.categoria, entry.descricao, entry.quantidade, entry.unidade, asNumber(entry.valor), entry.origem]
      }),
    ]
    if (exportMatch[1] === 'pdf') {
      const lines = rows.map(row => row.join(' | '))
      const result = pdfExport('manutencao-demo.pdf', ['Relatório de manutenção — DEMO sintética', ...lines])
      return result
    }
    if (exportMatch[1] === 'xlsx') return badRequest('A DEMO exporta CSV local; não gera um arquivo Excel com extensão incompatível.')
    return csvExport('manutencao-demo.csv', rows)
  }
  if (request.path.startsWith('/manutencao-financeira/')) return notFound('Rota financeira DEMO não encontrada.')
  return null
}
