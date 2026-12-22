import { AccountingWorkCell, type AccountingWorkItem } from '../components/accounting/AccountingWorkCell'
import { getProjects } from '../services/projects'
import type { Project } from '../types/projects'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { PageHeader } from '../components/PageHeader'
import { SharedDecisionSection, type SharedDecisionItem } from '../components/accounting/SharedDecisionSection'
import { api } from '../services/api'
import { getFleets } from '../services/fleets'
import type { Fleet } from '../types/fleets'
import { responseArray } from '../services/response-shapes'
import { getImportDecisionErrorMessage } from '../utils/import-decision-error'
import { formatCurrency, formatDate } from '../utils/formatters'
import '../styles/maintenance.css'

type ImportSummary = { id: string; tipo: 'IMPORTACAO' | 'PREVIA'; arquivo_nome: string; criado_em?: string | null; atualizado_em?: string | null; usuario?: string | null; status?: string | null; status_label?: string | null; periodo?: { inicio?: string | null; fim?: string | null }; valor_importado?: string | number | null; valor_sem_custo?: string | number | null; valor_elegivel?: string | number | null; total: number; importados: number; desconsiderados: number; pendentes: number }
type PreviewItem = SharedDecisionItem & AccountingWorkItem & { politica_arla32?: 'SAIDA'|'TRANSFERENCIA'|'NAO_PREVISTA'; incompatibilidade_regra_arla32?: { status:'PENDENTE'|'REGULARIZADA'; politica_atual:string; natureza_anterior:string; destinacao_anterior:string; classificacao_anterior:string; despesa_compartilhada_anterior:string; motivo:string; acao_necessaria:string }; importado_em?: string; frota_inativa?: boolean; situacao_importacao?: string; identificador_ocorrencia?: string; planilha_original?: string; planilha_indice?: number; linha_original: number; produto_original: string | null; subcentro_original: string | null; data_conta: string | null; combustivel_status: string | null; motivo_pendencia: string | null; revisao_status: string; natureza_revisao: string; destinacao_revisao: string; classificacao: string; frota_id: string | null; frota_destino: string | null; identificacao_frota: string; sugestao_revisao: string; fora_periodo_autorizado: boolean; valor_total_invalido: boolean; status_duplicidade?: 'COMPROVADA'|'POSSIVEL'|'NOVO'; linhas_duplicadas?: number[]; correspondencias_anteriores?: Array<{ id: string; arquivo_nome: string; planilha_original: string; linha_original: number; data_conta: string | null; nota_original: string | null; produto_original: string | null; quantidade: string | null; valor_total: string | null }>; duplicado_no_arquivo: boolean; duplicado_em_importacao_anterior: boolean; duplicidade_revisada: boolean; decisao_duplicidade: string | null; bloqueios_decisao: Array<{ codigo: string; mensagem: string }> }
type Preview = { aviso_regra_arla32?: string;  encerrada?: boolean; progresso?: { importados: number; prontos: number; pendentes: number; desconsiderados: number; valor_importado: string; valor_pronto: string; valor_pendente: string }; confirmacoes?: Array<{ em: string; por: string; linhas: number[]; valor: string }>;  token: string; arquivo_nome: string; hash_arquivo: string; arquivo_ja_importado: boolean; total: number; periodo: { inicio: string; fim: string }; intervalo_observado: { inicio: string | null; fim: string | null }; historico_sem_periodo: number; frotas_identificadas: string[]; duplicados: number; valor_duplicado: string; fora_periodo: number; valor_fora_periodo: string; pendentes: number; valor_pendente_classificacao: string; valor_compartilhado_aguardando: string; valor_excluido_escopo: string; compartilhadas_aguardando: number; compartilhadas_aprovadas: number; compartilhadas_desconsideradas: number; valor_compartilhado_aprovado: string; confirmacao_bloqueada: boolean; total_elegivel: string; itens: PreviewItem[] }
type Decision = 'APROVAR' | 'DESCONSIDERAR' | 'AGUARDAR'
type Draft = {
  token: string
  arquivo_nome: string
  status: string
  atualizado_em: string
  periodo: { inicio: string; fim: string }
  total: number
  pendentes: number
  total_elegivel: string
}
type HistoryDetail = ImportSummary & { itens?: Array<Record<string, any>>; progresso?: Record<string, any>; decisoes?: Array<Record<string, any>>; auditoria?: Array<Record<string, any>> }

const occurrenceKey = (item: PreviewItem): string => item.identificador_ocorrencia || `linha-${item.linha_original}`
const pendingReasonLabels: Record<string, string> = { CLASSIFICACAO_NAO_MAPEADA: 'Classificação não identificada', FROTA_NAO_IDENTIFICADA: 'Frota não identificada', DESPESA_COMPARTILHADA_AGUARDANDO_DECISAO: 'Aguardando decisão de FROTAS DIVERSAS', DATA_CONTA_NAO_INFORMADA: 'Data Conta não informada', DATA_CONTA_FORA_DO_PERIODO: 'Data Conta fora do período', COMPETENCIA_ANTERIOR_A_NOVEMBRO_2026: 'Competência anterior ao início autorizado', COMBUSTIVEL_AMBIGUO: 'Combustível com classificação ambígua', DUPLICADO_EM_IMPORTACAO_ANTERIOR: 'Já consta em importação anterior', VALOR_TOTAL_INVALIDO: 'Valor inválido', POSSIVEL_DUPLICIDADE_NO_ARQUIVO: 'Possível repetição no arquivo' }
const hasPossibleDuplicate = (item: PreviewItem): boolean => !item.importado_em && !item.duplicidade_revisada && (item.duplicado_no_arquivo || item.duplicado_em_importacao_anterior)
const duplicateReason = (item: PreviewItem): string => item.duplicado_no_arquivo ? `Possível repetição no arquivo${item.linhas_duplicadas?.length ? `; linhas relacionadas: ${item.linhas_duplicadas.join(', ')}` : ''}` : `Possível correspondência em importação anterior${item.correspondencias_anteriores?.length ? `: ${item.correspondencias_anteriores.map(candidate => `${candidate.arquivo_nome}, linha ${candidate.linha_original}`).join('; ')}` : ''}`
const reasonLabel = (item: PreviewItem): string => hasPossibleDuplicate(item) ? `${duplicateReason(item)} — exige decisão` : item.decisao_duplicidade === 'APROVADA' ? 'Repetição revisada — incluída' : !item.importado_em && item.obra_obrigatoria && !item.obra_id && item.bloqueios_decisao.length === 0 ? 'Obra pendente' : item.frota_inativa && !item.importado_em ? 'Frota inativa: atribua outra frota' : item.importado_em ? 'Importado · edição bloqueada' : item.situacao_importacao === 'DESCONSIDERADO' ? 'Desconsiderado / sem custo efetivo' : item.fora_periodo_autorizado ? 'Data Conta fora do período informado' : item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL' ? 'Fora do escopo: combustível' : item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' ? 'Aguardando decisão' : item.despesa_compartilhada_status === 'APROVADA' ? 'Incluída' : item.despesa_compartilhada_status === 'DESCONSIDERADA' ? 'Desconsiderada' : item.valor_total_invalido ? 'Valor inválido' : item.motivo_pendencia?.split(',').map(reason => pendingReasonLabels[reason] || 'Revisar lançamento').join(', ') || 'Pronto para confirmação'
const criticalReason = (item: PreviewItem): string => item.incompatibilidade_regra_arla32?.status === 'PENDENTE' ? `${item.incompatibilidade_regra_arla32.motivo} ${item.incompatibilidade_regra_arla32.acao_necessaria} Anterior: ${item.incompatibilidade_regra_arla32.classificacao_anterior} / ${item.incompatibilidade_regra_arla32.destinacao_anterior}. Regra atual: ${item.incompatibilidade_regra_arla32.politica_atual}.` : item.bloqueios_decisao.map(block => block.mensagem).join(' ') || item.motivo_pendencia?.split(',').map(reason => pendingReasonLabels[reason] || reason).join(', ') || 'Inconsistência financeira'
const historyStatusLabel = (item: ImportSummary): string => item.status_label === 'ENCERRADA_SEM_CUSTO' ? 'Encerrada sem custo' : item.status_label || item.status || 'Registrada'
const historyFleetLabel = (item: Record<string, any>): string => item.frota_codigo || (item.identificacao_frota && item.identificacao_frota !== 'EXATA' && item.identificacao_frota !== 'MANUAL' ? item.identificacao_frota : '') || 'Sem frota'
const historyWorkLabel = (item: Record<string, any>): string => item.obra_codigo ? `${item.obra_codigo}${item.obra_nome ? ` — ${item.obra_nome}` : ''}` : 'Sem obra vinculada'
const historySituationLabel = (item: Record<string, any>): string => item.situacao_importacao || (item.decisao_duplicidade === 'DESCONSIDERADA' || item.despesa_compartilhada_status === 'DESCONSIDERADA' ? 'DESCONSIDERADO' : item.importado_em ? 'IMPORTADO' : item.classificacao === 'PENDENTE' ? 'PENDENTE' : 'PRONTO')
const formatDateTime = (value: string): string => { const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Não disponível' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date) }
const workLabel = (id: string | null | undefined, projects: Project[]): string => { const project = projects.find(item => item.id === id); return project ? `${project.codigo} — ${project.nome}` : id || 'Sem obra vinculada' }

type ReviewOption = { label: string; natureza: string; destinacao: string; classificacao: string }
const reviewOptions: ReadonlyArray<ReviewOption> = [
  { label: 'Peças e materiais', natureza: 'PECAS_MATERIAIS_MANUTENCAO', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Pneus', natureza: 'PNEUS', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Óleos e lubrificantes', natureza: 'OLEOS_LUBRIFICANTES', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Materiais elétricos', natureza: 'MATERIAIS_ELETRICOS', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Ferragens e parafusos', natureza: 'FERRAGENS_PARAFUSOS', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Uso e consumo', natureza: 'USO_E_CONSUMO', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Serviço terceirizado', natureza: 'SERVICOS_TERCEIRIZADOS', destinacao: 'NAO_APLICAVEL', classificacao: 'SERVICOS_TERCEIRIZADOS' },
  { label: 'Estoque / almoxarifado', natureza: 'ESTOQUE_ALMOXARIFADO', destinacao: 'ESTOQUE_ALMOXARIFADO', classificacao: 'PENDENTE' },
  { label: 'Fora do escopo', natureza: 'FORA_ESCOPO', destinacao: 'FORA_DO_ESCOPO', classificacao: 'PENDENTE' }
]
const financialReviewOptions: ReadonlyArray<ReviewOption> = [
  { label: 'Categoria financeira: peças e materiais', natureza: 'PENDENTE', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Categoria financeira: serviço terceirizado', natureza: 'SERVICOS_TERCEIRIZADOS', destinacao: 'NAO_APLICAVEL', classificacao: 'SERVICOS_TERCEIRIZADOS' }
]

const openReviewDialog = (message: string, title: string, prompt = false): Promise<boolean | string | null> => new Promise(resolve => {
  const backdrop = document.createElement('div'); backdrop.className = 'accounting-dialog-backdrop'
  const dialog = document.createElement('section'); dialog.className = 'accounting-dialog'; dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'accounting-dialog-title')
  const header = document.createElement('header'); header.innerHTML = `<span>Importação contábil</span><h2 id="accounting-dialog-title"></h2>`; header.querySelector('h2')!.textContent = title
  const main = document.createElement('main'); const text = document.createElement('p'); text.textContent = message; main.append(text)
  let input: HTMLInputElement | null = null
  if (prompt) { const label = document.createElement('label'); label.textContent = 'Justificativa'; input = document.createElement('input'); input.minLength = 5; label.append(input); main.append(label) }
  const footer = document.createElement('footer'); const cancel = document.createElement('button'); cancel.className = 'button button--secondary'; cancel.type = 'button'; cancel.textContent = 'Cancelar'; const confirm = document.createElement('button'); confirm.className = 'button button--primary'; confirm.type = 'button'; confirm.textContent = prompt ? 'Confirmar justificativa' : 'Confirmar'; footer.append(cancel, confirm); dialog.append(header, main, footer); backdrop.append(dialog); document.body.append(backdrop)
  const finish = (value: boolean | string | null) => { backdrop.remove(); resolve(value) }
  cancel.onclick = () => finish(prompt ? null : false); confirm.onclick = () => finish(prompt ? input?.value.trim() || null : true); if (input) { input.oninput = () => { confirm.disabled = input!.value.trim().length < 5 }; input.focus(); confirm.disabled = true } else confirm.focus()
})

export function ImportarContabilidadePage() {
  const { isAdmin, user } = useAuth(); const [file, setFile] = useState<File | null>(null); const [periodStart, setPeriodStart] = useState(''); const [periodEnd, setPeriodEnd] = useState(''); const [imports, setImports] = useState<ImportSummary[]>([]); const [historyDetail, setHistoryDetail] = useState<HistoryDetail | null>(null); const [historyProductFilter, setHistoryProductFilter] = useState(''); const [historyFleetFilter, setHistoryFleetFilter] = useState(''); const [historyWorkFilter, setHistoryWorkFilter] = useState(''); const [historySituationFilter, setHistorySituationFilter] = useState('TODOS'); const [preview, setPreview] = useState<Preview | null>(null); const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [historyError, setHistoryError] = useState(''); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [fleets, setFleets] = useState<Fleet[]>([])
  const [reviewChoices, setReviewChoices] = useState<Record<string, {
    natureza: string
    destinacao: string
    classificacao: string
    frotaId: string
  }>>({})
  const [projects,setProjects]=useState<Project[]>([])
  const [workFilter,setWorkFilter]=useState('')
  const [bulkWork,setBulkWork]=useState('')
  useEffect(()=>{void getProjects().then(setProjects).catch(()=>setError('Não foi possível carregar as obras.'))},[])
  const [selectedLines, setSelectedLines] = useState<string[]>([])
  const [subcenterFilter, setSubcenterFilter] = useState('')
  const [sheetFilter, setSheetFilter] = useState('')
  const [productFilter, setProductFilter] = useState('')
  const [reviewStatusFilter, setReviewStatusFilter] = useState('TODOS')
  const [fleetSearch, setFleetSearch] = useState('')
  const [selectedFleetId, setSelectedFleetId] = useState('')
  const confirmDialog = (message: string, title = 'Confirmar ação') => openReviewDialog(message, title).then(value => value === true)
  const promptDialog = (message: string, title = 'Informe a justificativa') => openReviewDialog(message, title, true).then(value => typeof value === 'string' ? value : null)

  const [drafts, setDrafts] = useState<Draft[]>([])
  const [draftsLoading, setDraftsLoading] = useState(false)
  const [draftsError, setDraftsError] = useState('')
  const canReviewDrafts = user?.role === 'ADMIN' || user?.role === 'OPERADOR'

  const loadDrafts = async () => {
    if (!canReviewDrafts) return
    setDraftsLoading(true)
    setDraftsError('')
    try {
      const response = await api.get('/contabilidade/importacoes/previas')
      setDrafts(responseArray<Draft>(response.data, 'rascunhos contábeis'))
    } catch (failure) {
      setDraftsError(getImportDecisionErrorMessage(failure, 'Não foi possível carregar os rascunhos.'))
    } finally {
      setDraftsLoading(false)
    }
  }

  useEffect(() => {
    setDrafts([])
    setPreview(null)
    setReviewChoices({})
    setSelectedLines([])
    void loadDrafts()
  }, [user?.id, user?.role])

  const resumeDraft = async (token: string) => {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await api.get<Preview>(`/contabilidade/importacoes/previas/${token}`)
      setPreview(response.data)
      setReviewChoices({})
      setSelectedLines([])
      setFile(null)
      setPeriodStart(response.data.periodo.inicio)
      setPeriodEnd(response.data.periodo.fim)
      setMessage('Rascunho recuperado. As revisões registradas foram preservadas.')
    } catch (failure) {
      setError(getImportDecisionErrorMessage(failure, 'Não foi possível recuperar o rascunho.'))
    } finally {
      setBusy(false)
    }
  }

  const leaveDraft = async () => {
    if (busy) return
    if (!(await confirmDialog('As revisões registradas serão mantidas. Seleções ainda não salvas serão descartadas. Deseja sair?'))) return
    setPreview(null)
    setReviewChoices({})
    setFile(null)
    setError('')
    setMessage('Rascunho mantido. Você pode continuar a revisão posteriormente.')
    await loadDrafts()
  }

  const cancelDraft = async (token: string) => {
    if (busy || !isAdmin) return
    if (!(await confirmDialog('Cancelar este rascunho? As revisões não serão importadas.', 'Cancelar rascunho'))) return
    setBusy(true)
    setError('')
    try {
      await api.post(`/contabilidade/importacoes/previas/${token}/cancelar`)
      if (preview?.token === token) {
        setPreview(null)
        setReviewChoices({})
      }
      setMessage('Rascunho cancelado.')
      await loadDrafts()
    } catch (failure) {
      setError(getImportDecisionErrorMessage(failure, 'Não foi possível cancelar o rascunho.'))
    } finally {
      setBusy(false)
    }
  }

  const load = async () => { setLoading(true); setHistoryError(''); try { const summaries = responseArray<ImportSummary>((await api.get('/contabilidade/importacoes/historico')).data, 'histórico de importações contábeis'); setImports(summaries) } catch { setImports([]); setError('Não foi possível carregar o histórico de importações contábeis.') } finally { setLoading(false) } }
  const viewHistory = async (item: ImportSummary) => { if (busy) return; setBusy(true); setHistoryError(''); try { setHistoryDetail((await api.get<HistoryDetail>(`/contabilidade/importacoes/historico/${item.id}`)).data) } catch (failure) { setHistoryError(getImportDecisionErrorMessage(failure, 'Não foi possível consultar a importação.')) } finally { setBusy(false) } }
  useEffect(() => {
    void load()
    void getFleets()
      .then(data => setFleets(data.filter(fleet => fleet.status === 'ATIVO')))
      .catch(() => setError('Não foi possível carregar as frotas para revisão.'))
  }, [])
  const analyze = async (event: FormEvent) => { event.preventDefault(); if (!file || !periodStart || !periodEnd || busy || preview || !canReviewDrafts) return; const form = new FormData(); form.append('arquivo', file); form.append('periodo_inicio', periodStart); form.append('periodo_fim', periodEnd); setBusy(true); setError(''); try { setPreview((await api.post<Preview>('/contabilidade/importacoes/analisar', form)).data); setReviewChoices({}); setMessage('Arquivo analisado. Rascunho salvo no servidor. Nenhum custo foi importado.'); await loadDrafts() } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível analisar o arquivo.')) } finally { setBusy(false) } }
  const decide = async (item: PreviewItem, decisao: Decision) => { if (!preview || busy || item.bloqueios_decisao.length) return; setBusy(true); try { setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/${occurrenceKey(item)}/decisao`, { decisao })).data); await loadDrafts() } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível registrar a decisão.')) } finally { setBusy(false) } }
  const reviewDuplicate = async (item: PreviewItem, decision: Decision) => { if (!preview || busy || !isAdmin) return; setBusy(true); setError(''); try { setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/${occurrenceKey(item)}/revisar-duplicidade`, { decisao: decision })).data); setMessage(decision === 'APROVAR' ? 'Ocorrência incluída após revisão ADMIN.' : 'Ocorrência desconsiderada após revisão ADMIN.'); await loadDrafts() } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível registrar a decisão da possível repetição.')) } finally { setBusy(false) } }
  const reviewDuplicatesBulk = async (decision: 'APROVAR' | 'DESCONSIDERAR') => {
    if (!preview || busy || !isAdmin || selectedLines.length === 0) return
    if (!(await confirmDialog(`${decision === 'APROVAR' ? 'Incluir' : 'Desconsiderar'} ${selectedLines.length} possível(is) repetição(ões)? Esta decisão será registrada para todas as linhas selecionadas.`, decision === 'APROVAR' ? 'Confirmar inclusão em lote' : 'Confirmar desconsideração em lote'))) return
    setBusy(true); setError('')
    try { setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/revisar-duplicidades`, { identificadores_ocorrencia: selectedLines, decisao: decision })).data); setSelectedLines([]); setMessage('Decisões de repetição registradas em lote.'); await loadDrafts() }
    catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível registrar as decisões em lote.')) }
    finally { setBusy(false) }
  }
  const updateReviewChoice = (
    item: PreviewItem,
    changes: Partial<{
      natureza: string
      destinacao: string
      classificacao: string
      frotaId: string
    }>
  ) => {
    setReviewChoices(previous => ({
      ...previous,
      [occurrenceKey(item)]: {
        ...{
          natureza: item.natureza_revisao || 'PENDENTE',
          destinacao: item.destinacao_revisao || 'PENDENTE',
          classificacao: item.classificacao || 'PENDENTE',
          frotaId: item.frota_id || ''
        },
        ...previous[occurrenceKey(item)],
        ...changes
      }
    }))
  }

  const reviewClassification = async (
    item: PreviewItem,
    natureza: string,
    destinacao: string,
    classificacao: string,
    frotaId?: string
  ) => {
    if (!preview || busy || !isAdmin) return
    const arlaIssue = item.incompatibilidade_regra_arla32?.status === 'PENDENTE'
    const reason = arlaIssue ? await promptDialog('Informe o motivo para registrar a atualização explícita da regra de ARLA:', 'Justificar atualização da regra') : undefined
    if (arlaIssue && (!reason || reason.trim().length < 5)) return
    setBusy(true)
    setError('')
    try {
      const response = await api.patch<Preview>(
        `/contabilidade/importacoes/${preview.token}/itens/${occurrenceKey(item)}/revisao`,
        {
          natureza,
          destinacao,
          classificacao,
          ...(arlaIssue ? { regularizar_regra_arla32: true, justificativa: reason!.trim() } : {}),
          ...(frotaId ? { frota_id: frotaId } : {})
        }
      )
      setPreview(response.data)
      setMessage(`Revisão da linha ${item.linha_original} registrada.`)
      await loadDrafts()
    } catch (failure) {
      setError(getImportDecisionErrorMessage(failure, 'Não foi possível revisar o lançamento.'))
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    if (!preview || busy || preview.encerrada) return
    const progress = preview.progresso
    const ready = progress?.prontos ?? 0
    const pending = progress?.pendentes ?? 0
    if (ready === 0 && pending > 0) return
    const prompt = ready === 0
      ? 'Não há lançamentos elegíveis. Encerrar esta revisão sem gerar lançamentos financeiros? Os itens desconsiderados e a auditoria serão preservados.'
      : `Importar ${ready} lançamento(s), no valor de ${formatCurrency(Number(progress?.valor_pronto ?? 0))}? As pendências continuarão no rascunho.`
    if (!(await confirmDialog(prompt, ready === 0 ? 'Encerrar revisão sem custo' : 'Importar lançamentos prontos'))) return
    setBusy(true); setError('')
    try {
      setPreview((await api.post<Preview>(`/contabilidade/importacoes/${preview.token}/confirmar-prontos`)).data)
      setSelectedLines([]); setReviewChoices({})
      setMessage('Confirmação registrada. O progresso e as pendências foram atualizados.')
      await load(); await loadDrafts()
    } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível importar os lançamentos prontos.')) } finally { setBusy(false) }
  }
  const canAssignFleet = (item: PreviewItem): boolean => !preview?.encerrada && !item.importado_em && !hasPossibleDuplicate(item) && item.bloqueios_decisao.length === 0 && item.combustivel_status !== 'AMBIGUO' && item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL' && item.despesa_compartilhada_status === 'NAO_COMPARTILHADA' && !['ESTOQUE_ALMOXARIFADO', 'FORA_DO_ESCOPO'].includes(item.destinacao_revisao) && ['PECAS_MATERIAIS_MANUTENCAO', 'PNEUS', 'OLEOS_LUBRIFICANTES', 'MATERIAIS_ELETRICOS', 'FERRAGENS_PARAFUSOS', 'USO_E_CONSUMO', 'SERVICOS_TERCEIRIZADOS'].includes(item.natureza_revisao)
  const visibleItems = preview?.itens.filter(item => (!sheetFilter || item.planilha_original === sheetFilter) && (!workFilter || (workFilter === 'SEM_OBRA' ? !item.obra_id : item.obra_id === workFilter)) && (!subcenterFilter || (item.subcentro_original ?? '').toLocaleLowerCase().includes(subcenterFilter.toLocaleLowerCase())) && (!productFilter || (item.produto_original ?? '').toLocaleLowerCase().includes(productFilter.toLocaleLowerCase())) && (reviewStatusFilter === 'TODOS' || (['IMPORTADO', 'PRONTO', 'DESCONSIDERADO'].includes(reviewStatusFilter) ? item.situacao_importacao === reviewStatusFilter : reviewStatusFilter === 'BLOQUEADA' ? item.bloqueios_decisao.length > 0 : reviewStatusFilter === 'PENDENTE' ? item.situacao_importacao === 'PENDENTE' : reviewStatusFilter === 'POSSIVEIS_REPETICOES' ? hasPossibleDuplicate(item) : reviewStatusFilter === 'RESOLVIDA' ? item.revisao_status === 'RESOLVIDA' : canAssignFleet(item)))) ?? []
  const canSelectWork = (item: PreviewItem) => !preview?.encerrada && !item.importado_em && item.obra_obrigatoria !== false && item.bloqueios_decisao.length === 0
  const selectableItems = visibleItems.filter(item=>!hasPossibleDuplicate(item) && (canAssignFleet(item)||canSelectWork(item)))
  const duplicateItems = visibleItems.filter(hasPossibleDuplicate)
  const selectedItems = preview?.itens.filter(item => selectedLines.includes(occurrenceKey(item))) ?? []
  const selectedValue = selectedItems.reduce((sum, item) => sum + (item.valor_total ?? 0), 0)
  const filteredFleets = fleets.filter(fleet => `${fleet.codigo} ${fleet.descricao ?? ''} ${fleet.placa ?? ''}`.toLocaleLowerCase().includes(fleetSearch.toLocaleLowerCase()))
  const toggleLine = (line: string, checked: boolean) => setSelectedLines(previous => checked ? [...new Set([...previous, line])] : previous.filter(value => value !== line))
  const toggleVisible = (checked: boolean) => setSelectedLines(previous => checked ? [...new Set([...previous, ...selectableItems.map(occurrenceKey)])] : previous.filter(line => !selectableItems.some(item => occurrenceKey(item) === line)))
  const assignWork = async (lines: string[], work?: string, date?: string, lookup=false) => {
    if (!preview || busy || lines.length===0) return
    const label=workLabel(work, projects)
    if(work && !(await confirmDialog(`Confirmar atribuição de ${lines.length} lançamento(s) à obra ${label}?`, 'Atribuir obra'))) return
    if(lookup && !(await confirmDialog('Consultar o histórico com esta referência? O vínculo anterior será substituído pelo resultado da consulta.', 'Consultar histórico'))) return
    setBusy(true);setError('')
    try{
      setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/obra`,{identificadores_ocorrencia:lines,...(work?{obra_id:work}:{}),...(date?{data_referencia_obra:date}:{}),...(lookup?{consultar_historico:true}:{})})).data)
      setSelectedLines([]);setMessage('Destinação por obra atualizada.')
      await loadDrafts()
    }catch(failure){setError(getImportDecisionErrorMessage(failure,'Não foi possível atualizar a obra.'))}finally{setBusy(false)}
  }
  const assignFleet = async () => {
    if (!preview || !selectedFleetId || selectedLines.length === 0 || busy) return
    setBusy(true); setError('')
    try {
      setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/frota`, { identificadores_ocorrencia: selectedLines, frota_id: selectedFleetId })).data)
      setSelectedLines([]); setMessage(`${selectedLines.length} lançamento(s) atribuído(s) à frota selecionada.`)
      await loadDrafts()
    } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível atribuir a frota aos lançamentos selecionados.')) } finally { setBusy(false) }
  }
  const fleetLabel = (item: PreviewItem): string => fleets.find(fleet => fleet.id === (item.frota_destino || item.frota_id))?.codigo ?? (item.frota_id ? 'Frota atribuída' : 'Pendente')
  const shared = preview?.itens.filter(item => !item.importado_em && !preview.encerrada && item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' && item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL') ?? []
  const critical = preview?.itens.filter(item => !item.importado_em && !preview.encerrada && (item.incompatibilidade_regra_arla32?.status === 'PENDENTE' || item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO' && (item.bloqueios_decisao.length > 0 || (item.revisao_status !== 'RESOLVIDA' && Boolean(item.motivo_pendencia)) || item.combustivel_status === 'AMBIGUO'))) ?? []
  const readyCount = preview?.progresso?.prontos ?? 0
  const pendingCount = preview?.progresso?.pendentes ?? preview?.pendentes ?? 0
  const canCloseWithoutCost = Boolean(preview && !preview.encerrada && readyCount === 0 && pendingCount === 0 && !preview.arquivo_ja_importado && !preview.confirmacao_bloqueada)
  const historyVisibleItems = (historyDetail?.itens ?? []).filter(item => {
    const product = `${item.produto_original ?? ''} ${item.nota_original ?? ''}`.toLocaleLowerCase()
    const fleet = historyFleetLabel(item).toLocaleLowerCase()
    const work = historyWorkLabel(item).toLocaleLowerCase()
    const situation = historySituationLabel(item)
    return (!historyProductFilter || product.includes(historyProductFilter.toLocaleLowerCase())) && (!historyFleetFilter || fleet.includes(historyFleetFilter.toLocaleLowerCase())) && (!historyWorkFilter || work.includes(historyWorkFilter.toLocaleLowerCase())) && (historySituationFilter === 'TODOS' || situation === historySituationFilter)
  })
  const closedVisibleItems = (preview?.itens ?? []).filter(item => {
    const product = `${item.produto_original ?? ''} ${item.nota_original ?? ''}`.toLocaleLowerCase()
    const fleet = fleetLabel(item).toLocaleLowerCase()
    const work = workLabel(item.obra_id, projects).toLocaleLowerCase()
    const situation = item.situacao_importacao || (item.importado_em ? 'IMPORTADO' : 'PENDENTE')
    return (!historyProductFilter || product.includes(historyProductFilter.toLocaleLowerCase())) && (!historyFleetFilter || fleet.includes(historyFleetFilter.toLocaleLowerCase())) && (!historyWorkFilter || work.includes(historyWorkFilter.toLocaleLowerCase())) && (historySituationFilter === 'TODOS' || situation === historySituationFilter)
  })

  if (historyDetail) return <><PageHeader title="Histórico de importações" subtitle="Consulta somente leitura" /><section className="maintenance-panel accounting-history-panel"><header className="accounting-section-header"><div><h2>{historyDetail.arquivo_nome}</h2><span className="accounting-status accounting-status--neutral">{historyStatusLabel(historyDetail)}</span></div><button type="button" className="button" onClick={() => setHistoryDetail(null)}>Voltar ao histórico</button></header><div className="accounting-detail-grid"><p>Competência<strong>{formatDate(historyDetail.periodo?.inicio)} a {formatDate(historyDetail.periodo?.fim)}</strong></p><p>Importação<strong>{historyDetail.criado_em ? formatDateTime(historyDetail.criado_em) : 'Não disponível'}</strong></p><p>Usuário<strong>{historyDetail.usuario || 'Não disponível'}</strong></p><p>Registros<strong>{historyDetail.total}</strong></p><p>Importados<strong>{historyDetail.importados ?? historyDetail.progresso?.importados ?? 'Não disponível'}</strong></p><p>Sem custo<strong>{historyDetail.desconsiderados ?? historyDetail.progresso?.desconsiderados ?? 'Não disponível'}</strong></p></div>{historyDetail.progresso && <p className="accounting-financial-line">Importado: <strong>{formatCurrency(Number(historyDetail.progresso.valor_importado || historyDetail.valor_importado || 0))}</strong> · Sem custo efetivo: <strong>{formatCurrency(Number(historyDetail.valor_sem_custo || 0))}</strong> · Elegível: <strong>{formatCurrency(Number(historyDetail.progresso.valor_pronto || historyDetail.valor_elegivel || 0))}</strong></p>}<details className="accounting-collapsible"><summary>Decisões e justificativas</summary>{historyDetail.decisoes?.length ? historyDetail.decisoes.map((decision, index) => <p key={index}>Linha {String(decision.linha_original)} · {String(decision.decisao_duplicidade || decision.despesa_compartilhada_status || 'Revisão')} · Frota: {historyFleetLabel(decision)} · Obra: {historyWorkLabel(decision)} · {String(decision.justificativa || 'Sem justificativa registrada')}</p>) : <p>Nenhuma decisão adicional registrada na prévia.</p>}</details><details className="accounting-collapsible"><summary>Auditoria ({historyDetail.auditoria?.length || 0})</summary>{historyDetail.auditoria?.map((entry, index) => <p key={index}>{entry.created_at ? formatDateTime(String(entry.created_at)) : '—'} · {String(entry.acao)} · {String(entry.entidade)} · {String(entry.username || '—')}</p>)}</details><div className="accounting-history-filters" aria-label="Filtros da consulta encerrada"><label>Produto<input value={historyProductFilter} onChange={event => setHistoryProductFilter(event.target.value)} placeholder="Pesquisar produto" /></label><label>Frota<input value={historyFleetFilter} onChange={event => setHistoryFleetFilter(event.target.value)} placeholder="Código da frota" /></label><label>Obra<input value={historyWorkFilter} onChange={event => setHistoryWorkFilter(event.target.value)} placeholder="Código ou nome da obra" /></label><label>Situação<select value={historySituationFilter} onChange={event => setHistorySituationFilter(event.target.value)}><option value="TODOS">Todas</option><option value="IMPORTADO">Importados</option><option value="PRONTO">Prontos</option><option value="DESCONSIDERADO">Sem custo</option><option value="PENDENTE">Pendentes</option></select></label><span>{historyVisibleItems.length} de {historyDetail.itens?.length ?? 0} lançamento(s)</span></div><div className="maintenance-table-wrap"><table className="accounting-history-table"><thead><tr><th>Aba / linha</th><th>Produto</th><th>Data</th><th>Valor</th><th>Frota</th><th>Obra</th><th>Classificação</th></tr></thead><tbody>{historyVisibleItems.map((item, index) => <tr key={String(item.identificador_ocorrencia || item.id || index)}><td>{String(item.planilha_original || '—')} · {String(item.linha_original || '—')}</td><td>{String(item.produto_original || '—')}</td><td>{item.data_conta ? formatDate(String(item.data_conta)) : '—'}</td><td className="accounting-amount">{item.valor_total == null ? '—' : formatCurrency(Number(item.valor_total))}</td><td>{historyFleetLabel(item)}</td><td>{historyWorkLabel(item)}</td><td>{String(item.classificacao || item.situacao_importacao || '—')}</td></tr>)}</tbody></table></div></section></>

  if (preview?.encerrada) return <><PageHeader title="Importar contabilidade" subtitle="Consulta de importação encerrada" /><section className="maintenance-panel accounting-history-panel"><header><div><h2>{preview.arquivo_nome}</h2><span className="accounting-status">Revisão encerrada — somente leitura</span></div><button type="button" className="button" onClick={() => { setPreview(null); void load() }}>Fechar consulta</button></header><p>Competência: {formatDate(preview.periodo.inicio)} a {formatDate(preview.periodo.fim)}. Nenhuma alteração ou confirmação adicional está disponível.</p>{preview.progresso && <section aria-label="Resumo da importação encerrada" className="maintenance-kpis"><article><span>Importados</span><strong>{preview.progresso.importados} / {preview.total}</strong><small>{formatCurrency(Number(preview.progresso.valor_importado))}</small></article><article><span>Prontos</span><strong>{preview.progresso.prontos}</strong><small>{formatCurrency(Number(preview.progresso.valor_pronto))}</small></article><article><span>Pendências</span><strong>{preview.progresso.pendentes}</strong><small>{formatCurrency(Number(preview.progresso.valor_pendente))}</small></article><article><span>Sem custo efetivo</span><strong>{preview.progresso.desconsiderados}</strong></article></section>}<div className="accounting-history-filters" aria-label="Filtros da consulta encerrada"><label>Produto<input value={historyProductFilter} onChange={event => setHistoryProductFilter(event.target.value)} placeholder="Pesquisar produto" /></label><label>Frota<input value={historyFleetFilter} onChange={event => setHistoryFleetFilter(event.target.value)} placeholder="Código da frota" /></label><label>Obra<input value={historyWorkFilter} onChange={event => setHistoryWorkFilter(event.target.value)} placeholder="Código ou nome da obra" /></label><label>Situação<select value={historySituationFilter} onChange={event => setHistorySituationFilter(event.target.value)}><option value="TODOS">Todas</option><option value="IMPORTADO">Importados</option><option value="PRONTO">Prontos</option><option value="DESCONSIDERADO">Sem custo</option><option value="PENDENTE">Pendentes</option></select></label><span>{closedVisibleItems.length} de {preview.itens.length} lançamento(s)</span></div><div className="maintenance-table-wrap"><table className="accounting-history-table"><thead><tr><th>Aba / linha</th><th>Produto</th><th>Data</th><th>Valor</th><th>Frota</th><th>Obra</th><th>Situação</th></tr></thead><tbody>{closedVisibleItems.map(item => <tr key={occurrenceKey(item)}><td>{item.planilha_original || '—'} · {item.linha_original}</td><td>{item.produto_original || '—'}<small>{item.fornecedor_original ? `Fornecedor: ${item.fornecedor_original}` : ''}{item.nota_original ? ` · NF: ${item.nota_original}` : ''}</small></td><td>{item.data_conta ? formatDate(item.data_conta) : '—'}</td><td className="accounting-amount">{item.valor_total == null ? '—' : formatCurrency(item.valor_total)}</td><td>{fleetLabel(item)}</td><td>{workLabel(item.obra_id, projects)}</td><td>{reasonLabel(item)}</td></tr>)}</tbody></table></div></section></>

  return <><PageHeader title="Importar contabilidade" subtitle="Analise e confirme relatórios contábeis" /><form className="maintenance-panel accounting-upload" onSubmit={analyze}><label className="accounting-upload__field"><span>Início da competência</span><input type="date" min="2026-11-01" required value={periodStart} onChange={event => setPeriodStart(event.target.value)} /></label><label className="accounting-upload__field"><span>Fim da competência</span><input type="date" min="2026-11-01" required value={periodEnd} onChange={event => setPeriodEnd(event.target.value)} /></label><label className="accounting-upload__field"><span>Arquivo contábil</span><input type="file" accept=".xls,.xlsx" required onChange={event => setFile(event.target.files?.[0] || null)} /><small className="accounting-upload__filename">{file?.name || 'Nenhum arquivo selecionado'}</small></label><button className="button button--primary accounting-upload__submit" disabled={!file || !periodStart || !periodEnd || busy || Boolean(preview) || !canReviewDrafts}>{busy ? 'Analisando arquivo…' : 'Analisar arquivo'}</button>{message && <p className="accounting-upload__message" role="status">{message}</p>}{error && <p className="maintenance-error accounting-upload__message" role="alert">{error}</p>}</form>
    {canReviewDrafts && <section className="maintenance-panel">
      <header>
        <div>
          <h2>Importações em andamento</h2>
          <p>Retome uma revisão sem enviar novamente o arquivo.</p>
        </div>
        <button type="button" className="button" disabled={busy || draftsLoading} onClick={() => void loadDrafts()}>Atualizar</button>
      </header>
      {draftsError && <p className="maintenance-error">{draftsError}</p>}
      {draftsLoading ? <p>Carregando rascunhos...</p> : drafts.length === 0 ? <p>Nenhum rascunho em andamento.</p> :
        <div className="maintenance-table-wrap">
          <table>
            <thead><tr><th>Arquivo</th><th>Competência</th><th>Lançamentos</th><th>Pendências</th><th>Valor elegível</th><th>Última atualização</th><th>Ações</th></tr></thead>
            <tbody>{drafts.map(draft => <tr key={draft.token}>
              <td>{draft.arquivo_nome}{draft.status === 'PARCIALMENTE_IMPORTADA' && <small>Parcialmente importada</small>}</td>
              <td>{formatDate(draft.periodo.inicio)} a {formatDate(draft.periodo.fim)}</td>
              <td>{draft.total}</td>
              <td>{draft.pendentes}</td>
              <td>{formatCurrency(Number(draft.total_elegivel))}</td>
              <td>{new Date(draft.atualizado_em).toLocaleString('pt-BR')}</td>
              <td>
                <button type="button" className="button button--primary" disabled={busy || Boolean(preview)} onClick={() => void resumeDraft(draft.token)}>{preview?.token === draft.token ? 'Em revisão' : 'Continuar revisão'}</button>
                {isAdmin && <button type="button" className="button" disabled={busy || draft.status !== 'EM_REVISAO'} onClick={() => void cancelDraft(draft.token)}>Cancelar rascunho</button>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>}
    {preview && <section className="maintenance-panel"><header><h2>Prévia — {preview.arquivo_nome}</h2><button type="button" className="button" disabled={busy} onClick={() => void leaveDraft()}>Salvar e sair</button>{(readyCount > 0 || canCloseWithoutCost) && <button type="button" className="button button--primary" disabled={busy || preview.encerrada || preview.arquivo_ja_importado} onClick={() => void confirm()}>{canCloseWithoutCost ? 'Encerrar revisão sem custo' : 'Importar lançamentos prontos'}</button>}</header><p>Competência informada: {formatDate(preview.periodo.inicio)} a {formatDate(preview.periodo.fim)}. Datas no arquivo: {formatDate(preview.intervalo_observado.inicio)} a {formatDate(preview.intervalo_observado.fim)}.</p><p>Pendentes: {preview.pendentes} · Total elegível: {formatCurrency(Number(preview.total_elegivel))}</p><p>Classificação pendente: {formatCurrency(Number(preview.valor_pendente_classificacao))} · Compartilhadas aguardando: {formatCurrency(Number(preview.valor_compartilhado_aguardando))} · Fora do escopo: {formatCurrency(Number(preview.valor_excluido_escopo))}</p><p>Compartilhadas: {preview.compartilhadas_aguardando} aguardando · {preview.compartilhadas_aprovadas} aprovadas · {preview.compartilhadas_desconsideradas} desconsideradas</p>{preview.confirmacao_bloqueada && <p className="maintenance-warning">Há pendências individuais. Os lançamentos prontos podem ser importados separadamente.</p>}{preview.arquivo_ja_importado && <p className="maintenance-warning">Este arquivo já consta no histórico; a confirmação está bloqueada.</p>}{preview.historico_sem_periodo > 0 && <p className="maintenance-warning">Há {preview.historico_sem_periodo} importação(ões) anterior(es) sem período contábil.</p>}{preview.fora_periodo > 0 && <p className="maintenance-warning">{preview.fora_periodo} lançamento(s) têm Data Conta ausente ou fora do intervalo informado.</p>}
      {critical.length > 0 && <section aria-labelledby="accounting-critical-title"><h3 id="accounting-critical-title">Inconsistências críticas ({critical.length})</h3><p>A confirmação permanece bloqueada até que os controles administrativos ou financeiros aplicáveis sejam resolvidos.</p><div className="maintenance-table-wrap"><table><thead><tr><th>Aba / linha</th><th>Produto</th><th>Subcentro</th><th>Motivo</th><th>Ações</th></tr></thead><tbody>{critical.map(item => {
        const duplicateInfo = item as PreviewItem & { nota_original?: string | null; controle_original?: string | null; quantidade?: number | null; correspondencias_anteriores?: Array<{ id: string; arquivo_nome: string; planilha_original: string; linha_original: number; data_conta: string | null; nota_original: string | null; produto_original: string | null; quantidade: string | null; valor_total: string | null }> }
        const availableReviewOptions = item.natureza_revisao === 'PENDENTE' ? financialReviewOptions : reviewOptions
        const choice = reviewChoices[occurrenceKey(item)]
        const selected = availableReviewOptions.find(option =>
          option.natureza === choice?.natureza &&
          option.destinacao === choice?.destinacao &&
          option.classificacao === choice?.classificacao
        )
        const fleetId = choice?.frotaId ?? item.frota_id ?? ''
        const blocked = item.bloqueios_decisao.some(block => block.codigo !== 'ARLA_RULE_REVIEW_REQUIRED') || item.combustivel_status === 'AMBIGUO'
        return <tr key={occurrenceKey(item)}>
          <td>{item.planilha_original ? `${item.planilha_original} · ` : ''}{item.linha_original}</td>
          <td>{item.produto_original || '—'}<small>Data: {formatDate(item.data_conta)} · Nota: {duplicateInfo.nota_original || 'indisponível'} · Qtd.: {duplicateInfo.quantidade ?? 'indisponível'} · Valor: {formatCurrency(Number(item.valor_total ?? 0))}</small></td>
          <td>{item.subcentro_original || '—'}</td>
          <td>{criticalReason(item)}{duplicateInfo.correspondencias_anteriores?.length ? <ul aria-label={`Correspondências anteriores da linha ${item.linha_original}`}>{duplicateInfo.correspondencias_anteriores.map(candidate => <li key={candidate.id}><small>{candidate.arquivo_nome} · {candidate.planilha_original}, linha {candidate.linha_original} · {formatDate(candidate.data_conta)} · Nota {candidate.nota_original || '—'} · {candidate.produto_original || '—'} · qtd. {candidate.quantidade ?? '—'} · {formatCurrency(Number(candidate.valor_total ?? 0))}</small></li>)}</ul> : null}</td>
          <td>
            {isAdmin && (item.duplicado_no_arquivo || item.duplicado_em_importacao_anterior) && !item.duplicidade_revisada && !item.bloqueios_decisao.some(block => !['DUPLICATE_IN_FILE', 'DUPLICATE_IN_PREVIOUS_IMPORT'].includes(block.codigo)) && <>
              <button
                type="button"
                className="button button--primary"
                disabled={busy}
                onClick={() => void reviewDuplicate(item, 'APROVAR')}
              >Incluir</button>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => void reviewDuplicate(item, 'DESCONSIDERAR')}
              >Desconsiderar</button>
            </>}
            {isAdmin && item.incompatibilidade_regra_arla32?.status === 'PENDENTE' && item.politica_arla32 === 'TRANSFERENCIA' ? <button type="button" className="button button--primary" disabled={busy} onClick={() => void reviewClassification(item, 'FORA_ESCOPO', 'FORA_DO_ESCOPO', 'PENDENTE')}>Desconsiderar transferência</button> : isAdmin && !blocked ? <>
              <select
                aria-label={`Classificação da linha ${item.linha_original}`}
                value={selected ? availableReviewOptions.indexOf(selected).toString() : ''}
                disabled={busy}
                onChange={event => {
                  const option = availableReviewOptions[Number(event.target.value)]
                  if (option) updateReviewChoice(item, {
                    natureza: option.natureza,
                    destinacao: option.destinacao,
                    classificacao: option.classificacao
                  })
                }}
              >
                <option value="">Selecione a classificação</option>
                {availableReviewOptions.map((option, index) =>
                  <option key={option.natureza} value={index}>{option.label}</option>
                )}
              </select>
              {selected?.destinacao === 'APLICACAO_DIRETA_FROTA' && <select
                aria-label={`Frota da linha ${item.linha_original}`}
                value={fleetId}
                disabled={busy}
                onChange={event => updateReviewChoice(item, { frotaId: event.target.value })}
              >
                <option value="">Selecione a frota</option>
                {fleets.map(fleet =>
                  <option key={fleet.id} value={fleet.id}>
                    {fleet.codigo} — {fleet.descricao || fleet.placa || 'Sem descrição'}
                  </option>
                )}
              </select>}
              <button type="button" className="button button--primary"
                disabled={busy || !selected || (selected.destinacao === 'APLICACAO_DIRETA_FROTA' && !fleetId)}
                onClick={() => {
                  if (selected) void reviewClassification(
                    item, selected.natureza, selected.destinacao,
                    selected.classificacao, fleetId || undefined
                  )
                }}
              >Salvar revisão</button>
            </> : <span>{blocked ? 'Exige tratamento específico' : 'Revisão administrativa necessária'}</span>}
          </td>
        </tr>
      })}</tbody></table></div></section>}
      {preview.aviso_regra_arla32 && <p className="maintenance-warning">{preview.aviso_regra_arla32}</p>}
      {preview.progresso && <section aria-label="Progresso da importação" className="maintenance-kpis">
        <article><span>Importados</span><strong>{preview.progresso.importados} / {preview.total}</strong><small>{formatCurrency(Number(preview.progresso.valor_importado))}</small></article>
        <article><span>Prontos para importar</span><strong>{preview.progresso.prontos}</strong><small>{formatCurrency(Number(preview.progresso.valor_pronto))}</small></article>
        <article><span>Pendentes</span><strong>{preview.progresso.pendentes}</strong><small>{formatCurrency(Number(preview.progresso.valor_pendente))}</small></article>
        <article><span>Destinação sem custo efetivo</span><strong>{preview.progresso.desconsiderados}</strong><small>{preview.encerrada ? 'Rascunho encerrado' : 'Estoque, exclusões e desconsiderados'}</small></article>
      </section>}
      {preview.confirmacoes?.length ? <details><summary>Histórico de confirmações ({preview.confirmacoes.length})</summary>{preview.confirmacoes.map((entry, index) => <p key={index}>{new Date(entry.em).toLocaleString('pt-BR')} · {entry.por} · {entry.linhas.length} linha(s) · {formatCurrency(Number(entry.valor))}</p>)}</details> : null}
      <section className="accounting-bulk-tools" aria-label="Atribuição operacional de frota">
        <div className="accounting-bulk-tools__filters">
          {new Set(preview.itens.map(item=>item.planilha_original).filter(Boolean)).size>1 && <label>Aba<select value={sheetFilter} onChange={event=>setSheetFilter(event.target.value)}><option value=''>Todas</option>{[...new Set(preview.itens.map(item=>item.planilha_original).filter((name):name is string=>Boolean(name)))].map(name=><option key={name} value={name}>{name}</option>)}</select></label>}
          <label>Subcentro<input value={subcenterFilter} onChange={event => setSubcenterFilter(event.target.value)} placeholder="Ex.: OFICINA/MECANICA" /></label>
          <label>Obra<select value={workFilter} onChange={event=>setWorkFilter(event.target.value)}><option value="">Todas</option><option value="SEM_OBRA">Sem obra</option>{projects.map(p=><option key={p.id} value={p.id}>{p.codigo} · {p.nome}</option>)}</select></label>
          <label>Produto<input value={productFilter} onChange={event => setProductFilter(event.target.value)} placeholder="Pesquisar produto" /></label>
          <label>Situação<select value={reviewStatusFilter} onChange={event => setReviewStatusFilter(event.target.value)}><option value="TODOS">Todas</option><option value="IMPORTADO">Importados</option><option value="PRONTO">Prontos para importar</option><option value="DESCONSIDERADO">Desconsiderados / sem custo</option><option value="PRONTOS">Elegíveis para frota</option><option value="PENDENTE">Pendentes</option><option value="POSSIVEIS_REPETICOES">Possíveis repetições</option><option value="RESOLVIDA">Resolvidas</option><option value="BLOQUEADA">Bloqueadas</option></select></label>
          <label>Pesquisar frota<input value={fleetSearch} onChange={event => setFleetSearch(event.target.value)} placeholder="Código ou descrição" /></label>
          <label>Frota destino<select value={selectedFleetId} onChange={event => setSelectedFleetId(event.target.value)}><option value="">Selecione uma frota ativa</option>{filteredFleets.map(fleet => <option key={fleet.id} value={fleet.id}>{fleet.codigo} — {fleet.descricao || fleet.placa || 'Sem descrição'}</option>)}</select></label>
        </div>
        <div className="accounting-bulk-tools__actions">
          <label className="accounting-select-all"><input type="checkbox" checked={selectableItems.length > 0 && selectableItems.every(item => selectedLines.includes(occurrenceKey(item)))} onChange={event => toggleVisible(event.target.checked)} /> Selecionar elegíveis exibidos</label>
          <label>Obra destino<select value={bulkWork} onChange={e=>setBulkWork(e.target.value)}><option value="">Selecione a obra</option>{projects.map(p=><option key={p.id} value={p.id}>{p.codigo} · {p.nome}</option>)}</select></label>
          <button type="button" className="button" disabled={busy || !bulkWork || selectedLines.length===0} onClick={()=>void assignWork(selectedLines,bulkWork)}>Atribuir obra aos selecionados</button>
          <span>{selectedLines.length} selecionado(s) · {formatCurrency(selectedValue)}</span>
          <button type="button" className="button button--primary" disabled={busy || !selectedFleetId || selectedLines.length === 0 || selectedItems.some(item=>!canAssignFleet(item))} onClick={() => void assignFleet()}>Atribuir frota</button>
          {isAdmin && duplicateItems.length > 0 && <><button type="button" className="button button--primary" disabled={busy || selectedLines.length === 0 || selectedLines.some(line => !duplicateItems.some(item => occurrenceKey(item) === line))} onClick={() => void reviewDuplicatesBulk('APROVAR')}>Incluir repetições selecionadas</button><button type="button" className="button" disabled={busy || selectedLines.length === 0 || selectedLines.some(line => !duplicateItems.some(item => occurrenceKey(item) === line))} onClick={() => void reviewDuplicatesBulk('DESCONSIDERAR')}>Desconsiderar repetições selecionadas</button></>}
        </div>
      </section>
<div className="maintenance-table-wrap accounting-table-wrap"><table className="accounting-review-table"><thead><tr><th>Selecionar</th><th>Aba / linha</th><th>Produto</th><th>Subcentro</th><th>Data</th><th>Valor</th><th>Frota / destino</th><th>Obra</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{visibleItems.map(item => <tr key={occurrenceKey(item)} className={item.importado_em ? 'accounting-imported' : hasPossibleDuplicate(item) ? 'accounting-duplicate' : item.situacao_importacao === 'DESCONSIDERADO' ? 'accounting-no-cost' : item.situacao_importacao === 'PRONTO' ? 'accounting-ready' : 'accounting-pending'}><td data-label="Selecionar"><input type="checkbox" aria-label={`Selecionar linha ${item.linha_original}`} checked={selectedLines.includes(occurrenceKey(item))} disabled={(!canAssignFleet(item) && !canSelectWork(item)) || busy} onChange={event => toggleLine(occurrenceKey(item), event.target.checked)} /></td><td data-label="Aba / linha">{item.planilha_original ? `${item.planilha_original} · ` : ""}{item.linha_original}</td><td data-label="Produto" className="accounting-product-cell">{item.produto_original || '—'}<small>{item.fornecedor_original ? `Fornecedor: ${item.fornecedor_original}` : ''}{item.nota_original ? ` · NF: ${item.nota_original}` : ''}</small></td><td data-label="Subcentro">{item.subcentro_original || '—'}</td><td data-label="Data">{item.data_conta ? formatDate(item.data_conta) : '—'}</td><td data-label="Valor">{item.valor_total == null ? '—' : formatCurrency(item.valor_total)}</td><td data-label="Frota / destino">{fleetLabel(item)}<small>{item.destinacao_revisao === 'APLICACAO_DIRETA_FROTA' ? 'Aplicação direta' : item.destinacao_revisao === 'ESTOQUE_ALMOXARIFADO' ? 'Estoque' : item.destinacao_revisao === 'FORA_DO_ESCOPO' ? 'Fora do escopo' : 'Destino pendente'}</small></td><td data-label="Obra"><AccountingWorkCell item={item} projects={projects} busy={busy} closed={Boolean(preview.encerrada)} onSave={assignWork} /></td><td data-label="Situação"><span className={item.importado_em ? 'accounting-status accounting-status--success' : hasPossibleDuplicate(item) ? 'accounting-status accounting-status--duplicate' : item.situacao_importacao === 'DESCONSIDERADO' ? 'accounting-status accounting-status--neutral' : item.situacao_importacao === 'PRONTO' ? 'accounting-status accounting-status--success' : item.bloqueios_decisao.length ? 'accounting-status accounting-status--blocked' : 'accounting-status accounting-status--warning'}>{reasonLabel(item)}</span></td><td data-label="Ações">{hasPossibleDuplicate(item) && isAdmin ? <><button type="button" className="button button--primary" disabled={busy} onClick={() => void reviewDuplicate(item, 'APROVAR')}>Incluir</button><button type="button" className="button" disabled={busy} onClick={() => void reviewDuplicate(item, 'DESCONSIDERAR')}>Desconsiderar</button></> : item.decisao_duplicidade ? `Duplicidade ${item.decisao_duplicidade === 'APROVADA' ? 'incluída' : 'desconsiderada'}` : canAssignFleet(item) ? '—' : 'Revisão específica'}</td></tr>)}</tbody></table>{visibleItems.length === 0 && <p>Nenhum lançamento corresponde aos filtros atuais.</p>}</div><SharedDecisionSection items={shared} busy={busy} isAdmin={isAdmin} onReviewDuplicate={(item, decision) => void reviewDuplicate(item as PreviewItem, decision)} onDecision={(item, decision) => void decide(item as PreviewItem, decision)} /></section>}
    {loading ? <p>Carregando histórico...</p> : <section className="maintenance-panel"><header><div><h2>Histórico de importações</h2><p>{imports.length} registro(s) encontrado(s).</p></div><button type="button" className="button" disabled={busy} onClick={() => void load()}>Atualizar</button></header>{historyError && <p className="maintenance-warning">{historyError}</p>}{imports.length === 0 ? <p>Nenhuma importação contábil encontrada.</p> : <div className="maintenance-table-wrap"><table><thead><tr><th>Arquivo</th><th>Competência</th><th>Data/hora</th><th>Usuário</th><th>Status</th><th>Originais</th><th>Importados</th><th>Sem custo</th><th>Ações</th></tr></thead><tbody>{imports.map(item => <tr key={`${item.tipo}-${item.id}`}><td>{item.arquivo_nome}</td><td>{formatDate(item.periodo?.inicio)} a {formatDate(item.periodo?.fim)}</td><td>{item.criado_em ? new Date(item.criado_em).toLocaleString('pt-BR') : 'Não disponível'}</td><td>{item.usuario || 'Não disponível'}</td><td>{historyStatusLabel(item)}</td><td>{item.total}</td><td>{item.importados}</td><td>{formatCurrency(Number(item.valor_sem_custo || 0))}</td><td><button type="button" className="button button--primary" disabled={busy} onClick={() => void viewHistory(item)}>Visualizar</button></td></tr>)}</tbody></table></div>}</section>}
  </>
}
