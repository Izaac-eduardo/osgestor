import { badRequest, conflict, date, notFound, objectBody, text } from '../errors'
import type { DemoAccountingImport, DemoAccountingItem, DemoMaintenanceEntry } from '../accounting-model'
import type { DemoRequest, DemoResult } from './catalogs'
import type { DemoState } from '../model'
import { demoDate } from '../dates'
import { isDemoSample } from '../samples'

type Preview = Record<string, unknown> & { itens: DemoAccountingItem[]; token: string }

function itemsFor(imported: DemoAccountingImport): DemoAccountingItem[] {
  return imported.itens
}

function preview(state: DemoState, imported: DemoAccountingImport): Preview {
  const items = itemsFor(imported)
  const eligible = items.filter(item =>
    !item.confirmado &&
    !item.motivo_pendencia &&
    !item.bloqueios_decisao.length &&
    !item.fora_periodo_autorizado &&
    !item.valor_total_invalido &&
    item.decisao_duplicidade !== 'DESCONSIDERAR' &&
    item.despesa_compartilhada_status !== 'DESCONSIDERADA' &&
    item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL' &&
    (!item.compartilhada || item.despesa_compartilhada_status === 'APROVADA'),
  )
  const pending = items.filter(item =>
    item.decisao_duplicidade !== 'DESCONSIDERAR' && (
      item.bloqueios_decisao.length > 0 ||
      item.motivo_pendencia !== null ||
      item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO'),
  )
  const amounts = (rows: DemoAccountingItem[]) => rows.reduce((total, item) => total + (item.valor_total || 0), 0)
  const inPeriod = items.filter(item => item.data_conta && item.data_conta >= imported.periodo.inicio && item.data_conta <= imported.periodo.fim)
  const observedDates = inPeriod.map(item => item.data_conta!).sort()
  const duplicates = items.filter(item => item.duplicado_no_arquivo && !item.duplicidade_revisada)
  const duplicateFile = state.accounting.imports.some(item => item.id !== imported.id && item.hash_arquivo === imported.hash_arquivo && item.status === 'CONFIRMADA')
  const confirmedPeriods = state.accounting.imports.filter(item => item.id !== imported.id && item.status === 'CONFIRMADA')
  const overlap = confirmedPeriods.some(item => item.periodo.inicio <= imported.periodo.fim && item.periodo.fim >= imported.periodo.inicio)
  const hasBlocking = items.some(item =>
    item.decisao_duplicidade !== 'DESCONSIDERAR' && (
      item.bloqueios_decisao.length > 0 ||
      item.motivo_pendencia !== null ||
      item.fora_periodo_autorizado ||
      item.valor_total_invalido ||
      item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO'),
  )
  return {
    token: imported.token,
    arquivo_nome: imported.arquivo_nome,
    hash_arquivo: imported.hash_arquivo,
    arquivo_ja_importado: duplicateFile,
    criado_em: imported.criado_em,
    status: imported.status,
    total: items.length,
    periodo: imported.periodo,
    intervalo_observado: { inicio: observedDates[0] || null, fim: observedDates.at(-1) || null },
    historico_sem_periodo: 0,
    periodo_sobreposto: overlap,
    frotas_identificadas: [...new Set(items.map(item => item.frota_id).filter((id): id is string => Boolean(id)).map(id => state.fleets.find(fleet => fleet.id === id)?.codigo || id))],
    duplicados: duplicates.length,
    valor_duplicado: amounts(duplicates).toFixed(2),
    fora_periodo: items.filter(item => item.fora_periodo_autorizado).length,
    valor_fora_periodo: amounts(items.filter(item => item.fora_periodo_autorizado)).toFixed(2),
    pendentes: pending.length,
    valor_pendente_classificacao: amounts(pending.filter(item => item.motivo_pendencia || item.bloqueios_decisao.length)).toFixed(2),
    valor_compartilhado_aguardando: amounts(pending.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO')).toFixed(2),
    valor_excluido_escopo: amounts(items.filter(item => item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL' || item.despesa_compartilhada_status === 'DESCONSIDERADA')).toFixed(2),
    compartilhadas_aguardando: pending.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO').length,
    compartilhadas_aprovadas: items.filter(item => item.despesa_compartilhada_status === 'APROVADA').length,
    compartilhadas_desconsideradas: items.filter(item => item.despesa_compartilhada_status === 'DESCONSIDERADA').length,
    valor_compartilhado_aprovado: amounts(items.filter(item => item.despesa_compartilhada_status === 'APROVADA')).toFixed(2),
    confirmacao_bloqueada: imported.status !== 'EM_REVISAO' || duplicateFile || hasBlocking,
    total_elegivel: amounts(eligible).toFixed(2),
    itens: items,
  }
}

function makeItems(content: string, period: { inicio: string; fim: string }, state: DemoState): DemoAccountingItem[] {
  const lines = content.split(/\r?\n/).slice(1).filter(Boolean)
  const seen = new Map<string, number[]>()
  const rows = lines.map((line, index) => {
    const [data, control, product, costCenter, rawValue, identification] = line.split(';')
    const amount = Number(rawValue)
    const fleet = state.fleets.find(item => item.codigo === identification) || null
    const isShared = costCenter === 'FROTAS DIVERSAS'
    const isFuelAmbiguous = product?.includes('não classificado') || false
    const isOutOfScope = product?.toLocaleUpperCase('pt-BR').includes('ARLA 32') || false
    const item: DemoAccountingItem = {
      linha_original: index + 2,
      data_conta: data || null,
      controle_original: control || null,
      nota_original: control || null,
      produto_original: product || null,
      subcentro_original: costCenter || null,
      valor_total: Number.isFinite(amount) ? amount : null,
      motivo_pendencia: null,
      despesa_compartilhada_status: isShared ? 'AGUARDANDO_DECISAO' : 'NAO_COMPARTILHADA',
      compartilhada: isShared,
      combustivel_status: isOutOfScope ? 'FORA_ESCOPO_COMBUSTIVEL' : isFuelAmbiguous ? 'AMBIGUO' : null,
      revisao_status: isFuelAmbiguous ? 'PENDENTE' : 'RESOLVIDA',
      natureza_revisao: isShared ? 'DESPESA_COMPARTILHADA' : isFuelAmbiguous ? 'PENDENTE' : isOutOfScope ? 'FORA_ESCOPO' : product?.toLocaleLowerCase('pt-BR').includes('serviço') ? 'SERVICOS_TERCEIRIZADOS' : 'PECAS_MATERIAIS_MANUTENCAO',
      destinacao_revisao: isShared ? 'DESPESA_COMPARTILHADA' : isOutOfScope ? 'FORA_DO_ESCOPO' : 'APLICACAO_DIRETA_FROTA',
      classificacao: isShared ? 'PECAS_EXTERNAS' : isFuelAmbiguous || isOutOfScope ? 'PENDENTE' : product?.toLocaleLowerCase('pt-BR').includes('serviço') ? 'SERVICOS_TERCEIRIZADOS' : 'PECAS_EXTERNAS',
      frota_id: fleet?.id || null,
      frota_destino: fleet?.codigo || null,
      sugestao_revisao: isFuelAmbiguous ? 'Confirme a natureza do item fictício' : '',
      fora_periodo_autorizado: !data || data < period.inicio || data > period.fim,
      valor_total_invalido: !Number.isFinite(amount) || amount < 0,
      bloqueios_decisao: [],
      duplicado_no_arquivo: false,
      linhas_duplicadas: [],
      duplicidade_revisada: false,
      decisao_duplicidade: null,
      revisada_por: null,
      decisao: null,
      confirmado: false,
    }
    if (item.fora_periodo_autorizado) item.motivo_pendencia = 'DATA_CONTA_FORA_DO_PERIODO'
    else if (item.valor_total_invalido) item.motivo_pendencia = 'VALOR_TOTAL_INVALIDO'
    else if (isFuelAmbiguous) item.motivo_pendencia = 'COMBUSTIVEL_AMBIGUO'
    const duplicateKey = item.controle_original?.toLocaleUpperCase('pt-BR')
    if (duplicateKey) seen.set(duplicateKey, [...(seen.get(duplicateKey) || []), item.linha_original])
    return item
  })
  for (const item of rows) {
    const duplicateLines = item.controle_original ? seen.get(item.controle_original.toLocaleUpperCase('pt-BR')) || [] : []
    if (duplicateLines.length > 1) {
      item.duplicado_no_arquivo = true
      item.linhas_duplicadas = duplicateLines
      item.duplicidade_revisada = false
      item.bloqueios_decisao.push({ codigo: 'DUPLICATE_IN_FILE', mensagem: `Possível repetição nas linhas ${duplicateLines.join(', ')}.` })
    }
  }
  return rows
}

function summarize(state: DemoState, imported: DemoAccountingImport) {
  const value = preview(state, imported)
  const items = imported.itens
  const eligible = items.filter(item => !item.motivo_pendencia && !item.bloqueios_decisao.length && !item.fora_periodo_autorizado && !item.valor_total_invalido && item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO')
  return {
    id: imported.id,
    arquivo_nome: imported.arquivo_nome,
    criado_em: imported.criado_em,
    status: imported.status,
    valor_elegivel: value.total_elegivel,
    total: items.length,
    classificados: eligible.length,
    pendentes: value.pendentes,
    pendentes_classificacao: items.filter(item => item.motivo_pendencia).length,
    pendentes_frota: items.filter(item => !item.frota_id && item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO' && item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL').length,
    reimportada: Boolean(value.arquivo_ja_importado),
  }
}

export function handleAccounting(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/contabilidade/importacoes' && request.method === 'GET') {
    return { data: state.accounting.imports.slice().reverse().map(item => summarize(state, item)) }
  }
  if (request.method === 'GET' && request.path.startsWith('/contabilidade/importacoes/')) {
    const id = request.path.slice('/contabilidade/importacoes/'.length)
    const imported = state.accounting.imports.find(item => item.id === id || item.token === id)
    if (!imported) return notFound('Importação contábil DEMO não encontrada.')
    return { data: { ...preview(state, imported), itens: imported.itens } }
  }
  if (request.path === '/contabilidade/importacoes/analisar' && request.method === 'POST') {
    const body = objectBody(request.body)
    const name = text(body.arquivoNome, 'arquivo', true)!
    const content = text(body.arquivoConteudo, 'conteúdo do arquivo', true)!
    if (!isDemoSample('contabilidade', name, content)) badRequest('A DEMO aceita somente a amostra contábil fictícia gerada pela própria tela. Nenhum arquivo externo foi armazenado.')
    const start = date(body.periodo_inicio, 'periodo_inicio')
    const end = date(body.periodo_fim, 'periodo_fim')
    if (!start || !end) return badRequest('Informe o início e o fim da competência.')
    if (end < start) return badRequest('O fim da competência não pode ser anterior ao início.')
    if (start < demoDate(365)) return badRequest('O período DEMO deve usar datas recentes.')
    const token = `demo-contabilidade-${Date.now()}`
    const imported: DemoAccountingImport = {
      id: token,
      token,
      arquivo_nome: name,
      hash_arquivo: `demo-sample-${content.length}`,
      criado_em: new Date().toISOString(),
      status: 'EM_REVISAO',
      periodo: { inicio: start!, fim: end! },
      itens: makeItems(content, { inicio: start!, fim: end! }, state),
    }
    state.accounting.imports.push(imported)
    return { data: preview(state, imported), status: 201 }
  }

  const itemMatch = request.path.match(/^\/contabilidade\/importacoes\/([^/]+)\/itens\/(\d+)(?:\/(decisao|revisar-duplicidade|revisao))?$/)
  if (itemMatch) {
    const imported = state.accounting.imports.find(item => item.token === itemMatch[1] && item.status === 'EM_REVISAO')
    if (!imported) return notFound('Prévia contábil inexistente ou já encerrada.')
    const item = imported.itens.find(row => row.linha_original === Number(itemMatch[2]))
    if (!item) return notFound('Linha contábil não encontrada.')
    const action = itemMatch[3]
    const body = objectBody(request.body)
    if (request.method === 'PATCH' && action === 'decisao') {
      if (item.bloqueios_decisao.length || item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO') conflict('Resolva primeiro os bloqueios da linha antes da decisão compartilhada.')
      const decision = text(body.decisao, 'decisao', true)
      if (decision !== 'APROVAR' && decision !== 'DESCONSIDERAR' && decision !== 'AGUARDAR') return badRequest('Decisão compartilhada inválida.')
      item.decisao = decision as DemoAccountingItem['decisao']
      if (decision === 'APROVAR') item.despesa_compartilhada_status = 'APROVADA'
      if (decision === 'DESCONSIDERAR') item.despesa_compartilhada_status = 'DESCONSIDERADA'
      return { data: preview(state, imported) }
    }
    if (request.method === 'PATCH' && action === 'revisar-duplicidade') {
      if (!item.duplicado_no_arquivo || item.duplicidade_revisada) conflict('A linha não possui duplicidade pendente de revisão.')
      const decision = text(body.decisao, 'decisao', true)
      if (decision !== 'APROVAR' && decision !== 'DESCONSIDERAR') badRequest('Decisão de duplicidade inválida.')
      item.duplicidade_revisada = true
      item.revisada_por = 'admin.demo'
      item.decisao_duplicidade = decision as 'APROVAR' | 'DESCONSIDERAR'
      item.bloqueios_decisao = item.bloqueios_decisao.filter(block => block.codigo !== 'DUPLICATE_IN_FILE')
      return { data: preview(state, imported) }
    }
    if (request.method === 'PATCH' && action === 'revisao') {
      if (item.combustivel_status !== 'AMBIGUO' || item.bloqueios_decisao.length) conflict('Esta linha não está disponível para revisão de classificação.')
      const nature = text(body.natureza, 'natureza', true)!
      const destination = text(body.destinacao, 'destinacao', true)!
      const category = text(body.classificacao, 'classificacao', true)!
      const validCategories = ['PECAS_EXTERNAS', 'SERVICOS_TERCEIRIZADOS', 'MATERIAIS_ALMOXARIFADO', 'MAO_DE_OBRA_INTERNA', 'PENDENTE']
      if (!validCategories.includes(category)) badRequest('Classificação financeira inválida.')
      const fleetId = text(body.frota_id, 'frota_id')
      if (destination === 'APLICACAO_DIRETA_FROTA' && (!fleetId || !state.fleets.some(fleet => fleet.id === fleetId))) badRequest('Selecione uma frota DEMO válida para aplicação direta.')
      item.natureza_revisao = nature
      item.destinacao_revisao = destination
      item.classificacao = category
      item.frota_id = fleetId || item.frota_id
      item.frota_destino = state.fleets.find(fleet => fleet.id === item.frota_id)?.codigo || null
      item.revisao_status = 'RESOLVIDA'
      item.motivo_pendencia = null
      item.combustivel_status = null
      return { data: preview(state, imported) }
    }
  }

  const confirmMatch = request.path.match(/^\/contabilidade\/importacoes\/([^/]+)\/confirmar$/)
  if (confirmMatch && request.method === 'POST') {
    const imported = state.accounting.imports.find(item => item.token === confirmMatch[1] && item.status === 'EM_REVISAO')
    if (!imported) return notFound('Prévia contábil inexistente ou já encerrada.')
    const result = preview(state, imported)
    if (result.arquivo_ja_importado || result.confirmacao_bloqueada) conflict('Resolva as pendências da amostra antes de confirmar a importação.')
    let importedCount = 0
    for (const item of imported.itens) {
      item.confirmado = true
      if (
        item.fora_periodo_autorizado ||
        item.valor_total_invalido ||
        item.decisao_duplicidade === 'DESCONSIDERAR' ||
        item.despesa_compartilhada_status === 'DESCONSIDERADA' ||
        item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL' ||
        item.valor_total === null
      ) continue
      const shared = item.despesa_compartilhada_status === 'APROVADA'
      const entry: DemoMaintenanceEntry = {
        id: `demo-fin-import-${imported.id}-${item.linha_original}`,
        data: item.data_conta || demoDate(),
        referencia: item.controle_original || `DEMO-L${item.linha_original}`,
        categoria: item.classificacao as DemoMaintenanceEntry['categoria'],
        descricao: item.produto_original || 'Lançamento contábil fictício',
        quantidade: 1,
        unidade: 'UN',
        valor: item.valor_total,
        origem: 'CONTABILIDADE_DEMO',
        frota_id: shared ? null : item.frota_id,
        prestador: null,
        funcionario: null,
        compartilhada: shared,
        status_compartilhada: shared ? 'APROVADA' : 'NAO_COMPARTILHADA',
        fora_custo_manutencao: false,
        motivo_fora_custo_manutencao: null,
        subcentro_original: item.subcentro_original,
        nota_original: item.nota_original,
        controle_original: item.controle_original,
        decidido_por: shared ? 'admin.demo' : null,
      }
      state.accounting.entries.push(entry)
      importedCount += 1
    }
    imported.status = 'CONFIRMADA'
    return { data: { id: imported.id, status: imported.status, importadas: importedCount } }
  }
  if (request.path.startsWith('/contabilidade/importacoes/')) return notFound('Rota contábil DEMO não encontrada.')
  return null
}
