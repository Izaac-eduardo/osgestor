import { badRequest, conflict, date, notFound, objectBody, text } from '../errors'
import { csvExport, pdfExport } from '../exports'
import { demoDate } from '../dates'
import { isDemoSample } from '../samples'
import type {
  AbastecimentoHistoricoItem,
  AbastecimentoProduto,
  ConsumoFrotaItem,
  DestinatarioTipo,
  Entrada,
  EntradaDestino,
  ImportacaoCounts,
  PoliFrotaPreviewItem,
} from '../../../types/abastecimentos'
import type { DemoFuelImport, DemoFuelState } from '../fuel-model'
import type { DemoState } from '../model'
import type { DemoRequest, DemoResult } from './catalogs'

const timestamp = () => new Date().toISOString()
const query = (request: DemoRequest, key: string) => request.query[key] === undefined ? '' : String(request.query[key])
const normalized = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim()
const numeric = (value: unknown, field: string, min = 0) => {
  const number = Number(value)
  if (!Number.isFinite(number) || number < min) badRequest(`${field} deve ser um número maior ou igual a ${min}.`)
  return number
}
const validStatus = (value: unknown, field = 'status') => {
  const status = text(value, field, true)
  if (status !== 'ATIVO' && status !== 'INATIVO') return badRequest(`${field} inválido.`)
  return status as 'ATIVO' | 'INATIVO'
}
const list = <T>(items: T[], pageValue: string, limitValue: string) => {
  const page = Math.max(1, Number(pageValue) || 1)
  const limit = Math.min(100, Math.max(1, Number(limitValue) || 25))
  return { items: items.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: items.length, total_pages: Math.ceil(items.length / limit) } }
}
const findProduct = (fuel: DemoFuelState, id: string | null) => fuel.products.find(item => item.id === id)
const projectLabel = (state: DemoState, id: string) => state.projects.find(item => item.id === id)?.nome || ''
const fleetLabel = (state: DemoState, id: string | null) => state.fleets.find(item => item.id === id)?.codigo || ''

function historyFor(request: DemoRequest, state: DemoState): AbastecimentoHistoricoItem[] {
  const filters = {
    from: query(request, 'data_inicio'),
    to: query(request, 'data_fim'),
    obra: query(request, 'obra_id'),
    fleet: query(request, 'frota_id'),
    third: query(request, 'terceiro_id'),
    pump: normalized(query(request, 'bico')),
    product: normalized(query(request, 'produto')),
    recipientType: query(request, 'tipo_destinatario'),
    search: normalized(query(request, 'busca')),
  }
  return state.fuel.history.filter(item =>
    (!filters.from || item.data_hora.slice(0, 10) >= filters.from) &&
    (!filters.to || item.data_hora.slice(0, 10) <= filters.to) &&
    (!filters.obra || item.obra_id === filters.obra) &&
    (!filters.fleet || item.frota_id === filters.fleet) &&
    (!filters.third || item.terceiro_id === filters.third) &&
    (!filters.pump || normalized(`${item.bico_codigo_original} ${item.bico_descricao_original}`).includes(filters.pump)) &&
    (!filters.product || normalized(`${item.produto_codigo} ${findProduct(state.fuel, item.produto_id)?.nome}`).includes(filters.product)) &&
    (!filters.recipientType || item.tipo_destinatario === filters.recipientType) &&
    (!filters.search || normalized(`${item.identificacao_original} ${item.destinatario} ${item.identificador_externo}`).includes(filters.search)),
  ).sort((a, b) => b.data_hora.localeCompare(a.data_hora))
}

function historyResponse(request: DemoRequest, state: DemoState) {
  const filtered = historyFor(request, state)
  const page = list(filtered, query(request, 'page'), query(request, 'limit'))
  return {
    items: page.items,
    summary: {
      quantidade: filtered.length,
      total_litros: filtered.reduce((sum, item) => sum + item.litros, 0),
      total_valor: filtered.reduce((sum, item) => sum + item.valor_total, 0),
    },
    pagination: page.pagination,
  }
}

function importCounts(items: PoliFrotaPreviewItem[]): ImportacaoCounts {
  const terminal = ['IMPORTADO', 'JA_IMPORTADO', 'SUBSTITUICAO', 'SUBSTITUICAO_JA_REGISTRADA']
  return {
    total: items.length,
    prontos: items.filter(item => item.status_preview === 'PRONTO').length,
    pendentes: items.filter(item => !terminal.includes(item.status_preview) && (item.pendencias.obra || item.pendencias.destinatario)).length,
    pendentesObra: items.filter(item => !terminal.includes(item.status_preview) && item.pendencias.obra).length,
    pendentesDestinatario: items.filter(item => !terminal.includes(item.status_preview) && item.pendencias.destinatario).length,
    foraEscopo: items.filter(item => item.status_preview === 'FORA_ESCOPO').length,
    erros: items.filter(item => item.status_preview === 'ERRO').length,
    jaImportados: items.filter(item => item.status_preview === 'JA_IMPORTADO').length,
    substituicoes: items.filter(item => item.status_preview === 'SUBSTITUICAO').length,
    substituicoesJaRegistradas: items.filter(item => item.status_preview === 'SUBSTITUICAO_JA_REGISTRADA').length,
    importados: items.filter(item => item.status_preview === 'IMPORTADO').length,
  }
}

function refreshImport(imported: DemoFuelImport) {
  imported.counts = importCounts(imported.items)
  return imported
}

function parseFuelSample(content: string, name: string, state: DemoState): PoliFrotaPreviewItem[] {
  return content.split(/\r?\n/).slice(1).filter(Boolean).map((line, index) => {
    const [externalId, rawDate, productName, identification, workCode, recipientType, rawLiters, rawValue, rawKm, rawHours, pumpCode, attendant] = line.split(';')
    const product = state.fuel.products.find(item => normalized(item.nome).includes(normalized(productName).replace(' ', '')) || normalized(productName).includes(normalized(item.nome).replace(' demo', ''))) || state.fuel.products[0]!
    const fleet = state.fleets.find(item => normalized(item.codigo) === normalized(identification))
    const work = state.projects.find(item => normalized(item.codigo) === normalized(workCode))
    const existing = state.fuel.history.some(item => item.identificador_externo === externalId) ||
      state.fuel.substitutions?.some(item => item.identificador_externo === externalId) === true
    const type: DestinatarioTipo = recipientType === 'TERCEIRO' ? 'TERCEIRO' : recipientType === 'ESPECIAL' ? 'ESPECIAL' : 'FROTA'
    const missingWork = !work
    const missingRecipient = type === 'FROTA' && !fleet
    const dateTime = rawDate ? new Date(rawDate).toISOString() : null
    const item: PoliFrotaPreviewItem = {
      id: `demo-poli-item-${Date.now()}-${index}`,
      identificador_externo: externalId || `DEMO-L${index + 2}`,
      data_hora: dateTime,
      data_hora_original: rawDate || null,
      placa_original: null,
      frota_original: identification || null,
      identificacao_original: identification || '',
      litros: Number.isFinite(Number(rawLiters)) ? Number(rawLiters) : null,
      valor_total: Number.isFinite(Number(rawValue)) ? Number(rawValue) : null,
      km_hr: rawKm ? Number(rawKm) : null,
      km_hr_status: rawKm ? 'VALIDO' : 'AUSENTE',
      horimetro: rawHours ? Number(rawHours) : null,
      horimetro_status: rawHours ? 'VALIDO' : 'AUSENTE',
      bico_codigo_original: pumpCode || null,
      bico_descricao_original: pumpCode ? 'Bico sintético DEMO' : null,
      frentista_original: attendant || null,
      linha_original: index + 2,
      planilha_original: name,
      produto_detectado: product.codigo === 'DS10' ? 'DIESEL_S10' : product.codigo,
      produto_id: product.id,
      status_preview: existing ? 'JA_IMPORTADO' : missingWork ? 'PENDENTE_OBRA' : missingRecipient ? 'PENDENTE_DESTINATARIO' : 'PRONTO',
      obra_id: work?.id || null,
      tipo_destinatario: missingRecipient ? null : type,
      frota_id: fleet?.id || null,
      terceiro_id: type === 'TERCEIRO' ? state.fuel.thirdParties[0]?.id || null : null,
      destinacao_especial_id: type === 'ESPECIAL' ? state.fuel.specialDestinations[0]?.id || null : null,
      substituicao_abastecimento_id: null,
      substituicao_origem_sistema: null,
      substituicao_identificador_principal: null,
      pendencias: { obra: missingWork, destinatario: missingRecipient, motivos: [ ...(missingWork ? ['Obra não identificada'] : []), ...(missingRecipient ? ['Destinatário não identificado'] : []) ] },
    }
    if (!dateTime || item.litros === null || item.litros <= 0 || item.valor_total === null || item.valor_total < 0) {
      item.status_preview = 'ERRO'
      item.pendencias.motivos.push('Data, litros ou valor inválidos')
    }
    return item
  })
}

function consumeImported(state: DemoState, imported: DemoFuelImport, selectedIds?: unknown) {
  const requested = Array.isArray(selectedIds) ? selectedIds.map(String) : null
  const selected = imported.items.filter(item => !requested || requested.includes(item.id))
  if (requested && selected.length !== requested.length) notFound('Um ou mais lançamentos selecionados não pertencem à importação DEMO.')
  const failures: Array<{ identificador_externo: string; motivo: string }> = []
  let importedCount = 0
  let substitutionCount = 0
  for (const item of selected) {
    if (item.status_preview === 'SUBSTITUICAO' && item.substituicao_abastecimento_id) {
      const target = state.fuel.history.find(value => value.id === item.substituicao_abastecimento_id)
      if (!target) {
        failures.push({ identificador_externo: item.identificador_externo, motivo: 'Abastecimento de substituição não encontrado.' })
        continue
      }
      const existingAlias = state.fuel.substitutions?.find(alias => alias.identificador_externo === item.identificador_externo)
      if (existingAlias && existingAlias.abastecimento_id !== target.id) {
        failures.push({ identificador_externo: item.identificador_externo, motivo: 'O identificador DEMO já está associado a outro abastecimento.' })
        continue
      }
      state.fuel.substitutions ||= []
      if (!existingAlias) state.fuel.substitutions.push({
        abastecimento_id: target.id,
        identificador_externo: item.identificador_externo,
        identificador_principal: item.substituicao_identificador_principal || target.identificador_externo,
      })
      item.status_preview = 'SUBSTITUICAO_JA_REGISTRADA'
      substitutionCount += 1
      continue
    }
    if (item.status_preview === 'JA_IMPORTADO' || item.status_preview === 'IMPORTADO' || item.status_preview === 'FORA_ESCOPO') continue
    if (item.status_preview !== 'PRONTO' || !item.obra_id || !item.produto_id || !item.litros || item.valor_total === null) {
      failures.push({ identificador_externo: item.identificador_externo, motivo: 'Resolva as pendências e os dados inválidos antes da confirmação.' })
      continue
    }
    const fleet = item.tipo_destinatario === 'FROTA' ? state.fleets.find(value => value.id === item.frota_id) : null
    const product = findProduct(state.fuel, item.produto_id)
    if (!product) {
      failures.push({ identificador_externo: item.identificador_externo, motivo: 'Produto DEMO não encontrado.' })
      continue
    }
    state.fuel.history.push({
      id: `demo-abast-import-${Date.now()}-${importedCount}`,
      data_hora: item.data_hora!,
      produto_id: product.id,
      obra_id: item.obra_id,
      frota_id: fleet?.id || null,
      terceiro_id: item.terceiro_id,
      destinacao_especial_id: item.destinacao_especial_id,
      tipo_destinatario: item.tipo_destinatario!,
      destinatario: fleet?.codigo || (item.tipo_destinatario === 'TERCEIRO' ? state.fuel.thirdParties.find(third => third.id === item.terceiro_id)?.nome || 'Terceiro DEMO' : state.fuel.specialDestinations.find(destination => destination.id === item.destinacao_especial_id)?.nome || null),
      placa: fleet?.placa || null,
      produto_codigo: product.codigo,
      litros: item.litros,
      valor_total: item.valor_total,
      km_hr: item.km_hr,
      horimetro: item.horimetro,
      bico_codigo_original: item.bico_codigo_original,
      bico_descricao_original: item.bico_descricao_original,
      frentista_original: item.frentista_original,
      identificador_externo: item.identificador_externo,
      identificacao_original: item.frota_original || '',
      origem_sistema: 'POLIFROTA_DEMO',
      obra_nome: projectLabel(state, item.obra_id),
    })
    item.status_preview = 'IMPORTADO'
    importedCount += 1
  }
  refreshImport(imported)
  if (imported.items.every(item => ['IMPORTADO', 'JA_IMPORTADO', 'FORA_ESCOPO', 'SUBSTITUICAO_JA_REGISTRADA'].includes(item.status_preview))) imported.status = 'CONFIRMADA'
  return { importadas: importedCount, ja_importados: imported.counts.jaImportados, substituicoes: substitutionCount, pendentes: imported.counts.pendentes, falhas: failures, status: imported.status }
}

function validateDestination(state: DemoState, destination: Record<string, unknown>): EntradaDestino {
  const kind = text(destination.tipo_destino, 'tipo_destino', true)
  if (kind !== 'PONTO' && kind !== 'FROTA_DIRETA') return badRequest('tipo_destino inválido.')
  const liters = numeric(destination.litros, 'litros', 0.01)
  const pointId = text(destination.ponto_id, 'ponto_id')
  const fleetId = text(destination.frota_id, 'frota_id')
  const point = state.fuel.points.find(item => item.id === pointId)
  const fleet = state.fleets.find(item => item.id === fleetId)
  if (kind === 'PONTO' && !point) notFound('Ponto DEMO não encontrado.')
  if (kind === 'FROTA_DIRETA' && !fleet) notFound('Frota DEMO não encontrada.')
  return {
    id: `demo-destino-${Date.now()}`,
    tipo_destino: kind as 'PONTO' | 'FROTA_DIRETA',
    ponto_id: kind === 'PONTO' ? point!.id : null,
    ponto_codigo: point?.codigo,
    ponto_nome: point?.nome,
    frota_id: kind === 'FROTA_DIRETA' ? fleet!.id : null,
    frota_codigo: fleet?.codigo,
    litros: liters,
    observacoes: text(destination.observacoes, 'observacoes'),
    abastecimento: null,
  }
}

function createEntry(state: DemoState, payload: Record<string, unknown>, existing?: Entrada): Entrada {
  const data = date(payload.data_entrada, 'data_entrada')
  const invoice = text(payload.numero_nf, 'numero_nf', true)!
  const productId = text(payload.produto_id, 'produto_id', true)!
  const product = findProduct(state.fuel, productId)
  if (!product || !product.permite_entrada) return badRequest('Selecione um produto DEMO que aceite entradas.')
  const liters = numeric(payload.litros_nf, 'litros_nf', 0.01)
  const total = numeric(payload.valor_total_nf, 'valor_total_nf', 0)
  if (!Array.isArray(payload.destinos)) badRequest('Informe a distribuição da entrada.')
  const destinations = (payload.destinos as unknown[]).map(item => validateDestination(state, objectBody(item)))
  const distributed = destinations.reduce((sum, item) => sum + item.litros, 0)
  if (distributed > liters) badRequest('A distribuição não pode exceder o volume da nota fiscal.')
  if (state.fuel.entries.some(item => item.numero_nf === invoice && item.id !== existing?.id)) conflict('Já existe uma entrada DEMO com este número de nota.')
  const now = timestamp()
  return {
    id: existing?.id || `demo-entrada-${Date.now()}`,
    data_entrada: data || demoDate(),
    numero_nf: invoice,
    produto_id: productId,
    produto: { id: product!.id, codigo: product!.codigo, nome: product!.nome },
    litros_nf: liters,
    valor_total_nf: total,
    total_distribuido: distributed,
    observacoes: text(payload.observacoes, 'observacoes'),
    destinos: destinations,
    created_at: existing?.created_at || now,
    updated_at: now,
  }
}

function report(request: DemoRequest, state: DemoState) {
  const items = historyFor(request, state)
  const sum = (values: AbastecimentoHistoricoItem[]) => ({ quantidade: values.length, litros: values.reduce((total, item) => total + item.litros, 0), valor: values.reduce((total, item) => total + item.valor_total, 0) })
  const byProduct = new Map<string, AbastecimentoHistoricoItem[]>()
  const byWork = new Map<string, AbastecimentoHistoricoItem[]>()
  const byFleet = new Map<string, AbastecimentoHistoricoItem[]>()
  const byThird = new Map<string, AbastecimentoHistoricoItem[]>()
  const bySpecial = new Map<string, AbastecimentoHistoricoItem[]>()
  const byDay = new Map<string, AbastecimentoHistoricoItem[]>()
  const add = (map: Map<string, AbastecimentoHistoricoItem[]>, key: string, item: AbastecimentoHistoricoItem) => map.set(key, [...(map.get(key) || []), item])
  for (const item of items) {
    add(byProduct, item.produto_codigo, item)
    add(byWork, item.obra_id, item)
    if (item.frota_id) add(byFleet, item.frota_id, item)
    if (item.terceiro_id) add(byThird, item.terceiro_id, item)
    if (item.destinacao_especial_id) add(bySpecial, item.destinacao_especial_id, item)
    add(byDay, item.data_hora.slice(0, 10), item)
  }
  const sumMap = (map: Map<string, AbastecimentoHistoricoItem[]>) => [...map].map(([id, values]) => ({ id, ...sum(values), values }))
  return {
    summary: { ...sum(items), destinatarios: new Set(items.map(item => item.destinatario).filter(Boolean)).size },
    por_produto: sumMap(byProduct).map(row => ({ produto: row.id, quantidade: row.quantidade, litros: row.litros, valor: row.valor })),
    por_obra: sumMap(byWork).map(row => ({ obra_id: row.id, obra: projectLabel(state, row.id), quantidade: row.quantidade, litros: row.litros, valor: row.valor, percentual_litros: items.length ? row.litros / items.reduce((total, item) => total + item.litros, 0) * 100 : 0 })),
    por_frota: sumMap(byFleet).map(row => ({ frota_id: row.id, frota: fleetLabel(state, row.id), placa: state.fleets.find(item => item.id === row.id)?.placa || '', quantidade: row.quantidade, litros: row.litros, valor: row.valor })),
    por_terceiro: sumMap(byThird).map(row => ({ terceiro_id: row.id, terceiro: state.fuel.thirdParties.find(item => item.id === row.id)?.nome || 'Terceiro DEMO', quantidade: row.quantidade, litros: row.litros, valor: row.valor })),
    especiais: sumMap(bySpecial).map(row => ({ destinacao: state.fuel.specialDestinations.find(item => item.id === row.id)?.nome || 'Destino DEMO', quantidade: row.quantidade, litros: row.litros, valor: row.valor })),
    evolucao: sumMap(byDay).map(row => ({ data: row.id, quantidade: row.quantidade, litros: row.litros, valor: row.valor })).sort((a, b) => a.data.localeCompare(b.data)),
  }
}

function consumption(request: DemoRequest, state: DemoState) {
  const filtered = historyFor(request, state).filter(item => item.frota_id)
  const fleetIds = [...new Set(filtered.map(item => item.frota_id!))]
  const rows: ConsumoFrotaItem[] = fleetIds.map(fleetId => {
    const fleet = state.fleets.find(item => item.id === fleetId)!
    const records = filtered.filter(item => item.frota_id === fleetId).sort((a, b) => a.data_hora.localeCompare(b.data_hora))
    const products = [...new Set(records.map(item => item.produto_id))]
    const intervals = records.slice(1).map((current, index) => {
      const previous = records[index]!
      const reading = current.km_hr ?? current.horimetro
      const baseReading = previous.km_hr ?? previous.horimetro
      const readingType = current.km_hr !== null ? 'KM/L' as const : 'L/H' as const
      const distance = reading !== null && baseReading !== null ? reading - baseReading : null
      const liters = current.litros
      const valid = distance !== null && distance > 0
      const product = findProduct(state.fuel, current.produto_id)!
      return {
        numero_intervalo: index + 1,
        tipo_calculo: readingType,
        status: valid ? 'VALIDO' as const : distance === 0 ? 'LEITURA_IGUAL' as const : distance !== null && distance < 0 ? 'LEITURA_REGRESSIVA' as const : 'DADOS_INSUFICIENTES' as const,
        leitura_base: baseReading === null ? null : { id: previous.id, data_hora: previous.data_hora, valor: baseReading },
        leitura_final: { id: current.id, data_hora: current.data_hora, valor: reading ?? 0 },
        distancia_km: readingType === 'KM/L' ? distance : null,
        horas: readingType === 'L/H' ? distance : null,
        litros_intervalo: liters,
        media_intervalo: valid ? readingType === 'KM/L' ? distance! / liters : liters / distance! : null,
        produto: { id: product.id, codigo: product.codigo, nome: product.nome },
        abastecimentos: [previous, current].map(item => ({ id: item.id, data_hora: item.data_hora, litros: item.litros, km_hr: item.km_hr, horimetro: item.horimetro })),
      }
    })
    const validIntervals = intervals.filter(item => item.status === 'VALIDO')
    const kmTotal = validIntervals.filter(item => item.tipo_calculo === 'KM/L').reduce((sum, item) => sum + (item.distancia_km || 0), 0)
    const hoursTotal = validIntervals.filter(item => item.tipo_calculo === 'L/H').reduce((sum, item) => sum + (item.horas || 0), 0)
    const litersTotal = validIntervals.reduce((sum, item) => sum + item.litros_intervalo, 0)
    const kmLiters = validIntervals.filter(item => item.tipo_calculo === 'KM/L')
    const hourLiters = validIntervals.filter(item => item.tipo_calculo === 'L/H')
    const kmAverage = kmLiters.length ? kmLiters.reduce((sum, item) => sum + (item.distancia_km || 0), 0) / kmLiters.reduce((sum, item) => sum + item.litros_intervalo, 0) : null
    const lHourAverage = hourLiters.length ? hourLiters.reduce((sum, item) => sum + item.litros_intervalo, 0) / hourLiters.reduce((sum, item) => sum + (item.horas || 0), 0) : null
    const product = findProduct(state.fuel, products[0]!)!
    const validCount = validIntervals.length
    const allReadingsUnknown = intervals.every(item => item.status === 'DADOS_INSUFICIENTES')
    return {
      frota_id: fleet.id,
      frota: fleet.codigo,
      placa: fleet.placa,
      produto: { id: product.id, codigo: product.codigo, nome: product.nome },
      tipo_calculo: kmLiters.length && hourLiters.length ? 'AMBOS' as const : kmLiters.length ? 'KM/L' as const : hourLiters.length ? 'L/H' as const : null,
      situacao: validCount ? kmLiters.length && hourLiters.length ? 'AMBIGUA' as const : kmLiters.length ? 'CALCULAVEL_KM' as const : 'CALCULAVEL_HORIMETRO' as const : intervals.length ? allReadingsUnknown ? 'INSUFICIENTE' as const : 'PROBLEMATICA' as const : 'INSUFICIENTE' as const,
      km_total: kmTotal,
      horas_total: hoursTotal,
      litros_considerados: litersTotal,
      media_km_l: kmAverage,
      media_l_h: lHourAverage,
      media: kmAverage ?? lHourAverage,
      intervalos_validos: validCount,
      leituras_ignoradas: intervals.filter(item => item.status === 'DADOS_INSUFICIENTES' || item.status === 'LEITURA_IGUAL').length,
      regressoes: intervals.filter(item => item.status === 'LEITURA_REGRESSIVA').length,
      intervalos: intervals,
    }
  })
  const page = list(rows, query(request, 'page'), query(request, 'limit'))
  return {
    resumo: {
      frotas_analisadas: rows.length,
      frotas_calculaveis: rows.filter(item => item.situacao === 'CALCULAVEL_KM' || item.situacao === 'AMBIGUA').length,
      frotas_l_h_calculaveis: rows.filter(item => item.situacao === 'CALCULAVEL_HORIMETRO' || item.situacao === 'AMBIGUA').length,
      frotas_problematicas: rows.filter(item => item.situacao === 'PROBLEMATICA').length,
      frotas_insuficientes: rows.filter(item => item.situacao === 'INSUFICIENTE').length,
      litros_considerados: rows.reduce((sum, item) => sum + item.litros_considerados, 0),
    },
    frotas: page.items,
    pagination: page.pagination,
  }
}

function entriesReport(request: DemoRequest, state: DemoState) {
  const from = query(request, 'data_inicio')
  const to = query(request, 'data_fim')
  const productFilter = query(request, 'produto_id')
  const productCode = normalized(query(request, 'produto_codigo'))
  const invoice = normalized(query(request, 'numero_nf'))
  const pointId = query(request, 'ponto_id')
  const period = query(request, 'periodo') || 'dia'
  if (period !== 'dia' && period !== 'mes') badRequest('periodo deve ser dia ou mes.')
  const entries = state.fuel.entries.filter(entry =>
    (!from || entry.data_entrada >= from) &&
    (!to || entry.data_entrada <= to) &&
    (!productFilter || entry.produto_id === productFilter) &&
    (!productCode || normalized(entry.produto.codigo) === productCode) &&
    (!invoice || normalized(entry.numero_nf).includes(invoice)) &&
    (!pointId || entry.destinos.some(destination => destination.ponto_id === pointId)),
  )
  const byProduct = new Map<string, Entrada[]>()
  const byPoint = new Map<string, { entryIds: Set<string>; liters: number; distributed: number }>()
  const byFleet = new Map<string, number>()
  const byPeriod = new Map<string, { entries: number; liters: number; value: number }>()
  for (const entry of entries) {
    byProduct.set(entry.produto_id, [...(byProduct.get(entry.produto_id) || []), entry])
    const periodKey = period === 'mes' ? entry.data_entrada.slice(0, 7) : entry.data_entrada
    const periodGroup = byPeriod.get(periodKey) || { entries: 0, liters: 0, value: 0 }
    periodGroup.entries += 1
    periodGroup.liters += entry.litros_nf
    periodGroup.value += entry.valor_total_nf
    byPeriod.set(periodKey, periodGroup)
    for (const destination of entry.destinos) {
      if (destination.tipo_destino === 'PONTO' && destination.ponto_id) {
        const group = byPoint.get(destination.ponto_id) || { entryIds: new Set<string>(), liters: 0, distributed: 0 }
        group.entryIds.add(entry.id)
        group.liters += destination.litros
        if (destination.abastecimento) {
          group.distributed += state.fuel.history.find(item => item.id === destination.abastecimento?.id)?.litros || 0
        }
        byPoint.set(destination.ponto_id, group)
      }
      if (destination.tipo_destino === 'FROTA_DIRETA' && destination.frota_id) byFleet.set(destination.frota_id, (byFleet.get(destination.frota_id) || 0) + destination.litros)
    }
  }
  const page = list(entries, query(request, 'page'), query(request, 'limit'))
  const totalLiters = entries.reduce((sum, item) => sum + item.litros_nf, 0)
  const totalValue = entries.reduce((sum, item) => sum + item.valor_total_nf, 0)
  return {
    summary: { entradas: entries.length, litros_nf: totalLiters, valor_nf: totalValue },
    por_produto: [...byProduct].map(([productId, rows]) => {
      const product = findProduct(state.fuel, productId)!
      const liters = rows.reduce((sum, item) => sum + item.litros_nf, 0)
      const value = rows.reduce((sum, item) => sum + item.valor_total_nf, 0)
      return { produto_id: productId, produto: product.codigo, nome: product.nome, quantidade: rows.length, litros_nf: liters, valor_nf: value, percentual_litros: totalLiters ? liters / totalLiters * 100 : 0, percentual_valor: totalValue ? value / totalValue * 100 : 0 }
    }),
    por_ponto: [...byPoint].map(([id, value]) => {
      const point = state.fuel.points.find(item => item.id === id)!
      return { ponto_id: id, codigo: point.codigo, nome: point.nome, entradas: value.entryIds.size, litros: value.liters, litros_distribuidos: value.distributed }
    }),
    por_frota_direta: [...byFleet].map(([id, liters]) => ({ frota_id: id, codigo: fleetLabel(state, id), litros: liters })),
    total_frota_direta: [...byFleet.values()].reduce((sum, liters) => sum + liters, 0),
    evolucao: [...byPeriod].sort(([a], [b]) => a.localeCompare(b)).map(([periodo, value]) => ({ periodo, entradas: value.entries, litros_nf: value.liters, valor_nf: value.value })),
    items: page.items.map(entry => ({ id: entry.id, data_entrada: entry.data_entrada, numero_nf: entry.numero_nf, produto_id: entry.produto_id, produto_codigo: entry.produto.codigo, produto_nome: entry.produto.nome, litros_nf: entry.litros_nf, valor_total_nf: entry.valor_total_nf, total_distribuido: entry.total_distribuido, destinos: entry.destinos })),
    pagination: page.pagination,
  }
}

function reportExport(request: DemoRequest, state: DemoState): DemoResult | null {
  const match = request.path.match(/^\/abastecimento\/relatorios(\/entradas|\/consumo-frota)?\/exportar\/(excel|pdf)$/)
  if (!match || request.method !== 'GET') return null
  const kind = match[1] || ''
  const format = match[2]
  const data = kind === '/entradas' ? entriesReport(request, state) : kind === '/consumo-frota' ? consumption(request, state) : report(request, state)
  const rows = kind === '/entradas'
    ? [['Data', 'Nota', 'Produto', 'Litros', 'Valor'], ...(data as ReturnType<typeof entriesReport>).items.map(item => [item.data_entrada, item.numero_nf, item.produto_nome, item.litros_nf, item.valor_total_nf])]
    : kind === '/consumo-frota'
      ? [['Frota', 'Situação', 'Litros', 'KM/L', 'L/H'], ...(data as ReturnType<typeof consumption>).frotas.map(item => [item.frota, item.situacao, item.litros_considerados, item.media_km_l, item.media_l_h])]
      : [['Data', 'Identificador', 'Frota / destinatário', 'Obra', 'Produto', 'Litros', 'Valor'], ...historyFor(request, state).map(item => [item.data_hora, item.identificador_externo, item.destinatario, item.obra_nome, item.produto_codigo, item.litros, item.valor_total])]
  const stem = kind === '/entradas' ? 'entradas' : kind === '/consumo-frota' ? 'consumo-frota' : 'abastecimentos'
  if (format === 'pdf') return pdfExport(`${stem}-demo.pdf`, [`Relatorio ${stem} - DEMO sintetica`, ...rows.map(row => row.join(' | '))])
  return csvExport(`${stem}-demo.csv`, rows)
}

function fuelImport(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/abastecimento/importacoes/polifrota/analisar' && request.method === 'POST') {
    const body = objectBody(request.body)
    const name = text(body.arquivoNome, 'arquivo', true)!
    const content = text(body.arquivoConteudo, 'conteúdo do arquivo', true)!
    if (!isDemoSample('polifrota', name, content)) badRequest('A DEMO aceita somente a amostra sintética de abastecimentos. O conteúdo de arquivos externos não foi armazenado.')
    const items = parseFuelSample(content, name, state)
    const imported: DemoFuelImport = {
      id: `demo-poli-${Date.now()}`,
      arquivo_nome: name,
      arquivo_sha256: `demo-sample-${content.length}`,
      status: 'EM_ANDAMENTO',
      created_at: timestamp(),
      counts: importCounts(items),
      items,
    }
    state.fuel.imports.push(imported)
    return { data: imported, status: 201 }
  }
  if (request.path === '/abastecimento/importacoes/polifrota/em-andamento' && request.method === 'GET') return { data: state.fuel.imports.filter(item => item.status === 'EM_ANDAMENTO').map(({ id, arquivo_nome, arquivo_sha256, status, created_at, counts }) => ({ id, arquivo_nome, arquivo_sha256, status, created_at, counts })) }
  const cancel = request.path.match(/^\/abastecimento\/importacoes\/([^/]+)\/cancelar$/)
  if (cancel && request.method === 'PATCH') {
    const imported = state.fuel.imports.find(item => item.id === cancel[1])
    if (!imported) return notFound('Importação PoliFrota DEMO não encontrada.')
    if (imported.status !== 'EM_ANDAMENTO') conflict('Somente uma prévia em andamento pode ser cancelada.')
    imported.status = 'CANCELADA'
    return { data: { id: imported.id, arquivo_nome: imported.arquivo_nome, status: imported.status, finalizada_at: timestamp() } }
  }
  const itemMatch = request.path.match(/^\/abastecimento\/importacoes\/([^/]+)\/itens\/([^/]+)(?:\/(substituicao))?$/)
  if (itemMatch) {
    const imported = state.fuel.imports.find(item => item.id === itemMatch[1] && item.status === 'EM_ANDAMENTO')
    if (!imported) return notFound('Prévia PoliFrota inexistente ou encerrada.')
    const item = imported.items.find(value => value.id === itemMatch[2])
    if (!item) return notFound('Linha de abastecimento DEMO não encontrada.')
    if (itemMatch[3] === 'substituicao') {
      if (request.method === 'DELETE') {
        item.substituicao_abastecimento_id = null
        item.status_preview = item.pendencias.obra ? 'PENDENTE_OBRA' : item.pendencias.destinatario ? 'PENDENTE_DESTINATARIO' : 'PRONTO'
        refreshImport(imported)
        return { data: item }
      }
      if (request.method === 'POST') {
        const targetId = text(objectBody(request.body).abastecimento_id, 'abastecimento_id', true)!
        const target = state.fuel.history.find(value => value.id === targetId)
        if (!target) return notFound('Abastecimento candidato DEMO não encontrado.')
        item.substituicao_abastecimento_id = target.id
        item.substituicao_origem_sistema = target.origem_sistema
        item.substituicao_identificador_principal = target.identificador_externo
        item.status_preview = 'SUBSTITUICAO'
        refreshImport(imported)
        return { data: item }
      }
    }
    if (request.method === 'PATCH') {
      const body = objectBody(request.body)
      const workId = text(body.obra_id, 'obra_id')
      const type = text(body.tipo_destinatario, 'tipo_destinatario')
      const fleetId = text(body.frota_id, 'frota_id')
      const thirdId = text(body.terceiro_id, 'terceiro_id')
      const specialId = text(body.destinacao_especial_id, 'destinacao_especial_id')
      const productId = text(body.produto_id, 'produto_id')
      if (workId && !state.projects.some(value => value.id === workId)) return notFound('Obra DEMO não encontrada.')
      if (fleetId && !state.fleets.some(value => value.id === fleetId)) return notFound('Frota DEMO não encontrada.')
      if (thirdId && !state.fuel.thirdParties.some(value => value.id === thirdId)) return notFound('Terceiro DEMO não encontrado.')
      if (specialId && !state.fuel.specialDestinations.some(value => value.id === specialId)) return notFound('Destino especial DEMO não encontrado.')
      if (productId && !findProduct(state.fuel, productId)) return notFound('Produto DEMO não encontrado.')
      if (type && !['FROTA', 'TERCEIRO', 'EXTERNA', 'ESPECIAL'].includes(type)) badRequest('Tipo de destinatário inválido.')
      item.obra_id = workId || item.obra_id
      item.tipo_destinatario = type as DestinatarioTipo || item.tipo_destinatario
      item.frota_id = fleetId
      item.terceiro_id = thirdId
      item.destinacao_especial_id = specialId
      item.produto_id = productId || item.produto_id
      item.pendencias.obra = !item.obra_id
      item.pendencias.destinatario = !item.tipo_destinatario || (item.tipo_destinatario === 'FROTA' && !item.frota_id) || (item.tipo_destinatario === 'TERCEIRO' && !item.terceiro_id) || (item.tipo_destinatario === 'ESPECIAL' && !item.destinacao_especial_id)
      item.pendencias.motivos = [...(item.pendencias.obra ? ['Obra não identificada'] : []), ...(item.pendencias.destinatario ? ['Destinatário não identificado'] : [])]
      item.status_preview = item.pendencias.obra ? 'PENDENTE_OBRA' : item.pendencias.destinatario ? 'PENDENTE_DESTINATARIO' : 'PRONTO'
      refreshImport(imported)
      return { data: item }
    }
  }
  const batch = request.path.match(/^\/abastecimento\/importacoes\/([^/]+)\/resolver-lote$/)
  if (batch && request.method === 'POST') {
    const imported = state.fuel.imports.find(item => item.id === batch[1] && item.status === 'EM_ANDAMENTO')
    if (!imported) return notFound('Prévia PoliFrota inexistente ou encerrada.')
    const body = objectBody(request.body)
    const itemIds = body.item_ids
    if (!Array.isArray(itemIds) || !itemIds.length) return badRequest('Selecione ao menos uma linha para resolver em lote.')
    const ids = new Set(itemIds.map(String))
    const items = imported.items.filter(item => ids.has(item.id))
    if (items.length !== ids.size) return notFound('Uma ou mais linhas não pertencem à prévia DEMO.')
    for (const item of items) {
      const itemBody: Record<string, unknown> = {
        obra_id: body.obra_id,
        tipo_destinatario: body.tipo_destinatario,
        frota_id: body.frota_id,
        terceiro_id: body.terceiro_id,
        destinacao_especial_id: body.destinacao_especial_id,
      }
      const handled = fuelImport({ ...request, method: 'PATCH', path: `/abastecimento/importacoes/${imported.id}/itens/${item.id}`, body: itemBody }, state)
      if (!handled) badRequest('Não foi possível aplicar a resolução local.')
    }
    return { data: items }
  }
  const confirm = request.path.match(/^\/abastecimento\/importacoes\/([^/]+)\/confirmar$/)
  if (confirm && request.method === 'POST') {
    const imported = state.fuel.imports.find(item => item.id === confirm[1] && item.status === 'EM_ANDAMENTO')
    if (!imported) return notFound('Prévia PoliFrota inexistente ou encerrada.')
    const body = objectBody(request.body)
    return { data: consumeImported(state, imported, body.item_ids) }
  }
  if (request.path === '/abastecimento/importacoes/polifrota/substituicoes/alvos' && request.method === 'GET') {
    const search = normalized(query(request, 'busca'))
    const items = state.fuel.history.filter(item => !search || normalized(`${item.identificador_externo} ${item.identificacao_original} ${item.destinatario}`).includes(search))
    return { data: items.map(item => ({ id: item.id, identificador_externo: item.identificador_externo, origem_sistema: item.origem_sistema, data_hora: item.data_hora, frota: fleetLabel(state, item.frota_id) || null, placa: item.placa, produto: item.produto_codigo, litros: item.litros, valor_total: item.valor_total, km_hr: item.km_hr, horimetro: item.horimetro, bico: item.bico_codigo_original, obra: item.obra_nome, destinatario: item.destinatario || '' })) }
  }
  const importedId = request.path.match(/^\/abastecimento\/importacoes\/([^/]+)$/)
  if (importedId && request.method === 'GET') {
    const imported = state.fuel.imports.find(item => item.id === importedId[1])
    if (!imported) return notFound('Importação PoliFrota DEMO não encontrada.')
    return { data: refreshImport(imported) }
  }
  if (request.path.startsWith('/abastecimento/importacoes/')) return notFound('Rota de importação de abastecimentos DEMO não encontrada.')
  return null
}

function handleProducts(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/abastecimento/produtos' && request.method === 'GET') return { data: state.fuel.products }
  return null
}

function handlePoints(request: DemoRequest, state: DemoState): DemoResult | null {
  const root = '/abastecimento/pontos'
  if (!request.path.startsWith(root)) return null
  const suffix = request.path.slice(root.length)
  if (!suffix && request.method === 'GET') return { data: state.fuel.points.filter(item => !query(request, 'status') || item.status === query(request, 'status')) }
  const id = suffix.slice(1).split('/')[0]
  const point = state.fuel.points.find(item => item.id === id)
  if (suffix && !point) return notFound('Ponto operacional DEMO não encontrado.')
  if (!suffix && request.method === 'POST') {
    const body = objectBody(request.body)
    const code = text(body.codigo, 'codigo', true)!
    if (state.fuel.points.some(item => normalized(item.codigo) === normalized(code))) conflict('Já existe ponto DEMO com este código.')
    const item = { id: `demo-ponto-${Date.now()}`, codigo: code, nome: text(body.nome, 'nome', true)!, tipo: String(body.tipo || 'OUTRO') as DemoFuelState['points'][number]['tipo'], frota_id: text(body.frota_id, 'frota_id'), status: validStatus(body.status ?? 'ATIVO'), observacoes: text(body.observacoes, 'observacoes'), compatibilidades: [] as AbastecimentoProduto[] }
    state.fuel.points.push(item)
    return { data: item, status: 201 }
  }
  const pointRoute = suffix.match(/^\/([^/]+)(\/.*)?$/)
  const route = pointRoute?.[2] || ''
  if (route === '/produtos' && request.method === 'GET') return { data: point!.compatibilidades || [] }
  if (route === '/produtos' && request.method === 'PUT') {
    const body = objectBody(request.body)
    const productIds = body.produto_ids
    if (!Array.isArray(productIds)) return badRequest('produto_ids deve ser uma lista.')
    const products = productIds.map(productId => findProduct(state.fuel, String(productId)))
    if (products.some(product => !product)) return notFound('Produto DEMO não encontrado.')
    point!.compatibilidades = products as AbastecimentoProduto[]
    return { data: point!.compatibilidades }
  }
  const pumpsRoute = route.match(/^\/bicos(?:\/([^/]+)(\/status)?)?$/)
  if (pumpsRoute) {
    if (!pumpsRoute[1] && request.method === 'GET') return { data: state.fuel.pumps.filter(item => item.ponto_id === point!.id && (!query(request, 'status') || item.status === query(request, 'status')) && (!query(request, 'busca') || normalized(`${item.codigo} ${item.descricao}`).includes(normalized(query(request, 'busca'))))) }
    if (!pumpsRoute[1] && request.method === 'POST') {
      const body = objectBody(request.body)
      const productId = text(body.produto_id, 'produto_id', true)!
      if (!findProduct(state.fuel, productId)) return notFound('Produto DEMO não encontrado.')
      const pump = { id: `demo-bico-${Date.now()}`, ponto_id: point!.id, codigo: text(body.codigo, 'codigo', true)!, descricao: text(body.descricao, 'descricao'), produto_id: productId, status: validStatus(body.status ?? 'ATIVO') }
      state.fuel.pumps.push(pump)
      return { data: pump, status: 201 }
    }
    const pump = state.fuel.pumps.find(item => item.ponto_id === point!.id && item.id === pumpsRoute[1])
    if (!pump) return notFound('Bico DEMO não encontrado.')
    if (pumpsRoute[2] === '/status' && request.method === 'PATCH') { pump.status = validStatus(objectBody(request.body).status); return { data: pump } }
    if (request.method === 'PUT') { const body = objectBody(request.body); pump.codigo = text(body.codigo, 'codigo', true)!; pump.descricao = text(body.descricao, 'descricao'); pump.produto_id = text(body.produto_id, 'produto_id', true)!; pump.status = validStatus(body.status ?? pump.status); if (!findProduct(state.fuel, pump.produto_id)) return notFound('Produto DEMO não encontrado.'); return { data: pump } }
  }
  if (route === '/status' && request.method === 'PATCH') { point!.status = validStatus(objectBody(request.body).status); return { data: point } }
  if (!route && request.method === 'PUT') { const body = objectBody(request.body); point!.nome = text(body.nome, 'nome', true)!; point!.tipo = String(body.tipo || point!.tipo) as DemoFuelState['points'][number]['tipo']; point!.frota_id = text(body.frota_id, 'frota_id'); point!.observacoes = text(body.observacoes, 'observacoes'); point!.status = validStatus(body.status ?? point!.status); return { data: point } }
  if (!route && request.method === 'DELETE') { if (state.fuel.entries.some(entry => entry.destinos.some(destination => destination.ponto_id === point!.id))) conflict('Ponto DEMO utilizado por uma entrada.'); state.fuel.points = state.fuel.points.filter(item => item.id !== point!.id); return { data: null, status: 204 } }
  return null
}

function handleThirdParties(request: DemoRequest, state: DemoState): DemoResult | null {
  const root = '/abastecimento/terceiros'
  if (!request.path.startsWith(root)) return null
  const suffix = request.path.slice(root.length)
  if (!suffix && request.method === 'GET') {
    return {
      data: state.fuel.thirdParties.filter(item =>
        (!query(request, 'status') || item.status === query(request, 'status')) &&
        (!query(request, 'nome') || normalized(item.nome).includes(normalized(query(request, 'nome')))) &&
        (!query(request, 'codigo') || normalized(item.codigo).includes(normalized(query(request, 'codigo')))),
      ),
    }
  }
  if (!suffix && request.method === 'POST') {
    const body = objectBody(request.body); const name = text(body.nome, 'nome', true)!
    if (state.fuel.thirdParties.some(item => normalized(item.nome) === normalized(name))) conflict('Já existe terceiro DEMO com este nome.')
    const item = { id: `demo-terceiro-${Date.now()}`, codigo: text(body.codigo, 'codigo'), nome: name, documento: null, status: validStatus(body.status ?? 'ATIVO'), observacoes: text(body.observacoes, 'observacoes') }
    state.fuel.thirdParties.push(item); return { data: item, status: 201 }
  }
  const identifiersRoute = suffix.match(/^\/([^/]+)\/identificacoes(?:\/([^/]+))?$/)
  if (identifiersRoute) {
    const third = state.fuel.thirdParties.find(item => item.id === identifiersRoute[1])
    if (!third) return notFound('Terceiro DEMO não encontrado.')
    if (!identifiersRoute[2] && request.method === 'GET') return { data: state.fuel.thirdPartyIdentifiers.filter(item => item.terceiro_id === third.id) }
    if (!identifiersRoute[2] && request.method === 'POST') {
      const body = objectBody(request.body); const raw = text(body.identificacao, 'identificacao', true)!
      const item = { id: `demo-identificacao-${Date.now()}`, terceiro_id: third.id, identificacao: raw, identificacao_normalizada: raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(), tipo: String(body.tipo || 'GERAL') as DemoFuelState['thirdPartyIdentifiers'][number]['tipo'], status: validStatus(body.status ?? 'ATIVO'), observacoes: text(body.observacoes, 'observacoes') }
      state.fuel.thirdPartyIdentifiers.push(item); return { data: item, status: 201 }
    }
    const item = state.fuel.thirdPartyIdentifiers.find(value => value.id === identifiersRoute[2] && value.terceiro_id === third.id)
    if (!item) return notFound('Identificação de terceiro DEMO não encontrada.')
    if (request.method === 'PUT') { const body = objectBody(request.body); item.identificacao = text(body.identificacao, 'identificacao', true)!; item.identificacao_normalizada = item.identificacao.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(); item.tipo = String(body.tipo || item.tipo) as typeof item.tipo; item.status = validStatus(body.status ?? item.status); item.observacoes = text(body.observacoes, 'observacoes'); return { data: item } }
    if (request.method === 'DELETE') { state.fuel.thirdPartyIdentifiers = state.fuel.thirdPartyIdentifiers.filter(value => value.id !== item.id); return { data: null, status: 204 } }
  }
  const id = suffix.split('/')[1]
  const third = state.fuel.thirdParties.find(item => item.id === id)
  if (suffix && !third) return notFound('Terceiro DEMO não encontrado.')
  if (!suffix && request.method === 'GET') return { data: state.fuel.thirdParties }
  if (!suffix && request.method === 'PUT') { return badRequest('Informe o identificador do terceiro DEMO.') }
  if (id && !suffix.slice(1).includes('/')) {
    if (request.method === 'GET') return { data: third }
    if (request.method === 'PUT') { const body = objectBody(request.body); third!.codigo = text(body.codigo, 'codigo'); third!.nome = text(body.nome, 'nome', true)!; third!.status = validStatus(body.status ?? third!.status); third!.observacoes = text(body.observacoes, 'observacoes'); return { data: third } }
    if (request.method === 'DELETE') { if (state.fuel.history.some(item => item.terceiro_id === id)) conflict('Terceiro DEMO utilizado no histórico.'); state.fuel.thirdParties = state.fuel.thirdParties.filter(item => item.id !== id); return { data: null, status: 204 } }
  }
  return null
}

function handleThirdPartyFleets(request: DemoRequest, state: DemoState): DemoResult | null {
  const root = '/abastecimento/frotas-terceiras'
  if (!request.path.startsWith(root)) return null
  const suffix = request.path.slice(root.length)
  if (!suffix && request.method === 'GET') {
    return {
      data: state.fuel.thirdPartyFleets.filter(item =>
        (!query(request, 'status') || item.status === query(request, 'status')) &&
        (!query(request, 'terceiro_id') || item.terceiro_id === query(request, 'terceiro_id')) &&
        (!query(request, 'tipo') || item.tipo === query(request, 'tipo')) &&
        (!query(request, 'busca') || normalized(`${item.identificacao} ${item.terceiro_nome}`).includes(normalized(query(request, 'busca')))),
      ),
    }
  }
  if (!suffix && request.method === 'POST') {
    const body = objectBody(request.body); const id = `demo-frota-ext-${Date.now()}`; const identification = text(body.identificacao, 'identificacao', true)!
    const thirdId = text(body.terceiro_id, 'terceiro_id')
    const third = state.fuel.thirdParties.find(item => item.id === thirdId)
    if (thirdId && !third) return notFound('Terceiro DEMO não encontrado.')
    if (state.fuel.thirdPartyFleets.some(item => item.identificacao_normalizada === identification.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())) conflict('Identificação externa já cadastrada na DEMO.')
    const fleet = { id, identificacao: identification, identificacao_normalizada: identification.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(), tipo: String(body.tipo || 'OUTRO') as DemoFuelState['thirdPartyFleets'][number]['tipo'], terceiro_id: third?.id || null, terceiro_nome: third?.nome || null, status: validStatus(body.status ?? 'ATIVO'), observacoes: text(body.observacoes, 'observacoes'), created_at: timestamp(), updated_at: timestamp() }
    state.fuel.thirdPartyFleets.push(fleet); return { data: fleet, status: 201 }
  }
  const match = suffix.match(/^\/([^/]+)(\/status)?$/)
  if (!match) return null
  const fleet = state.fuel.thirdPartyFleets.find(item => item.id === match[1])
  if (!fleet) return notFound('Frota terceira DEMO não encontrada.')
  if (request.method === 'GET') return { data: fleet }
  if (match[2] && request.method === 'PATCH') { fleet.status = validStatus(objectBody(request.body).status); fleet.updated_at = timestamp(); return { data: fleet } }
  if (!match[2] && request.method === 'PUT') {
    const body = objectBody(request.body); const thirdId = text(body.terceiro_id, 'terceiro_id'); const third = state.fuel.thirdParties.find(item => item.id === thirdId)
    if (thirdId && !third) return notFound('Terceiro DEMO não encontrado.')
    fleet.identificacao = text(body.identificacao, 'identificacao', true)!; fleet.identificacao_normalizada = fleet.identificacao.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(); fleet.tipo = String(body.tipo || fleet.tipo) as typeof fleet.tipo; fleet.terceiro_id = third?.id || null; fleet.terceiro_nome = third?.nome || null; fleet.status = validStatus(body.status ?? fleet.status); fleet.observacoes = text(body.observacoes, 'observacoes'); fleet.updated_at = timestamp(); return { data: fleet }
  }
  return null
}

function handleSpecialDestinations(request: DemoRequest, state: DemoState): DemoResult | null {
  const root = '/abastecimento/destinacoes-especiais'
  if (!request.path.startsWith(root)) return null
  const suffix = request.path.slice(root.length)
  if (!suffix && request.method === 'GET') return { data: state.fuel.specialDestinations }
  if (!suffix && request.method === 'POST') {
    const body = objectBody(request.body); const code = text(body.codigo, 'codigo', true)!
    if (state.fuel.specialDestinations.some(item => normalized(item.codigo) === normalized(code))) conflict('Já existe destino especial DEMO com este código.')
    const item = { id: `demo-destinacao-${Date.now()}`, codigo: code, nome: text(body.nome, 'nome', true)!, descricao: text(body.descricao, 'descricao'), status: validStatus(body.status ?? 'ATIVO'), observacoes: text(body.observacoes, 'observacoes') }
    state.fuel.specialDestinations.push(item); return { data: item, status: 201 }
  }
  const match = suffix.match(/^\/([^/]+)$/)
  if (!match) return null
  const item = state.fuel.specialDestinations.find(value => value.id === match[1])
  if (!item) return notFound('Destino especial DEMO não encontrado.')
  if (request.method === 'PUT') { const body = objectBody(request.body); item.codigo = text(body.codigo, 'codigo', true)!; item.nome = text(body.nome, 'nome', true)!; item.descricao = text(body.descricao, 'descricao'); item.status = validStatus(body.status ?? item.status); item.observacoes = text(body.observacoes, 'observacoes'); return { data: item } }
  if (request.method === 'DELETE') { if (state.fuel.history.some(value => value.destinacao_especial_id === item.id)) conflict('Destino especial DEMO utilizado no histórico.'); state.fuel.specialDestinations = state.fuel.specialDestinations.filter(value => value.id !== item.id); return { data: null, status: 204 } }
  return null
}

function handleEntries(request: DemoRequest, state: DemoState): DemoResult | null {
  const root = '/abastecimento/entradas'
  if (!request.path.startsWith(root)) return null
  const suffix = request.path.slice(root.length)
  if (!suffix && request.method === 'GET') {
    const from = query(request, 'data_inicio'), to = query(request, 'data_fim'), product = query(request, 'produto_id'), invoice = normalized(query(request, 'numero_nf')), pointId = query(request, 'ponto_id')
    const filtered = state.fuel.entries.filter(item => (!from || item.data_entrada >= from) && (!to || item.data_entrada <= to) && (!product || item.produto_id === product) && (!invoice || normalized(item.numero_nf).includes(invoice)) && (!pointId || item.destinos.some(destination => destination.ponto_id === pointId))).sort((a, b) => b.data_entrada.localeCompare(a.data_entrada))
    return { data: { ...list(filtered, query(request, 'page'), '25'), items: list(filtered, query(request, 'page'), '25').items } }
  }
  const destinationRoute = suffix.match(/^\/destinos\/([^/]+)\/(abastecimento|abastecimentos-candidatos|vincular-abastecimento)$/)
  if (destinationRoute) {
    const entry = state.fuel.entries.find(value => value.destinos.some(destination => destination.id === destinationRoute[1]))
    const destination = entry?.destinos.find(value => value.id === destinationRoute[1])
    if (!entry || !destination) return notFound('Destino de entrada DEMO não encontrado.')
    if (destinationRoute[2] === 'abastecimentos-candidatos' && request.method === 'GET') {
      return { data: state.fuel.history.filter(item => item.frota_id === destination.frota_id && item.produto_id === entry.produto_id && !destination.abastecimento).map(item => ({ id: item.id, identificador_externo: item.identificador_externo, origem_sistema: item.origem_sistema, data_hora: item.data_hora, frota: fleetLabel(state, item.frota_id), placa: item.placa, produto: item.produto_codigo, litros: item.litros, valor_total: item.valor_total, km_hr: item.km_hr, horimetro: item.horimetro, bico: item.bico_codigo_original, obra: item.obra_nome, destinatario: item.destinatario || '' })) }
    }
    if (destinationRoute[2] === 'vincular-abastecimento' && request.method === 'POST') {
      const targetId = text(objectBody(request.body).abastecimento_id, 'abastecimento_id', true)!
      const target = state.fuel.history.find(item => item.id === targetId)
      if (!target || target.produto_id !== entry.produto_id) return notFound('Abastecimento compatível DEMO não encontrado.')
      destination.abastecimento = { id: target.id, identificador_externo: target.identificador_externo }
      return { data: destination }
    }
    if (destinationRoute[2] === 'abastecimento' && request.method === 'POST') {
      if (destination.tipo_destino !== 'FROTA_DIRETA' || !destination.frota_id) badRequest('Esse destino não permite abastecimento direto.')
      if (destination.abastecimento) conflict('O destino já possui abastecimento vinculado.')
      const body = objectBody(request.body)
      const liters = numeric(body.litros, 'litros', 0.01)
      if (liters > destination.litros) badRequest('O volume informado excede a distribuição planejada.')
      const product = findProduct(state.fuel, entry.produto_id)!
      const fleet = state.fleets.find(item => item.id === destination.frota_id)!
      const history: AbastecimentoHistoricoItem = {
        id: `demo-abast-direto-${Date.now()}`, data_hora: String(body.data_hora || timestamp()), produto_id: product.id, obra_id: String(body.obra_id || state.projects[0]!.id),
        frota_id: fleet.id, terceiro_id: null, destinacao_especial_id: null, tipo_destinatario: 'FROTA', destinatario: fleet.codigo, placa: fleet.placa,
        produto_codigo: product.codigo, litros: liters, valor_total: numeric(body.valor_total ?? liters * 5.75, 'valor_total'), km_hr: body.km_hr === null ? null : numeric(body.km_hr, 'km_hr'),
        horimetro: body.horimetro === null ? null : numeric(body.horimetro, 'horimetro'), bico_codigo_original: null, bico_descricao_original: null, frentista_original: 'Operador DEMO',
        identificador_externo: `ENTRADA-DEMO-${entry.numero_nf}`, identificacao_original: fleet.codigo, origem_sistema: 'ENTRADA_DEMO', obra_nome: projectLabel(state, String(body.obra_id || state.projects[0]!.id)),
      }
      state.fuel.history.push(history)
      destination.abastecimento = { id: history.id, identificador_externo: history.identificador_externo }
      return { data: history, status: 201 }
    }
  }
  const id = suffix.split('/')[1]
  if (!suffix && request.method === 'POST') {
    const created = createEntry(state, objectBody(request.body))
    state.fuel.entries.push(created)
    return { data: created, status: 201 }
  }
  const entry = state.fuel.entries.find(item => item.id === id)
  if (id && !entry) return notFound('Entrada DEMO não encontrada.')
  if (request.method === 'GET' && id) return { data: entry }
  if (request.method === 'PUT' && id) {
    const updated = createEntry(state, objectBody(request.body), entry)
    const index = state.fuel.entries.findIndex(item => item.id === id)
    state.fuel.entries[index] = updated
    return { data: updated }
  }
  if (request.method === 'DELETE' && id) {
    if (entry!.destinos.some(destination => destination.abastecimento)) conflict('Não é possível excluir uma entrada DEMO com abastecimento vinculado.')
    state.fuel.entries = state.fuel.entries.filter(item => item.id !== id)
    return { data: null, status: 204 }
  }
  return null
}

function handleHistory(request: DemoRequest, state: DemoState): DemoResult | null {
  const root = '/abastecimento/historico'
  const manualEndpoint = request.path === '/abastecimento/abastecimentos/manual'
  if (manualEndpoint && request.method !== 'POST') return notFound('Operação manual de abastecimento DEMO não encontrada.')
  if (!request.path.startsWith(root) && !manualEndpoint) return null
  const suffix = manualEndpoint ? '' : request.path.slice(root.length)
  if (!suffix && request.method === 'GET') return { data: historyResponse(request, state) }
  if (suffix === '/bicos' && request.method === 'GET') return { data: [...new Set(state.fuel.history.map(item => item.bico_codigo_original).filter((value): value is string => Boolean(value)))].sort() }
  if (!suffix && request.method === 'POST') {
    const body = objectBody(request.body)
    const productId = text(body.produto_id, 'produto_id', true)!
    const product = findProduct(state.fuel, productId)
    const workId = text(body.obra_id, 'obra_id', true)!
    const work = state.projects.find(item => item.id === workId)
    if (!product || !work) badRequest('Selecione produto e obra DEMO válidos.')
    const type = text(body.tipo_destinatario, 'tipo_destinatario', true)!
    if (!['FROTA', 'TERCEIRO', 'EXTERNA', 'ESPECIAL'].includes(type)) badRequest('Tipo de destinatário inválido.')
    const fleetId = text(body.frota_id, 'frota_id')
    const fleet = state.fleets.find(item => item.id === fleetId)
    if (type === 'FROTA' && !fleet) badRequest('Selecione uma frota DEMO.')
    const newItem: AbastecimentoHistoricoItem = {
      id: `demo-abast-manual-${Date.now()}`,
      data_hora: text(body.data_hora, 'data_hora', true)!,
      produto_id: product!.id,
      obra_id: work!.id,
      frota_id: type === 'FROTA' ? fleet!.id : null,
      terceiro_id: text(body.terceiro_id, 'terceiro_id'),
      destinacao_especial_id: text(body.destinacao_especial_id, 'destinacao_especial_id'),
      tipo_destinatario: type as DestinatarioTipo,
      destinatario: fleet?.codigo || text(body.destinatario, 'destinatario'),
      placa: text(body.placa_original, 'placa_original'),
      produto_codigo: product!.codigo,
      litros: numeric(body.litros, 'litros', 0.01),
      valor_total: numeric(body.valor_total, 'valor_total', 0),
      km_hr: body.km_hr === null || body.km_hr === undefined || body.km_hr === '' ? null : numeric(body.km_hr, 'km_hr'),
      horimetro: body.horimetro === null || body.horimetro === undefined || body.horimetro === '' ? null : numeric(body.horimetro, 'horimetro'),
      bico_codigo_original: text(body.bico_codigo_original, 'bico_codigo_original'),
      bico_descricao_original: text(body.bico_descricao_original, 'bico_descricao_original'),
      frentista_original: text(body.frentista_original, 'frentista_original'),
      identificador_externo: `MANUAL-DEMO-${Date.now()}`,
      identificacao_original: text(body.identificacao_original, 'identificacao_original') || fleet?.codigo || '',
      origem_sistema: 'MANUAL_DEMO',
      obra_nome: work!.nome,
    }
    state.fuel.history.push(newItem)
    return { data: newItem, status: 201 }
  }
  const match = suffix.match(/^\/([^/]+)$/)
  if (!match) return null
  const item = state.fuel.history.find(value => value.id === match[1])
  if (!item) return notFound('Abastecimento DEMO não encontrado.')
  if (request.method === 'PATCH') {
    const body = objectBody(request.body)
    const product = findProduct(state.fuel, text(body.produto_id, 'produto_id'))
    const work = state.projects.find(value => value.id === text(body.obra_id, 'obra_id'))
    if (!product || !work) badRequest('Produto ou obra DEMO inválidos.')
    Object.assign(item, {
      data_hora: text(body.data_hora, 'data_hora', true)!,
      produto_id: product!.id,
      produto_codigo: product!.codigo,
      obra_id: work!.id,
      obra_nome: work!.nome,
      tipo_destinatario: text(body.tipo_destinatario, 'tipo_destinatario', true) as DestinatarioTipo,
      frota_id: text(body.frota_id, 'frota_id'),
      terceiro_id: text(body.terceiro_id, 'terceiro_id'),
      destinacao_especial_id: text(body.destinacao_especial_id, 'destinacao_especial_id'),
      identificacao_original: text(body.identificacao_original, 'identificacao_original') || '',
      placa: text(body.placa_original, 'placa_original'),
      litros: numeric(body.litros, 'litros', 0.01),
      valor_total: numeric(body.valor_total, 'valor_total'),
      km_hr: body.km_hr === null ? null : numeric(body.km_hr, 'km_hr'),
      horimetro: body.horimetro === null ? null : numeric(body.horimetro, 'horimetro'),
      bico_codigo_original: text(body.bico_codigo_original, 'bico_codigo_original'),
      bico_descricao_original: text(body.bico_descricao_original, 'bico_descricao_original'),
      frentista_original: text(body.frentista_original, 'frentista_original'),
    })
    return { data: item }
  }
  if (request.method === 'DELETE') {
    const reason = text(objectBody(request.body).motivo, 'motivo', true)
    if (!reason) badRequest('Informe o motivo da exclusão.')
    state.fuel.history = state.fuel.history.filter(value => value.id !== item.id)
    return { data: { id: item.id, status: 'EXCLUIDO_DEMO', motivo: reason } }
  }
  return null
}

export function handleFuel(request: DemoRequest, state: DemoState): DemoResult | null {
  const imported = fuelImport(request, state)
  if (imported) return imported
  const reportFile = reportExport(request, state)
  if (reportFile) return reportFile
  if (request.path === '/abastecimento/relatorios' && request.method === 'GET') return { data: report(request, state) }
  if (request.path === '/abastecimento/relatorios/entradas' && request.method === 'GET') return { data: entriesReport(request, state) }
  if (request.path === '/abastecimento/relatorios/consumo-frota' && request.method === 'GET') return { data: consumption(request, state) }
  const products = handleProducts(request, state)
  if (products) return products
  const points = handlePoints(request, state)
  if (points) return points
  const thirdParties = handleThirdParties(request, state)
  if (thirdParties) return thirdParties
  const externalFleets = handleThirdPartyFleets(request, state)
  if (externalFleets) return externalFleets
  const specialDestinations = handleSpecialDestinations(request, state)
  if (specialDestinations) return specialDestinations
  const entries = handleEntries(request, state)
  if (entries) return entries
  const history = handleHistory(request, state)
  if (history) return history
  if (request.path.startsWith('/abastecimento/')) return notFound('Rota de abastecimentos DEMO não encontrada.')
  return null
}
