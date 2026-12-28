import { badRequest, conflict, notFound, objectBody, text } from '../errors'
import { isDemoSample } from '../samples'
import type { DemoImportPreview, DemoServiceOrder, DemoState } from '../model'
import type { DemoRequest, DemoResult } from './catalogs'
import { handleOrders, syncDemoOrderMetrics } from './orders'
import type { ImportAnalysis, ImportDiff, ImportOrder, ImportResult, IncrementalPreview, IncrementalPreviewCategory, ImportItem, ImportNatureza } from '../../../types/imports'

const timestamp = () => new Date().toISOString()
const sampleFile = (request: DemoRequest) => {
  const body = objectBody(request.body)
  const name = text(body.arquivoNome, 'arquivo', true)!
  const content = text(body.arquivoConteudo, 'conteúdo do arquivo', true)!
  if (!isDemoSample('os', name, content)) badRequest('A DEMO aceita somente a amostra sintética de O.S. gerada pela própria tela. Nenhum arquivo externo foi armazenado.')
  return { name, content }
}

function readRows(content: string) {
  const lines = content.split(/\r?\n/).filter(Boolean)
  const headings = lines[0]?.split(';') || []
  return lines.slice(1).map((line, index) => {
    const values = line.split(';')
    return { line: index + 2, row: Object.fromEntries(headings.map((heading, column) => [heading, values[column] || ''])) }
  })
}

function computeStatus(order: ImportOrder, state: DemoState) {
  const current = state.serviceOrders.find(existing => existing.numero_os === String(order.numeroOs))
  if (current) {
    const status = current.status !== order.status ? { atual: current.status, novo: order.status || current.status } : undefined
    const categoria = current.categoria_servico !== (order.categoriaServico || null) ? { atual: current.categoria_servico, novo: order.categoriaServico || null } : undefined
    const problema = current.observacoes !== (order.problema || null) ? { atual: current.observacoes, novo: order.problema || null } : undefined
    const natureza = current.natureza_os !== order.natureza ? { atual: current.natureza_os, novo: order.natureza || current.natureza_os } : undefined
    const services = order.itens.filter(item => item.tipo === 'SERVICO')
    const products = order.itens.filter(item => item.tipo === 'PRODUTO')
    const sameServices = services.length === current.servicos.length && services.every(item => current.servicos.some(service => service.descricao === item.descricao && service.valor === item.total))
    const sameProducts = products.length === current.produtos.length && products.every(item => current.produtos.some(product => product.descricao === item.descricao && product.quantidade === item.quantidade && product.valor_unitario === item.valorUnitario))
    const itemDivergence = sameServices && sameProducts ? [] : ['Itens, quantidades ou valores divergentes']
    const cancellation = status?.novo === 'CANCELADA'
    const changes = [status, categoria, problema].filter(Boolean)
    const divergencias = [...itemDivergence, ...(natureza ? ['Alteracao de natureza exige revisao'] : []), ...(cancellation ? ['Cancelamento exige revisao'] : [])]
    const safe = changes.length > 0 && !natureza && itemDivergence.length === 0 && !cancellation
    const estado: ImportDiff['estado'] = safe ? 'ATUALIZACAO_DISPONIVEL' : changes.length || divergencias.length ? 'REQUER_REVISAO' : 'SEM_ALTERACOES'
    order.diff = { numeroOs: Number(current.numero_os), estado, status, categoria, natureza, problema, novosServicos: [], servicosAlterados: [], novosProdutos: [], produtosAlterados: [], novasExecucoes: [], divergencias, avisos: itemDivergence.length ? ['Alteracoes de itens nao sao atualizadas automaticamente.'] : undefined, podeAtualizarAutomaticamente: safe }
    order.statusPreview = estado === 'SEM_ALTERACOES' ? 'SEM_ALTERACOES' : safe ? 'ATUALIZACAO_DISPONIVEL' : 'REQUER_REVISAO'
    order.pendencias = safe ? [] : divergencias
    if (order.diff) return
    /* legacy duplicate-detection branch below is intentionally unreachable */
    order.statusPreview = 'JA_CADASTRADA'
    order.pendencias = ['O.S. já cadastrada na DEMO']
    return
  }
  const pending = [
    ...(!order.frotaId ? ['Frota não identificada'] : []),
    ...(!order.obraId ? ['Obra não identificada'] : []),
    ...(order.itens.some(item => item.tipo === 'SERVICO' && item.classificacao_servico === 'INDETERMINADO') ? ['Classificação de serviço pendente'] : []),
  ]
  order.pendencias = pending
  order.statusPreview = pending.length ? 'REQUER_REVISAO' : 'NOVA'
}

function importOrder(row: Record<string, string>, line: number, state: DemoState, filename: string): ImportOrder {
  const numeroOs = Number(row.numero_os)
  const nature = row.natureza_os as ImportNatureza
  const fleet = state.fleets.find(item => item.codigo === row.frota)
  const project = state.projects.find(item => item.codigo === row.obra)
  const serviceValue = Number(row.valor_servico)
  const productQuantity = Number(row.quantidade_produto)
  const productUnitValue = Number(row.valor_unitario_produto)
  const items: ImportItem[] = []
  if (row.servico && Number.isFinite(serviceValue) && serviceValue >= 0) {
    items.push({
      descricao: row.servico,
      quantidade: 1,
      valorUnitario: serviceValue,
      total: serviceValue,
      unidade: 'SV',
      tipo: 'SERVICO',
      classificacao_servico: nature === 'TERCEIRO' ? 'TERCEIRO' : 'INDETERMINADO',
      classificacao_servico_original: nature === 'TERCEIRO' ? 'TERCEIRO' : 'INDETERMINADO',
      classificacao_origem: 'IMPORTACAO',
    })
  }
  if (row.produto && Number.isFinite(productQuantity) && productQuantity > 0 && Number.isFinite(productUnitValue) && productUnitValue >= 0) {
    items.push({
      descricao: row.produto,
      quantidade: productQuantity,
      valorUnitario: productUnitValue,
      total: productQuantity * productUnitValue,
      unidade: 'UN',
      tipo: 'PRODUTO',
    })
  }
  const allowedNature: ImportNatureza = ['INTERNA', 'MATERIAL', 'TERCEIRO'].includes(nature) ? nature : 'INTERNA'
  const order: ImportOrder = {
    numeroOs,
    data: row.data_abertura,
    cliente: null,
    frotaOriginal: row.frota || null,
    frotaId: fleet?.id,
    parecerOriginal: row.problema || null,
    obraId: project?.id || null,
    funcionarioAbertura: null,
    problema: row.problema || null,
    natureza: allowedNature,
    categoriaServico: row.categoria_servico || undefined,
    status: row.status || 'ABERTA',
    statusOriginal: row.status || null,
    statusOrigem: 'AUTOMATICO',
    prestadorTerceiro: allowedNature === 'TERCEIRO' ? 'Fornecedor Exemplo DEMO' : undefined,
    itens: items,
    execucoes: [],
    totalOrigem: items.reduce((sum, item) => sum + item.total, 0),
    statusPreview: 'NOVA',
    pendencias: [],
    origem: `${filename}, linha ${line}`,
  }
  computeStatus(order, state)
  return order
}

function analysis(preview: DemoImportPreview): ImportAnalysis {
  const items = preview.items
  return {
    token: preview.token,
    filename: preview.arquivo,
    total: items.length,
    counts: {
      prontas: items.filter(item => item.statusPreview === 'NOVA').length,
      revisao: items.filter(item => item.statusPreview === 'REQUER_REVISAO').length,
      jaCadastradas: items.filter(item => item.statusPreview === 'JA_CADASTRADA' || item.statusPreview === 'SEM_ALTERACOES').length,
      erros: items.filter(item => item.statusPreview === 'ERRO').length,
    },
    items,
  }
}

function buildIncremental(state: DemoState, filename: string, content: string): IncrementalPreview {
  const counts: Record<IncrementalPreviewCategory, number> = { NOVA: 0, SEM_ALTERACOES: 0, STATUS_ALTERADO: 0, ITENS_ADICIONADOS: 0, ITENS_ALTERADOS: 0, NATUREZA_DIVERGENTE: 0, REVISAO_MANUAL: 0 }
  const orders = readRows(content).map(({ line, row }) => {
    const numeroOs = Number(row.numero_os)
    const current = state.serviceOrders.find(item => item.numero_os === String(numeroOs))
    const category: IncrementalPreviewCategory = current ? 'SEM_ALTERACOES' : 'NOVA'
    counts[category] += 1
    return {
      numeroOs,
      ordemServicoId: current?.id || null,
      categoria: category,
      categorias: [category],
      statusPreview: current ? 'SEM_ALTERACOES' as const : 'NOVA' as const,
      statusAtual: current?.status || null,
      statusPoli: row.status || null,
      naturezaAtual: current?.natureza_os || null,
      naturezaPoli: row.natureza_os || null,
      dataFechamento: current?.data_fechamento || null,
      dataFechamentoDesconhecida: false,
      itensNovos: [],
      itensAmbiguos: [],
      itensAusentes: [],
      alteracoes: [],
      divergencias: [],
      confianca: 'ALTA',
      revisaoManual: false,
      evidencia: { origem: 'Amostra fictícia DEMO', linhas: [line], statusOriginal: row.status || null, quantidadeItensFonte: Number(Boolean(row.servico)) + Number(Boolean(row.produto)) },
    }
  })
  return { somenteLeitura: true, filename, total: orders.length, counts, novosItens: 0, itensAmbiguos: 0, conflitosStatus: 0, orders }
}

function lookup(state: DemoState, token: string): DemoImportPreview {
  const found = state.imports.find(item => item.token === token)
  if (!found) return notFound('Prévia de importação DEMO não encontrada.')
  return found
}

function setConfirmation(state: DemoState, order: ImportOrder, token: string, motivo: string | null) {
  const existing = state.naturezaConfirmations.find(item => item.token === token && item.numeroOs === order.numeroOs && item.estado === 'ATIVA')
  if (existing) return existing
  const confirmation = { id: `demo-natureza-${Date.now()}`, token, numeroOs: order.numeroOs, motivo, estado: 'ATIVA' as const, criadoEm: timestamp() }
  state.naturezaConfirmations.push(confirmation)
  order.confirmacaoNatureza = { id: confirmation.id, estado: 'ATIVA', confirmadoEm: confirmation.criadoEm }
  return confirmation
}

function confirmReadyOrders(state: DemoState, imported: DemoImportPreview): ImportResult {
  const ready = imported.items.filter(item => item.statusPreview === 'NOVA')
  const pending = imported.items.filter(item => item.statusPreview === 'REQUER_REVISAO' || item.statusPreview === 'ERRO')
  const already = imported.items.filter(item => item.statusPreview === 'JA_CADASTRADA' || item.statusPreview === 'SEM_ALTERACOES')
  const failures: ImportResult['falhas'] = []
  for (const candidate of ready) {
    try {
      const response = handleOrders({
        method: 'POST',
        path: '/ordens-servico',
        query: {},
        body: {
          numero_os: candidate.numeroOs,
          data_abertura: candidate.data,
          natureza_os: candidate.natureza || 'INTERNA',
          categoria_servico: candidate.categoriaServico || null,
          status: candidate.status || 'ABERTA',
          obra_id: candidate.obraId || null,
          frota_id: candidate.frotaId || null,
          prestador_terceiro: candidate.prestadorTerceiro || null,
          observacoes: candidate.problema || 'Importação sintética DEMO',
        },
      }, state)
      const created = response?.data as DemoServiceOrder | undefined
      if (!created?.id) throw new Error('A O.S. não foi criada pelo simulador local.')
      const target = state.serviceOrders.find(item => item.id === created.id)
      if (!target) throw new Error('A O.S. criada não foi encontrada no estado local.')
      for (const importedItem of candidate.itens) {
        if (importedItem.tipo === 'SERVICO') {
          target.servicos.push({
            id: `demo-import-service-${Date.now()}-${target.servicos.length}`,
            ordem_servico_id: target.id,
            descricao: importedItem.descricao,
            valor: importedItem.total,
            classificacao_servico: importedItem.classificacao_servico || 'INDETERMINADO',
            classificacao_origem: 'IMPORTACAO',
            categoria_gerencial: null,
            subcategoria_gerencial: null,
            execucoes: [],
            created_at: timestamp(),
            updated_at: timestamp(),
          })
        } else {
          target.produtos.push({
            id: `demo-import-product-${Date.now()}-${target.produtos.length}`,
            ordem_servico_id: target.id,
            descricao: importedItem.descricao,
            quantidade: importedItem.quantidade,
            unidade: importedItem.unidade,
            valor_unitario: importedItem.valorUnitario,
            valor_total: importedItem.total,
            valor_total_original: null,
            created_at: timestamp(),
            updated_at: timestamp(),
          })
        }
      }
      candidate.statusPreview = 'SEM_ALTERACOES'
    } catch (error) {
      failures.push({ numeroOs: candidate.numeroOs, motivo: error instanceof Error ? error.message : 'Falha no simulador local.' })
    }
  }
  syncDemoOrderMetrics(state)
  if (!ready.length && !already.length) conflict('Não há O.S. pronta para importar; resolva as pendências da prévia.')
  return { importadas: ready.length - failures.length, jaCadastradas: already.length, pendentes: pending.length, falhas: failures }
}

function updateSafeOrders(state: DemoState, imported: DemoImportPreview) {
  let atualizadas = 0
  let conflitos = 0
  let falhas = 0
  for (const item of imported.items) {
    if (item.statusPreview !== 'ATUALIZACAO_DISPONIVEL' || !item.diff) continue
    if (!item.diff.podeAtualizarAutomaticamente) { conflitos += 1; continue }
    const target = state.serviceOrders.find(order => order.numero_os === String(item.numeroOs))
    if (!target) { falhas += 1; continue }
    if (item.diff.status) target.status = item.diff.status.novo as DemoServiceOrder['status']
    if (item.diff.categoria) target.categoria_servico = item.diff.categoria.novo
    if (item.diff.problema) target.observacoes = item.diff.problema.novo
    item.statusPreview = 'SEM_ALTERACOES'
    item.pendencias = []
    item.diff.estado = 'SEM_ALTERACOES'
    item.diff.podeAtualizarAutomaticamente = false
    atualizadas += 1
  }
  syncDemoOrderMetrics(state)
  return { atualizadas, conflitos, falhas }
}

export function handleImports(request: DemoRequest, state: DemoState): DemoResult | null {
  if (request.path === '/importacoes-os/analisar' && request.method === 'POST') {
    const { name, content } = sampleFile(request)
    const items = readRows(content).map(({ line, row }) => importOrder(row, line, state, name))
    const imported: DemoImportPreview = { token: `demo-os-import-${Date.now()}`, items, arquivo: name, criadoEm: timestamp() }
    state.imports.push(imported)
    return { data: analysis(imported), status: 201 }
  }
  if (request.path === '/importacoes-os/sincronizacao-previa' && request.method === 'POST') {
    const { name, content } = sampleFile(request)
    return { data: buildIncremental(state, name, content) }
  }
  if (request.path.startsWith('/importacoes-os/natureza-confirmacoes/')) {
    const match = request.path.match(/^\/importacoes-os\/natureza-confirmacoes\/([^/]+)\/revogar$/)
    if (match && request.method === 'POST') {
      const confirmation = state.naturezaConfirmations.find(item => item.id === match[1])
      if (!confirmation || confirmation.estado !== 'ATIVA') return notFound('Confirmação ativa não encontrada.')
      const body = objectBody(request.body)
      confirmation.motivo = text(body.motivo, 'motivo')
      confirmation.estado = 'REVOGADA'
      const imported = state.imports.find(item => item.token === text(body.previewToken, 'previewToken'))
      const order = imported?.items.find(item => item.numeroOs === confirmation.numeroOs)
      if (order?.confirmacaoNatureza) order.confirmacaoNatureza.estado = 'REVOGADA'
      return { data: null, status: 204 }
    }
    return notFound('Rota de confirmação de natureza não encontrada.')
  }
  const match = request.path.match(/^\/importacoes-os\/([^/]+)(?:\/itens\/([^/]+)(?:\/(.*))?|\/(.*))?$/)
  if (!match) return null
  const imported = lookup(state, match[1]!)
  if (match[2]) {
    const order = imported.items.find(item => item.numeroOs === Number(match[2]))
    if (!order) return notFound('O.S. não encontrada na prévia.')
    const suffix = match[3]
    if (request.method === 'PATCH' && !suffix) {
      const payload = objectBody(request.body)
      if (payload.servicoIndex !== undefined) {
        const index = Number(payload.servicoIndex)
        const service = order.itens.filter(item => item.tipo === 'SERVICO')[index]
        const classification = text(payload.classificacao_servico, 'classificacao_servico', true)
        if (!service || !['INTERNO', 'TERCEIRO', 'INDETERMINADO'].includes(classification || '')) badRequest('Índice do serviço ou classificação inválidos.')
        service.classificacao_servico = classification as ImportItem['classificacao_servico']
        service.classificacao_origem = 'REVISAO'
      } else {
        if (payload.obraId !== undefined) {
          const obraId = text(payload.obraId, 'obraId')
          if (obraId && !state.projects.some(item => item.id === obraId)) notFound('Obra DEMO não encontrada.')
          order.obraId = obraId
        }
        if (payload.frotaId !== undefined) {
          const fleetId = text(payload.frotaId, 'frotaId')
          if (fleetId && !state.fleets.some(item => item.id === fleetId)) notFound('Frota DEMO não encontrada.')
          order.frotaId = fleetId || undefined
        }
        if (payload.natureza !== undefined) {
          const nature = text(payload.natureza, 'natureza', true)
          if (!['INTERNA', 'MATERIAL', 'TERCEIRO'].includes(nature || '')) badRequest('Natureza inválida.')
          order.natureza = nature as ImportNatureza
        }
        if (payload.status !== undefined) order.status = text(payload.status, 'status', true)!
        if (payload.categoriaServico !== undefined) order.categoriaServico = text(payload.categoriaServico, 'categoriaServico') || undefined
        if (payload.problema !== undefined) order.problema = text(payload.problema, 'problema')
      }
      computeStatus(order, state)
      return { data: order }
    }
    if (request.method === 'POST' && suffix === 'atualizar') {
      if (!order.diff || !order.diff.podeAtualizarAutomaticamente) conflict('A prévia local não identificou alterações aprovadas para atualizar esta O.S.')
      return { data: order }
    }
    if (request.method === 'POST' && suffix === 'natureza-confirmacao') {
      const body = objectBody(request.body)
      const confirmation = setConfirmation(state, order, imported.token, text(body.motivo, 'motivo'))
      return { data: { id: confirmation.id, estado: confirmation.estado, confirmadoEm: confirmation.criadoEm } }
    }
  }
  if (request.method === 'GET' && !match[2] && !match[4]) return { data: { token: imported.token, items: imported.items } }
  if (request.method === 'POST' && match[4] === 'confirmar') return { data: confirmReadyOrders(state, imported) }
  if (request.method === 'POST' && match[4] === 'atualizar-seguras') {
    if (state.version === 2) return { data: updateSafeOrders(state, imported) }
  }
  return null
}
