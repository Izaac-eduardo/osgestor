import { badRequest, conflict, date, notFound, objectBody, text } from '../errors'
import { demoDate } from '../dates'
import { demoLotationRows } from '../samples'
import type { DemoLotationHistory, DemoLotationImport, DemoLotationItem, DemoWorkAlias } from '../lotation-model'
import type { DemoState } from '../model'
import type { DemoRequest, DemoResult } from './catalogs'

const timestamp = () => new Date().toISOString()
const normalized = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim()
const query = (request: DemoRequest, key: string) => request.query[key] === undefined ? '' : String(request.query[key])
const previousDate = (value: string) => {
  const dateValue = new Date(`${value}T12:00:00`)
  dateValue.setDate(dateValue.getDate() - 1)
  return `${dateValue.getFullYear()}-${String(dateValue.getMonth() + 1).padStart(2, '0')}-${String(dateValue.getDate()).padStart(2, '0')}`
}

function currentAt(state: DemoState, fleetId: string, reference: string) {
  return state.lotations.history.find(item =>
    item.frota_id === fleetId &&
    item.data_inicio <= reference &&
    (item.data_fim === null || item.data_fim >= reference),
  ) || null
}

function currentRows(request: DemoRequest, state: DemoState) {
  const reference = date(query(request, 'data_referencia') || demoDate(), 'data_referencia') || demoDate()
  const search = normalized(query(request, 'busca'))
  const workId = query(request, 'obra_id')
  const unknownOnly = query(request, 'sem_lotacao') === 'true'
  return state.fleets.filter(fleet =>
    (!search || normalized(`${fleet.codigo} ${fleet.descricao} ${fleet.placa}`).includes(search)),
  ).map(fleet => {
    const history = currentAt(state, fleet.id, reference)
    const work = state.projects.find(item => item.id === history?.obra_id)
    return {
      frota_id: fleet.id,
      codigo: fleet.codigo,
      descricao: fleet.descricao,
      obra_id: work?.id || null,
      obra_codigo: work?.codigo || null,
      obra_nome: work?.nome || null,
      data_inicio: history?.data_inicio || null,
      data_fim: history?.data_fim || null,
      origem: history?.origem || null,
      data_observada: history?.ultima_observacao || null,
      data_efetiva_conhecida: history?.data_efetiva_conhecida ?? null,
    }
  }).filter(item => (!workId || item.obra_id === workId) && (!unknownOnly || !item.obra_id))
}

function resolveWork(state: DemoState, name: string): { id: string | null; origin: string | null } {
  const key = normalized(name)
  const direct = state.projects.find(item => normalized(item.codigo) === key || normalized(item.nome) === key)
  if (direct) return { id: direct.id, origin: 'EXATA' }
  const alias = state.lotations.aliases.find(item => item.ativo && normalized(item.nome_original) === key)
  return alias ? { id: alias.obra_id, origin: 'ALIAS' } : { id: null, origin: null }
}

function makeItem(state: DemoState, row: Record<string, unknown>, lineIndex: number, reference: string): DemoLotationItem {
  const fleetOriginal = text(row.frota, 'frota', true)!
  const workOriginal = text(row.obra, 'obra', true)!
  const context = text(row.contexto, 'contexto') || 'Equipe fictícia DEMO'
  const fleet = state.fleets.find(item => normalized(item.codigo) === normalized(fleetOriginal))
  const work = resolveWork(state, workOriginal)
  const current = fleet ? currentAt(state, fleet.id, reference) : null
  const item: DemoLotationItem = {
    chave: `demo-lotacao-row-${lineIndex}`,
    aba: context,
    linha: Number(row.linha) || lineIndex,
    coluna: 'A',
    grupo_id: `demo-group-${context}`,
    grupo_tipo: 'EQUIPE',
    contexto_original: context,
    frota_original: fleetOriginal,
    obra_original: workOriginal,
    frota_id: fleet?.id,
    obra_id: work.id || undefined,
    frota_correspondencia: fleet ? 'EXATA' : undefined,
    obra_correspondencia: work.origin || undefined,
    data_efetiva: reference,
    ignorada: false,
    ocorrencias: [{ chave: `demo-lotacao-row-${lineIndex}`, aba: context, linha: Number(row.linha) || lineIndex, coluna: 'A', frota_original: fleetOriginal, obra_original: workOriginal, contexto_original: context }],
    grupo_duplicidade_id: undefined,
    conflito_duplicidade: false,
    acao: '',
    atual: current || undefined,
  }
  setAction(state, item, reference)
  return item
}

function setAction(state: DemoState, item: DemoLotationItem, reference: string) {
  if (item.ignorada) { item.acao = 'IGNORADA'; item.motivo = 'Ignorada explicitamente pelo operador.'; return }
  if (!item.frota_id) { item.acao = 'FROTA_DESCONHECIDA'; item.motivo = 'O código não corresponde a uma frota DEMO.'; return }
  if (!item.obra_id) { item.acao = 'OBRA_DESCONHECIDA'; item.motivo = 'A obra não corresponde a uma obra DEMO nem a um alias ativo.'; return }
  if (item.conflito_duplicidade) { item.acao = 'CONFLITO'; item.motivo = 'O mapa contém obras divergentes para a mesma frota.'; return }
  const actual = currentAt(state, item.frota_id, reference)
  item.atual = actual || undefined
  if (actual?.obra_id === item.obra_id) { item.acao = 'SEM_ALTERACAO'; item.motivo = 'A lotação coincide com a vigência conhecida.'; return }
  if ((item.data_efetiva || reference) < demoDate()) { item.acao = 'RETROATIVO'; item.motivo = 'A data efetiva é anterior à data atual e exige revisão administrativa.'; return }
  item.acao = actual ? 'TRANSFERENCIA' : 'NOVA'
  item.motivo = actual ? 'A lotação informada diverge da vigência atual.' : 'Não há lotação conhecida para esta data.'
}

function summary(items: DemoLotationItem[], absentCount: number) {
  const result: Record<string, number> = {
    NOVA: 0, TRANSFERENCIA: 0, SEM_ALTERACAO: 0, FROTA_DESCONHECIDA: 0,
    OBRA_DESCONHECIDA: 0, CONFLITO: 0, RETROATIVO: 0, IGNORADA: 0,
    AUSENTES: absentCount, FROTAS_IDENTIFICADAS: 0, OBRAS_IDENTIFICADAS: 0,
    FROTAS_NAO_IDENTIFICADAS: 0, OBRAS_NAO_IDENTIFICADAS: 0,
    EQUIPAMENTOS_CANDIDATOS: 0, OCORRENCIAS_ORIGINAIS: items.length,
    FROTAS_IDENTIFICADAS_EXATAS: 0, FROTAS_IDENTIFICADAS_POR_ALIAS: 0,
    OBRAS_IDENTIFICADAS_POR_ALIAS: 0, DUPLICADOS_CONFLITANTES: 0, ABAS_DE_EQUIPE: 0,
  }
  for (const item of items) {
    result[item.acao] = (result[item.acao] || 0) + 1
    if (item.frota_id) result.FROTAS_IDENTIFICADAS += 1
    else result.FROTAS_NAO_IDENTIFICADAS += 1
    if (item.obra_id) result.OBRAS_IDENTIFICADAS += 1
    else result.OBRAS_NAO_IDENTIFICADAS += 1
    if (item.frota_correspondencia === 'EXATA') result.FROTAS_IDENTIFICADAS_EXATAS += 1
    if (item.frota_correspondencia === 'ALIAS') result.FROTAS_IDENTIFICADAS_POR_ALIAS += 1
    if (item.obra_correspondencia === 'ALIAS') result.OBRAS_IDENTIFICADAS_POR_ALIAS += 1
    if (item.conflito_duplicidade) result.DUPLICADOS_CONFLITANTES += 1
    if (item.grupo_tipo === 'EQUIPE') result.ABAS_DE_EQUIPE += 1
  }
  return result
}

function view(imported: DemoLotationImport) {
  return { ...imported, resumo: summary(imported.itens, imported.ausentes.length) }
}

function importSummary(imported: DemoLotationImport) {
  return { id: imported.id, arquivo_nome: imported.arquivo_nome, data_referencia: imported.data_referencia, status: imported.status, criado_em: imported.criado_em, resumo: summary(imported.itens, imported.ausentes.length) }
}

function closeCurrent(state: DemoState, fleetId: string, effective: string) {
  for (const item of state.lotations.history) {
    if (item.frota_id !== fleetId || item.data_inicio > effective || item.data_fim && item.data_fim < effective) continue
    if (item.data_inicio >= effective) {
      item.data_fim = previousDate(effective)
      continue
    }
    item.data_fim = previousDate(effective)
  }
}

function confirmImport(state: DemoState, imported: DemoLotationImport) {
  if (imported.status !== 'EM_REVISAO') conflict('Somente uma prévia em revisão pode ser confirmada.')
  const invalid = imported.itens.find(item => !['NOVA', 'TRANSFERENCIA', 'SEM_ALTERACAO', 'IGNORADA'].includes(item.acao))
  if (invalid) conflict(`Resolva a linha ${invalid.linha} (${invalid.acao}) antes de confirmar o mapa.`)
  for (const item of imported.itens) {
    if (!item.frota_id || !item.obra_id || item.acao === 'IGNORADA' || item.acao === 'SEM_ALTERACAO') continue
    const effective = item.data_efetiva || imported.data_referencia
    closeCurrent(state, item.frota_id, effective)
    state.lotations.history.push({
      id: `demo-lotacao-hist-${Date.now()}-${item.linha}`,
      frota_id: item.frota_id,
      obra_id: item.obra_id,
      data_inicio: effective,
      data_fim: null,
      data_observada: imported.data_referencia,
      ultima_observacao: imported.data_referencia,
      origem: 'IMPORTACAO_DEMO',
      data_efetiva_conhecida: true,
      justificativa: `Mapa fictício DEMO — linha ${item.linha}`,
      importacao_id: imported.id,
    })
  }
  imported.status = 'CONFIRMADA'
  return view(imported)
}

function aliases(state: DemoState) {
  return state.lotations.aliases.map(item => ({
    ...item,
    obra_codigo: state.projects.find(work => work.id === item.obra_id)?.codigo || '',
    obra_nome: state.projects.find(work => work.id === item.obra_id)?.nome || '',
  }))
}

export function handleLotations(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/lotacoes' && request.method === 'GET') return { data: currentRows(request, state) }
  const history = request.path.match(/^\/lotacoes\/frotas\/([^/]+)\/historico$/)
  if (history && request.method === 'GET') {
    const fleetId = history[1]!
    if (!state.fleets.some(item => item.id === fleetId)) return notFound('Frota DEMO não encontrada.')
    return { data: state.lotations.history.filter(item => item.frota_id === fleetId).sort((a, b) => b.data_inicio.localeCompare(a.data_inicio)) }
  }
  if (request.path === '/lotacoes/importacoes' && request.method === 'GET')   return { data: state.lotations.imports.slice().reverse().map(importSummary) }
  if (request.path === '/lotacoes/importacoes/analisar' && request.method === 'POST') {
    const body = objectBody(request.body)
    const filename = text(body.arquivo_nome, 'arquivo_nome', true)!
    const reference = date(body.data_referencia, 'data_referencia')
    if (!reference) return badRequest('Informe a data de referência do mapa.')
    const referenceDate = reference!
    const rowsInput = body.rows
    if (filename !== 'mapa-lotacao-ficticio-demo.json' || !Array.isArray(rowsInput)) return badRequest('A DEMO aceita somente a amostra sintética local de lotação.')
    const expected = demoLotationRows()
    const rows = rowsInput as unknown[]
    const matches = rows.length === expected.length && rows.every((value, index) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false
      const row = value as Record<string, unknown>
      const sample = expected[index]!
      return row.linha === sample.linha && row.frota === sample.frota && row.obra === sample.obra && row.contexto === sample.contexto
    })
    if (!matches) return badRequest('O arquivo DEMO não corresponde à amostra sintética local.')
    const items = rows.map((row, index) => makeItem(state, objectBody(row), index + 2, referenceDate))
    const presentFleets = new Set(items.map(item => item.frota_id).filter((id): id is string => Boolean(id)))
    const ausentes = state.fleets.filter(fleet => fleet.status === 'ATIVO' && !presentFleets.has(fleet.id)).map(fleet => ({
      frota_id: fleet.id,
      codigo: fleet.codigo,
      obra_id: currentAt(state, fleet.id, referenceDate)?.obra_id || '',
    })).filter(item => item.obra_id)
    const imported: DemoLotationImport = { id: `demo-lotacao-${Date.now()}`, arquivo_nome: filename, data_referencia: referenceDate, status: 'EM_REVISAO', criado_em: timestamp(), itens: items, ausentes }
    state.lotations.imports.push(imported)
    return { data: view(imported), status: 201 }
  }
  const importMatch = request.path.match(/^\/lotacoes\/importacoes\/([^/]+)(?:\/(revisar|cancelar|confirmar))?$/)
  if (importMatch) {
    const imported = state.lotations.imports.find(item => item.id === importMatch[1])
    if (!imported) return notFound('Importação de lotação DEMO não encontrada.')
    const action = importMatch[2]
    if (!action && request.method === 'GET') return { data: view(imported) }
    if (action === 'cancelar' && request.method === 'POST') {
      if (imported.status !== 'EM_REVISAO') conflict('Somente uma prévia em revisão pode ser cancelada.')
      imported.status = 'CANCELADA'
      return { data: view(imported) }
    }
    if (action === 'confirmar' && request.method === 'POST') return { data: confirmImport(state, imported) }
    if (action === 'revisar' && request.method === 'PATCH') {
      if (imported.status !== 'EM_REVISAO') conflict('Prévia encerrada não pode ser revisada.')
      const body = objectBody(request.body)
      if (!Array.isArray(body.alteracoes)) badRequest('alteracoes deve ser uma lista.')
      const changes = body.alteracoes as unknown[]
      for (const value of changes) {
        const change = objectBody(value)
        const key = text(change.chave, 'chave', true)!
        const item = imported.itens.find(row => row.chave === key)
        if (!item) return notFound('Linha de prévia não encontrada.')
        if (change.frota_id !== undefined) {
          const fleetId = text(change.frota_id, 'frota_id')
          if (fleetId && !state.fleets.some(fleet => fleet.id === fleetId)) return notFound('Frota DEMO não encontrada.')
          item.frota_id = fleetId || undefined
          item.frota_correspondencia = fleetId ? 'MANUAL' : undefined
        }
        if (change.obra_id !== undefined) {
          const workId = text(change.obra_id, 'obra_id')
          if (workId && !state.projects.some(work => work.id === workId)) return notFound('Obra DEMO não encontrada.')
          item.obra_id = workId || undefined
          item.obra_correspondencia = workId ? 'MANUAL' : undefined
        }
        if (change.data_efetiva !== undefined) item.data_efetiva = date(change.data_efetiva, 'data_efetiva') || imported.data_referencia
        if (change.ignorada !== undefined) {
          if (typeof change.ignorada !== 'boolean') return badRequest('ignorada deve ser verdadeiro ou falso.')
          item.ignorada = change.ignorada as boolean
        }
        setAction(state, item, imported.data_referencia)
      }
      return { data: view(imported) }
    }
    return null
  }
  if (request.path === '/lotacoes/aliases-obras' && request.method === 'GET') return { data: aliases(state) }
  if (request.path === '/lotacoes/aliases-obras' && request.method === 'POST') {
    const body = objectBody(request.body)
    const name = text(body.nome_original, 'nome_original', true)!
    const workId = text(body.obra_id, 'obra_id', true)!
    if (!state.projects.some(item => item.id === workId)) return notFound('Obra DEMO não encontrada.')
    if (state.lotations.aliases.some(item => normalized(item.nome_original) === normalized(name))) conflict('Já existe alias DEMO com esse nome.')
    const item: DemoWorkAlias = { id: `demo-alias-${Date.now()}`, nome_original: name, obra_id: workId, ativo: body.ativo !== false }
    state.lotations.aliases.push(item)
    return { data: aliases(state).find(value => value.id === item.id), status: 201 }
  }
  const aliasMatch = request.path.match(/^\/lotacoes\/aliases-obras\/([^/]+)$/)
  if (aliasMatch && request.method === 'PATCH') {
    const item = state.lotations.aliases.find(value => value.id === aliasMatch[1])
    if (!item) return notFound('Alias DEMO não encontrado.')
    const body = objectBody(request.body)
    const name = text(body.nome_original, 'nome_original', true)!
    const workId = text(body.obra_id, 'obra_id', true)!
    if (!state.projects.some(value => value.id === workId)) return notFound('Obra DEMO não encontrada.')
    if (state.lotations.aliases.some(value => value.id !== item.id && normalized(value.nome_original) === normalized(name))) conflict('Já existe alias DEMO com esse nome.')
    item.nome_original = name
    item.obra_id = workId
    if (body.ativo !== undefined) {
      if (typeof body.ativo !== 'boolean') return badRequest('ativo deve ser verdadeiro ou falso.')
      item.ativo = body.ativo as boolean
    }
    return { data: aliases(state).find(value => value.id === item.id) }
  }
  if (request.path === '/lotacoes/transferencias' && request.method === 'POST') {
    const body = objectBody(request.body)
    const fleetId = text(body.frota_id, 'frota_id', true)!
    const workId = text(body.obra_id, 'obra_id', true)!
    if (!state.fleets.some(item => item.id === fleetId)) return notFound('Frota DEMO não encontrada.')
    if (!state.projects.some(item => item.id === workId)) return notFound('Obra DEMO não encontrada.')
    const effective = date(body.data_efetiva, 'data_efetiva')
    const observed = date(body.data_observada, 'data_observada')
    const justification = text(body.justificativa, 'justificativa', true)!
    if (!effective || !observed) return badRequest('Informe as datas efetiva e observada.')
    const effectiveDate = effective!
    const observedDate = observed!
    if (effectiveDate < demoDate() && body.retroativo_confirmado !== true) return conflict('Transferências retroativas exigem confirmação explícita.')
    closeCurrent(state, fleetId, effectiveDate)
    const record: DemoLotationHistory = {
      id: `demo-lotacao-manual-${Date.now()}`,
      frota_id: fleetId,
      obra_id: workId,
      data_inicio: effectiveDate,
      data_fim: null,
      data_observada: observedDate,
      ultima_observacao: observedDate,
      origem: 'TRANSFERENCIA_MANUAL_DEMO',
      data_efetiva_conhecida: true,
      justificativa: justification,
      importacao_id: null,
    }
    state.lotations.history.push(record)
    return { data: record, status: 201 }
  }
  if (request.path.startsWith('/lotacoes/')) return notFound('Rota de lotação DEMO não encontrada.')
  return null
}
